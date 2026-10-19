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

// Build in a new directory: failures drop only our temporary copy, never originals.
fn portable_project(parent: &Path, content: &str) -> Result<String, String> {
    validate_project(content)?;
    let mut value: serde_json::Value = serde_json::from_str(content).map_err(|e| e.to_string())?;
    let paths: Vec<String> = value["session"]["paths"]
        .as_array()
        .ok_or("照片清单无效")?
        .iter()
        .map(|path| path.as_str().unwrap().to_string())
        .collect();
    let folder = tempfile::Builder::new()
        .prefix("Yingkuang-project-")
        .tempdir_in(parent)
        .map_err(|e| format!("无法创建便携项目：{e}"))?;
    std::fs::create_dir(folder.path().join("photos")).map_err(|e| e.to_string())?;
    for (index, source) in paths.iter().enumerate() {
        let original = Path::new(source);
        let extension = original
            .extension()
            .and_then(|part| part.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !["jpg", "jpeg", "png"].contains(&extension.as_str()) || !original.is_file() {
            return Err(format!("原图不可用：{source}"));
        }
        let basename = original
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or("原图文件名无效")?;
        let child_directory = format!("photos/{:05}", index + 1);
        std::fs::create_dir(folder.path().join(&child_directory))
            .map_err(|e| format!("无法创建原图目录：{e}"))?;
        let relative = format!("{child_directory}/{basename}");
        std::fs::copy(original, folder.path().join(&relative))
            .map_err(|e| format!("复制原图失败：{e}"))?;
        let session = &mut value["session"];
        session["paths"][index] = relative.clone().into();
        if session["activePath"] == *source {
            session["activePath"] = relative.clone().into();
        }
        if let Some(checked) = session["checkedPaths"].as_array_mut() {
            for path in checked {
                if path == source {
                    *path = relative.clone().into();
                }
            }
        }
        for key in [
            "documentsByPath",
            "overridesByPath",
            "templateIdsByPath",
            "dimensionsByPath",
            "cropsByPath",
            "templateSnapshotByPath",
        ] {
            if let Some(map) = session[key].as_object_mut()
                && let Some(entry) = map.remove(source)
            {
                map.insert(relative.clone(), entry);
            }
        }
    }
    // Output settings refer to the old machine. Ask for a directory after moving.
    if let Some(settings) = value["session"]["exportSettings"].as_object_mut() {
        settings.insert("directory".into(), "".into());
    }
    let file = folder.path().join("project.yingkuang.json");
    write_project(
        &file,
        &serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?,
    )?;
    let result = file.to_string_lossy().into_owned();
    let _ = folder.keep();
    Ok(result)
}
#[tauri::command]
pub async fn write_portable_project(directory: String, content: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || portable_project(Path::new(&directory), &content))
        .await
        .map_err(|e| e.to_string())?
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
    fn portable_copy_rewrites_all_references_and_cleans_failures() {
        let root = tempfile::tempdir().unwrap();
        let original = root.path().join("a.jpg");
        std::fs::write(&original, b"original").unwrap();
        let source = original.to_string_lossy().to_string();
        let mut value: serde_json::Value = serde_json::from_str(&project()).unwrap();
        value["session"] = serde_json::json!({"paths":[source],"activePath":source,"checkedPaths":[source],"documentsByPath":{source.clone():{"frame":1}},"exportSettings":{"directory":"old"}});
        let file = portable_project(root.path(), &value.to_string()).unwrap();
        let copied: serde_json::Value =
            serde_json::from_str(&read_project(Path::new(&file)).unwrap()).unwrap();
        assert_eq!(copied["session"]["paths"][0], "photos/00001/a.jpg");
        assert_eq!(copied["session"]["activePath"], "photos/00001/a.jpg");
        assert_eq!(copied["session"]["checkedPaths"][0], "photos/00001/a.jpg");
        assert_eq!(
            copied["session"]["documentsByPath"]["photos/00001/a.jpg"]["frame"],
            1
        );
        assert_eq!(copied["session"]["exportSettings"]["directory"], "");
        assert_eq!(
            std::fs::read(
                Path::new(&file)
                    .parent()
                    .unwrap()
                    .join("photos/00001/a.jpg")
            )
            .unwrap(),
            b"original"
        );
        value["session"]["paths"] = serde_json::json!([source, "missing.jpg"]);
        let count = std::fs::read_dir(root.path()).unwrap().count();
        assert!(portable_project(root.path(), &value.to_string()).is_err());
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), count);
        assert_eq!(std::fs::read(original).unwrap(), b"original");
    }

    #[test]
    fn portable_copy_preserves_duplicate_basenames_and_bytes() {
        let root = tempfile::tempdir().unwrap();
        let mut paths = Vec::new();
        for (folder, bytes) in [
            ("first", b"first photo".as_slice()),
            ("second", b"second photo".as_slice()),
        ] {
            let directory = root.path().join(folder);
            std::fs::create_dir(&directory).unwrap();
            let file = directory.join("Original.JPG");
            std::fs::write(&file, bytes).unwrap();
            paths.push(file.to_string_lossy().to_string());
        }
        let mut value: serde_json::Value = serde_json::from_str(&project()).unwrap();
        value["session"]["paths"] = serde_json::json!(paths);
        let file = portable_project(root.path(), &value.to_string()).unwrap();
        let copied: serde_json::Value =
            serde_json::from_str(&read_project(Path::new(&file)).unwrap()).unwrap();
        let destinations: Vec<_> = copied["session"]["paths"]
            .as_array()
            .unwrap()
            .iter()
            .map(|path| {
                Path::new(&file)
                    .parent()
                    .unwrap()
                    .join(path.as_str().unwrap())
            })
            .collect();
        assert_ne!(destinations[0], destinations[1]);
        for (index, destination) in destinations.iter().enumerate() {
            assert_eq!(destination.file_name().unwrap(), "Original.JPG");
            assert_eq!(
                std::fs::read(destination).unwrap(),
                std::fs::read(&paths[index]).unwrap()
            );
        }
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
