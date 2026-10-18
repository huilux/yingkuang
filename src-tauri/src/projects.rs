use std::{
    fs::File,
    io::{Read, Write},
    path::Path,
};

const MAX_PROJECT_BYTES: usize = 32 * 1024 * 1024;

fn validate_project(content: &str) -> Result<(), String> {
    if content.len() > MAX_PROJECT_BYTES {
        return Err("项目文件超过 32 MB".into());
    }
    let value: serde_json::Value =
        serde_json::from_str(content).map_err(|_| "项目文件不是有效的 JSON")?;
    if value["format"] != "yingkuang-project"
        || value["version"] != 1
        || value["name"]
            .as_str()
            .is_none_or(|name| name.trim().is_empty() || name.chars().count() > 120)
        || value["session"]["paths"]
            .as_array()
            .is_none_or(|paths| paths.len() > 10000 || paths.iter().any(|path| !path.is_string()))
    {
        return Err("不是受支持的映框项目文件".into());
    }
    Ok(())
}

fn read_project(path: &Path) -> Result<String, String> {
    let mut source = String::new();
    File::open(path)
        .map_err(|error| format!("无法打开项目：{error}"))?
        .take((MAX_PROJECT_BYTES + 1) as u64)
        .read_to_string(&mut source)
        .map_err(|error| format!("无法读取项目：{error}"))?;
    validate_project(&source)?;
    Ok(source)
}

fn write_project(path: &Path, content: &str) -> Result<(), String> {
    if !path
        .to_string_lossy()
        .to_lowercase()
        .ends_with(".yingkuang.json")
    {
        return Err("项目文件须以 .yingkuang.json 结尾，不能覆盖照片或其他文件".into());
    }
    validate_project(content)?;
    let parent = path.parent().ok_or("无法确定项目文件夹")?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent)
        .map_err(|error| format!("无法创建项目临时文件：{error}"))?;
    temporary
        .write_all(content.as_bytes())
        .map_err(|error| format!("无法写入项目：{error}"))?;
    temporary
        .persist(path)
        .map_err(|error| format!("无法保存项目：{}", error.error))?;
    Ok(())
}

#[tauri::command]
pub async fn read_project_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_project(Path::new(&path)))
        .await
        .map_err(|error| format!("读取项目任务异常结束：{error}"))?
}

#[tauri::command]
pub async fn write_project_file(path: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write_project(Path::new(&path), &content))
        .await
        .map_err(|error| format!("保存项目任务异常结束：{error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn project() -> String {
        serde_json::json!({"format":"yingkuang-project","version":1,"id":"test","name":"Test","savedAt":1,"session":{"paths":["a.jpg"]}}).to_string()
    }

    #[test]
    fn projects_round_trip_and_invalid_writes_preserve_existing_files() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("test.yingkuang.json");
        let source = project();
        write_project(&file, &source).unwrap();
        assert_eq!(read_project(&file).unwrap(), source);
        assert!(write_project(&file, "bad JSON").is_err());
        assert_eq!(read_project(&file).unwrap(), source);
        let photo = root.path().join("photo.jpg");
        std::fs::write(&photo, b"original").unwrap();
        assert!(write_project(&photo, &source).is_err());
        assert_eq!(std::fs::read(&photo).unwrap(), b"original");
        assert!(write_project(&root.path().join("absent/test.yingkuang.json"), &source).is_err());
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 2);
    }

    #[test]
    fn oversized_and_unsupported_projects_are_rejected_before_replacing_work() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("bad.yingkuang.json");
        std::fs::write(&file, " ".repeat(MAX_PROJECT_BYTES + 1)).unwrap();
        assert!(read_project(&file).is_err());
        assert!(
            validate_project(
                r#"{"format":"yingkuang-project","version":2,"name":"Bad","session":{"paths":[]}}"#
            )
            .is_err()
        );
        assert!(read_project(&root.path().join("missing.yingkuang.json")).is_err());
    }
}
