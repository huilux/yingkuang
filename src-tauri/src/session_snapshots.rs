//! Large editing sessions exceed WebKit's synchronous web storage quota.
//! Only a checksummed, fully synced snapshot may be published by the client.
//! No IPC command here accepts a filesystem path.
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;

const LIMIT: usize = 64 * 1024 * 1024;

fn snapshot_path(root: &Path, id: &str) -> Result<PathBuf, String> {
    if id.len() != 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err("工作记录标识无效".into());
    }
    Ok(root.join(format!("{id}.json")))
}

fn validate(source: &str) -> Result<(), String> {
    #[derive(serde::Deserialize)]
    struct Index {
        paths: Vec<String>,
    }
    if source.len() > LIMIT {
        return Err("本机恢复记录超过 64 MiB".into());
    }
    let index: Index = serde_json::from_str(source).map_err(|_| "工作记录格式无效")?;
    if index.paths.len() > 10_000 {
        return Err("工作记录超过一万张照片".into());
    }
    Ok(())
}

fn read(root: &Path, id: &str) -> Result<String, String> {
    let path = snapshot_path(root, id)?;
    if !fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_file()) {
        return Err("本机恢复文件不可用".into());
    }
    let mut source = String::new();
    File::open(path)
        .and_then(|f| f.take((LIMIT + 1) as u64).read_to_string(&mut source))
        .map_err(|e| format!("读取恢复记录失败：{e}"))?;
    if format!("{:x}", Sha256::digest(source.as_bytes())) != id {
        return Err("本机恢复文件的内容校验失败".into());
    }
    validate(&source)?;
    Ok(source)
}

fn write(root: &Path, content: &str) -> Result<String, String> {
    validate(content)?;
    let id = format!("{:x}", Sha256::digest(content.as_bytes()));
    let target = snapshot_path(root, &id)?;
    fs::create_dir_all(root).map_err(|e| format!("无法创建本机恢复目录：{e}"))?;
    if !target.exists() {
        let mut temp = tempfile::NamedTempFile::new_in(root).map_err(|e| e.to_string())?;
        temp.write_all(content.as_bytes())
            .map_err(|e| e.to_string())?;
        temp.as_file().sync_all().map_err(|e| e.to_string())?;
        if let Err(e) = temp.persist_noclobber(&target)
            && e.error.kind() != std::io::ErrorKind::AlreadyExists
        {
            return Err(format!("无法保存本机恢复文件：{e}"));
        }
        #[cfg(unix)]
        File::open(root)
            .and_then(|dir| dir.sync_all())
            .map_err(|e| e.to_string())?;
    }
    // An existing file with the right name might be damaged. Never replace it
    // or publish its identifier until its complete content is verified.
    read(root, &id)?;
    Ok(id)
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("session-snapshots-v1"))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_session_snapshot(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let directory = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || read(&directory, &id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_session_snapshot(
    app: tauri::AppHandle,
    content: String,
) -> Result<String, String> {
    let directory = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || write(&directory, &content))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn release_session_snapshot(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let directory = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = snapshot_path(&directory, &id)?;
        // Delete only an intact snapshot with this content hash.
        read(&directory, &id)?;
        fs::remove_file(path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durable_versions_survive_interrupted_writes_and_refuse_corruption() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let old = r#"{"paths":["original.jpg"],"activePath":"original.jpg"}"#;
        let first = write(dir, old).unwrap();
        let large = format!(
            r#"{{"paths":["large.png"],"note":"{}"}}"#,
            "x".repeat(6 * 1024 * 1024)
        );
        let second = write(dir, &large).unwrap();
        assert_ne!(first, second);
        assert_eq!(read(dir, &second).unwrap(), large);
        assert!(write(dir, "{").is_err());
        assert!(read(dir, "../outside").is_err());
        fs::write(snapshot_path(dir, &second).unwrap(), "truncated").unwrap();
        assert!(read(dir, &second).is_err());
        assert!(write(dir, &large).is_err());
        assert_eq!(read(dir, &first).unwrap(), old);
        assert_eq!(write(dir, old).unwrap(), first);
    }
}
