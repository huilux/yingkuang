use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::{Read, Write},
    path::Path,
};

const MAX_PROJECT_BYTES: usize = 32 * 1024 * 1024;

fn validate_project(content: &str) -> Result<(), String> {
    if content.len() > MAX_PROJECT_BYTES {
        return Err("项目文件超过 32 MiB，请分批保存".into());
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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteProjectResult {
    deleted: bool,
    current_project: bool,
}

fn same_project_path(first: &Path, second: &Path) -> bool {
    let location = |path: &Path| {
        path.canonicalize().unwrap_or_else(|_| {
            path.parent()
                .and_then(|parent| parent.canonicalize().ok())
                .zip(path.file_name())
                .map(|(parent, name)| parent.join(name))
                .unwrap_or_else(|| path.to_owned())
        })
    };
    let first = location(first);
    let second = location(second);
    #[cfg(windows)]
    {
        first
            .to_string_lossy()
            .eq_ignore_ascii_case(&second.to_string_lossy())
    }
    #[cfg(not(windows))]
    {
        first == second
    }
}

fn delete_project(
    path: &Path,
    current_path: Option<&Path>,
    current_id: Option<&str>,
) -> Result<DeleteProjectResult, String> {
    if !path
        .to_string_lossy()
        .to_lowercase()
        .ends_with(".yingkuang.json")
    {
        return Err("只能删除 .yingkuang.json 项目文件".into());
    }
    let current_project = current_path.is_some_and(|current| same_project_path(path, current));
    let metadata = match std::fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(DeleteProjectResult {
                deleted: false,
                current_project,
            });
        }
        Err(error) => return Err(format!("无法检查项目文件：{error}")),
    };
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("只能删除实际的项目文件，不能删除文件夹或符号链接".into());
    }
    let content = read_project(path)?;
    if current_project && let Some(expected) = current_id {
        let project: serde_json::Value =
            serde_json::from_str(&content).map_err(|error| error.to_string())?;
        if project["id"].as_str() != Some(expected) {
            return Err(
                "磁盘上的项目文件已被替换，请重新打开确认后再删除；当前编辑内容已保留".into(),
            );
        }
    }
    // Never traverse the project directory or touch referenced originals.
    std::fs::remove_file(path).map_err(|error| format!("无法删除项目文件：{error}"))?;
    Ok(DeleteProjectResult {
        deleted: true,
        current_project,
    })
}

