//! Publish the verified snapshot and its index separately. WebKit can still
//! have unflushed localStorage writes when the application is interrupted.
//! No IPC command here accepts a filesystem path.
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;

const LIMIT: usize = 64 * 1024 * 1024;
const INDEX_LIMIT: usize = 512 * 1024;
const INDEX_FILE: &str = "current.index";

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

// Serialize publication and garbage collection across application instances.
// Readers see either complete index via the atomic rename.
fn lock_index(dir: &Path) -> Result<File, String> {
    let file = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join("index.lock"))
        .map_err(|e| e.to_string())?;
    file.lock().map_err(|e| e.to_string())?;
    Ok(file)
}

fn read_index(dir: &Path) -> Result<Option<String>, String> {
    let path = dir.join(INDEX_FILE);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Ok(info) if info.is_file() && info.len() <= INDEX_LIMIT as u64 => {}
        _ => return Err("本机恢复索引不可用".into()),
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct References<'a> {
    format: &'a str,
    current: &'a str,
    previous: Option<&'a str>,
    patch: Option<&'a str>,
    prior_patch: Option<&'a str>,
    previous_patch: Option<&'a str>,
}

fn references(marker: &str) -> Result<References<'_>, String> {
    let refs: References = serde_json::from_str(marker).map_err(|_| "本机恢复索引已损坏")?;
    if refs.format != "yingkuang-session-snapshot-v1" {
        return Err("不支持的本机恢复索引版本".into());
    }
    Ok(refs)
}

fn publish_index(dir: &Path, expected: Option<&str>, marker: &str) -> Result<(), String> {
    if marker.len() > INDEX_LIMIT {
        return Err("本机恢复索引过大".into());
    }
    let refs = references(marker)?;
    for previous in [refs.previous, refs.prior_patch, refs.previous_patch]
        .into_iter()
        .flatten()
    {
        snapshot_path(dir, previous)?;
    }
    let _lock = lock_index(dir)?;
    if read_index(dir)?.as_deref() != expected {
        return Err("另一个窗口已更新本机工作记录。请另存项目，避免覆盖其他修改。".into());
    }
    if refs.patch.is_some()
        || expected
            .and_then(|s| references(s).ok())
            .is_none_or(|old| old.current != refs.current)
    {
        read(dir, refs.current)?;
    } else {
        // Only navigation without a patch can reuse the prior body check.
        let path = snapshot_path(dir, refs.current)?;
        if !fs::symlink_metadata(path).is_ok_and(|info| info.is_file()) {
            return Err("本机恢复文件不可用".into());
        }
    }
    if let Some(patch) = refs.patch {
        #[derive(serde::Deserialize)]
        struct Patch<'a> {
            #[serde(rename = "importBase")]
            base: &'a str,
        }
        let source = read(dir, patch)?;
        let change: Patch = serde_json::from_str(&source).map_err(|_| "导入检查点无效")?;
        if change.base != refs.current {
            return Err("导入检查点与工作记录不匹配".into());
        }
    }
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    temp.write_all(marker.as_bytes())
        .map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(dir.join(INDEX_FILE))
        .map_err(|e| e.to_string())?;
    #[cfg(unix)]
    File::open(dir)
        .and_then(|d| d.sync_all())
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn release(directory: &Path, id: &str) -> Result<(), String> {
    let _lock = lock_index(directory)?;
    if let Some(marker) = read_index(directory)? {
        let refs = references(&marker)?;
        if id == refs.current
            || [
                refs.previous,
                refs.patch,
                refs.prior_patch,
                refs.previous_patch,
            ]
            .contains(&Some(id))
        {
            return Ok(());
        }
    }
    // Delete only an intact snapshot with this content hash.
    read(directory, id)?;
    fs::remove_file(snapshot_path(directory, id)?).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
pub struct SessionIndex {
    marker: Option<String>,
}

#[tauri::command]
pub async fn read_session_index(app: tauri::AppHandle) -> Result<SessionIndex, String> {
    let directory = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        read_index(&directory).map(|marker| SessionIndex { marker })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn publish_session_index(
    app: tauri::AppHandle,
    expected: Option<String>,
    marker: String,
) -> Result<(), String> {
    let directory = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        publish_index(&directory, expected.as_deref(), &marker)
    })
    .await
    .map_err(|e| e.to_string())?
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
    tauri::async_runtime::spawn_blocking(move || release(&directory, &id))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_patch_cannot_be_acknowledged_on_a_damaged_base() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let base = write(dir, r#"{"paths":["original"]}"#).unwrap();
        let mut marker = serde_json::json!({
            "format":"yingkuang-session-snapshot-v1","current":base,"paths":null
        });
        let first = marker.to_string();
        publish_index(dir, None, &first).unwrap();
        let changes = serde_json::json!({"paths":["original","new"],"importBase":base});
        marker["patch"] = write(dir, &changes.to_string()).unwrap().into();
        fs::write(snapshot_path(dir, &base).unwrap(), b"truncated").unwrap();
        assert!(publish_index(dir, Some(&first), &marker.to_string()).is_err());
        assert_eq!(read_index(dir).unwrap(), Some(first));
    }

    #[test]
    fn recovery_index_only_publishes_verified_files_and_protects_both_versions() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let marker = |current: &str, previous: Option<&str>| {
            serde_json::json!({
            "format":"yingkuang-session-snapshot-v1", "current":current, "previous":previous, "paths":null
        }).to_string()
        };
        let a = write(dir, r#"{"paths":["a"]}"#).unwrap();
        let first = marker(&a, None);
        publish_index(dir, None, &first).unwrap();
        let b = write(dir, r#"{"paths":["a","b"]}"#).unwrap();
        let next = marker(&b, Some(&a));
        assert!(publish_index(dir, None, &next).is_err());
        assert!(publish_index(dir, Some(&first), &marker(&"a".repeat(64), None)).is_err());
        assert_eq!(read_index(dir).unwrap(), Some(first.clone()));
        publish_index(dir, Some(&first), &next).unwrap();
        for id in [&a, &b] {
            release(dir, id).unwrap();
            assert!(read(dir, id).is_ok());
        }
        assert_eq!(read_index(dir).unwrap(), Some(next));
    }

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