#[tauri::command]
pub async fn delete_project_file(
    path: String,
    current_path: Option<String>,
    current_id: Option<String>,
) -> Result<DeleteProjectResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        delete_project(
            Path::new(&path),
            current_path.as_deref().map(Path::new),
            current_id.as_deref(),
        )
    })
    .await
    .map_err(|error| format!("删除项目任务异常结束：{error}"))?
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
    let reserved_names: HashSet<String> = paths
        .iter()
        .filter_map(|path| Path::new(path).file_name()?.to_str().map(str::to_lowercase))
        .collect();
    let mut destinations = HashMap::with_capacity(paths.len());
    let mut used_names = HashSet::new();
    let mut next_suffix: HashMap<String, usize> = HashMap::new();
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
        // A flat photos directory stays portable to case-insensitive file systems.
        // Reserve every original name so a suffix never steals a later photo's name.
        let mut destination_name = basename.to_string();
        if used_names.contains(&basename.to_lowercase()) {
            let stem = original
                .file_stem()
                .and_then(|name| name.to_str())
                .ok_or("原图文件名无效")?;
            let extension = original
                .extension()
                .and_then(|part| part.to_str())
                .unwrap_or("");
            let suffix = next_suffix.entry(basename.to_lowercase()).or_insert(2);
            loop {
                let ending = format!(" ({}).{extension}", *suffix);
                let mut length = stem.len().min(255 - ending.len());
                while !stem.is_char_boundary(length) {
                    length -= 1;
                }
                destination_name = format!("{}{ending}", &stem[..length]);
                *suffix += 1;
                let canonical = destination_name.to_lowercase();
                if !used_names.contains(&canonical) && !reserved_names.contains(&canonical) {
                    break;
                }
            }
        }
        used_names.insert(destination_name.to_lowercase());
        let relative = format!("photos/{destination_name}");
        if destinations
            .insert(source.as_str(), relative.clone())
            .is_some()
        {
            return Err("项目中存在重复的原图路径".into());
        }
        let session = &mut value["session"];
        session["paths"][index] = relative.clone().into();
        if session["activePath"] == *source {
            session["activePath"] = relative.clone().into();
        }
        for key in [
            "documentsByPath",
            "overridesByPath",
            "templateIdsByPath",
            "dimensionsByPath",
            "fileNamesByPath",
            "cropsByPath",
        ] {
            if let Some(map) = session[key].as_object_mut()
                && let Some(entry) = map.remove(source)
            {
                map.insert(relative.clone(), entry);
            }
        }
        if destination_name != basename {
            if !session["fileNamesByPath"].is_object() {
                session["fileNamesByPath"] = serde_json::json!({});
            }
            // A second migration keeps the earliest display name as well.
            if session["fileNamesByPath"][&relative].is_null() {
                session["fileNamesByPath"][&relative] = basename.into();
            }
        }
    }
    if let Some(checked) = value["session"]["checkedPaths"].as_array_mut() {
        for path in checked {
            if let Some(relative) = path.as_str().and_then(|key| destinations.get(key)) {
                *path = relative.clone().into();
            }
        }
    }
    // Output settings refer to the old machine. Ask for a directory after moving.
    if let Some(settings) = value["session"]["exportSettings"].as_object_mut() {
        settings.insert("directory".into(), "".into());
    }
    let file = folder.path().join("project.yingkuang.json");
    // Validate and write the final relative-path manifest before copying originals.
    // The temporary directory is published only after every copy succeeds.
    write_project(
        &file,
        &serde_json::to_string(&value).map_err(|e| e.to_string())?,
    )?;
    for source in &paths {
        std::fs::copy(source, folder.path().join(&destinations[source.as_str()]))
            .map_err(|e| format!("复制原图失败：{e}"))?;
    }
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
    fn deleting_a_project_only_removes_its_file_and_reports_the_current_association() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("trip.yingkuang.json");
        let other = root.path().join("other.yingkuang.json");
        let photos = root.path().join("photos");
        std::fs::create_dir(&photos).unwrap();
        std::fs::write(photos.join("original.jpg"), b"original").unwrap();
        write_project(&file, &project()).unwrap();
        write_project(&other, &project()).unwrap();
        let result = delete_project(&file, Some(&file), Some("test")).unwrap();
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            serde_json::json!({"deleted": true, "currentProject": true})
        );
        assert!(result.deleted && result.current_project);
        assert!(!file.exists());
        assert_eq!(
            std::fs::read(photos.join("original.jpg")).unwrap(),
            b"original"
        );
        assert_eq!(read_project(&other).unwrap(), project());
        let result = delete_project(&other, Some(&file), Some("test")).unwrap();
        assert!(result.deleted && !result.current_project);
        let result = delete_project(&file, Some(&file), Some("test")).unwrap();
        assert!(!result.deleted && result.current_project);
    }

    #[test]
    fn project_delete_rejects_photos_directories_invalid_and_replaced_projects() {
        let root = tempfile::tempdir().unwrap();
        for name in ["original.jpg", "invalid.yingkuang.json"] {
            let path = root.path().join(name);
            std::fs::write(&path, b"keep").unwrap();
            assert!(delete_project(&path, None, None).is_err());
            assert_eq!(std::fs::read(&path).unwrap(), b"keep");
        }
        let directory = root.path().join("folder.yingkuang.json");
        std::fs::create_dir(&directory).unwrap();
        assert!(delete_project(&directory, None, None).is_err());
        assert!(directory.is_dir());
        let file = root.path().join("changed.yingkuang.json");
        write_project(&file, &project()).unwrap();
        assert!(delete_project(&file, Some(&file), Some("other-id")).is_err());
        assert_eq!(read_project(&file).unwrap(), project());
        #[cfg(unix)]
        {
            let alias = root.path().join("alias.yingkuang.json");
            std::os::unix::fs::symlink(&file, &alias).unwrap();
            assert!(delete_project(&alias, None, None).is_err());
            assert_eq!(read_project(&file).unwrap(), project());
            let result = delete_project(&file, Some(&alias), Some("test")).unwrap();
            assert!(result.current_project);
        }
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
        let content = read_project(Path::new(&file)).unwrap();
        assert!(!content.contains('\n'));
        let copied: serde_json::Value = serde_json::from_str(&content).unwrap();
        assert_eq!(copied["session"]["paths"][0], "photos/a.jpg");
        assert_eq!(copied["session"]["activePath"], "photos/a.jpg");
        assert_eq!(copied["session"]["checkedPaths"][0], "photos/a.jpg");
        assert_eq!(
            copied["session"]["documentsByPath"]["photos/a.jpg"]["frame"],
            1
        );
        assert_eq!(copied["session"]["exportSettings"]["directory"], "");
        assert_eq!(
            std::fs::read(Path::new(&file).parent().unwrap().join("photos/a.jpg")).unwrap(),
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
        assert_eq!(destinations[0].file_name().unwrap(), "Original.JPG");
        assert_eq!(destinations[1].file_name().unwrap(), "Original (2).JPG");
        assert_eq!(
            copied["session"]["fileNamesByPath"]["photos/Original (2).JPG"],
            "Original.JPG"
        );
        for (index, destination) in destinations.iter().enumerate() {
            assert_eq!(
                destination.parent().unwrap(),
                Path::new(&file).parent().unwrap().join("photos")
            );
            assert_eq!(
                std::fs::read(destination).unwrap(),
                std::fs::read(&paths[index]).unwrap()
            );
        }
    }

    #[test]
    fn flat_copy_reserves_names_ignores_case_and_preserves_names_on_second_migration() {
        let root = tempfile::tempdir().unwrap();
        let mut paths = Vec::new();
        for (index, name) in ["Original.JPG", "original.jpg", "original (2).jpg"]
            .iter()
            .enumerate()
        {
            let directory = root.path().join(index.to_string());
            std::fs::create_dir(&directory).unwrap();
            let path = directory.join(name);
            std::fs::write(&path, index.to_string()).unwrap();
            paths.push(path.to_string_lossy().to_string());
        }
        let mut value: serde_json::Value = serde_json::from_str(&project()).unwrap();
        value["session"]["paths"] = serde_json::json!(paths);
        let file = portable_project(root.path(), &value.to_string()).unwrap();
        let mut copied: serde_json::Value =
            serde_json::from_str(&read_project(Path::new(&file)).unwrap()).unwrap();
        assert_eq!(
            copied["session"]["paths"],
            serde_json::json!([
                "photos/Original.JPG",
                "photos/original (3).jpg",
                "photos/original (2).jpg"
            ])
        );
        assert_eq!(
            copied["session"]["fileNamesByPath"]["photos/original (3).jpg"],
            "original.jpg"
        );
        let base = Path::new(&file).parent().unwrap();
        let moved = base
            .join("photos/original (3).jpg")
            .to_string_lossy()
            .to_string();
        copied["session"]["paths"] = serde_json::json!([moved]);
        copied["session"]["fileNamesByPath"] = serde_json::json!({moved: "original.jpg"});
        let second = portable_project(root.path(), &copied.to_string()).unwrap();
        let second: serde_json::Value =
            serde_json::from_str(&read_project(Path::new(&second)).unwrap()).unwrap();
        assert_eq!(
            second["session"]["fileNamesByPath"]["photos/original (3).jpg"],
            "original.jpg"
        );
    }

    #[test]
    fn flat_copy_numbers_long_names_within_the_filesystem_limit() {
        let root = tempfile::tempdir().unwrap();
        let basename = format!("{}.jpg", "a".repeat(251));
        let mut paths = Vec::new();
        for directory in ["first", "second"] {
            let directory = root.path().join(directory);
            std::fs::create_dir(&directory).unwrap();
            let path = directory.join(&basename);
            std::fs::write(&path, b"photo").unwrap();
            paths.push(path.to_string_lossy().to_string());
        }
        let mut value: serde_json::Value = serde_json::from_str(&project()).unwrap();
        value["session"]["paths"] = serde_json::json!(paths);
        let file = portable_project(root.path(), &value.to_string()).unwrap();
        let copied: serde_json::Value =
            serde_json::from_str(&read_project(Path::new(&file)).unwrap()).unwrap();
        let second = copied["session"]["paths"][1].as_str().unwrap();
        assert!(Path::new(second).file_name().unwrap().len() <= 255);
        assert!(Path::new(&file).parent().unwrap().join(second).is_file());
        assert_eq!(copied["session"]["fileNamesByPath"][second], basename);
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
