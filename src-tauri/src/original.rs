//! Revisions are computed over the compressed original, including EXIF and ICC.
//! They belong to a live inspection/export job, never to a project or template.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use image::{ImageReader, RgbaImage};
use little_exif::{filetype::FileExtension, metadata::Metadata};
use ring::digest::{Context, SHA256};
use std::{
    fs::File,
    io::{BufReader, Cursor, Read, Write},
    path::Path,
};
use tempfile::NamedTempFile;

pub const CHANGED: &str = "原片内容已改变，请重新载入并核对照片、拍摄参数和裁切后再导出";
const IN_MEMORY: u64 = 32 * 1024 * 1024;

fn read_source(path: &Path) -> Result<(File, u64), String> {
    let file = File::open(path).map_err(|e| format!("无法打开原图：{e}"))?;
    let info = file.metadata().map_err(|e| e.to_string())?;
    if !info.is_file() {
        return Err("原图不是可读取的文件".into());
    }
    Ok((file, info.len()))
}

/// Hash and optionally capture in a single pass. A concurrently growing or
/// truncated file must not be mistaken for a completed import.
fn digest(file: File, len: u64, mut destination: impl Write) -> Result<String, String> {
    let mut file = file.take(len.saturating_add(1));
    let mut hash = Context::new(&SHA256);
    let mut buffer = [0; 64 * 1024];
    let mut total = 0;
    loop {
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        total += n as u64;
        hash.update(&buffer[..n]);
        destination
            .write_all(&buffer[..n])
            .map_err(|e| format!("无法暂存原片：{e}"))?;
    }
    if total != len {
        return Err(CHANGED.into());
    }
    Ok(STANDARD.encode(hash.finish()))
}

pub fn verify(path: &Path, expected: Option<&str>) -> Result<(), String> {
    if let Some(expected) = expected {
        let (file, len) = read_source(path)?;
        if digest(file, len, std::io::sink())? != expected {
            return Err(CHANGED.into());
        }
    }
    Ok(())
}

enum Data {
    Bytes(Vec<u8>),
    // Bound compressed-source memory for very large PNGs. The private temporary
    // file is dropped before resize/composition. It never enters the cache.
    PrivateFile(NamedTempFile),
}

pub struct Original {
    data: Data,
    pub revision: String,
}

impl Original {
    pub fn open(path: &Path, expected: Option<&str>) -> Result<Self, String> {
        Self::capture(path, expected, IN_MEMORY)
    }

    fn capture(path: &Path, expected: Option<&str>, memory_limit: u64) -> Result<Self, String> {
        let (file, len) = read_source(path)?;
        let (data, revision) = if len <= memory_limit {
            let mut bytes = Vec::with_capacity(len as usize);
            let revision = digest(file, len, &mut bytes)?;
            (Data::Bytes(bytes), revision)
        } else {
            let png = image::ImageFormat::from_path(path).ok() == Some(image::ImageFormat::Png);
            let mut temp = tempfile::Builder::new()
                .prefix("yingkuang-read-")
                .suffix(if png { ".png" } else { ".jpg" })
                .tempfile()
                .map_err(|e| format!("无法创建原片读取快照：{e}"))?;
            let revision = digest(file, len, temp.as_file_mut())?;
            (Data::PrivateFile(temp), revision)
        };
        if expected.is_some_and(|expected| revision != expected) {
            return Err(CHANGED.into());
        }
        Ok(Self { data, revision })
    }

    pub fn metadata(&self) -> std::io::Result<Metadata> {
        match &self.data {
            Data::Bytes(bytes) => {
                let format = FileExtension::auto_detect(&mut Cursor::new(bytes))
                    .ok_or_else(|| std::io::Error::other("无法识别照片元数据格式"))?;
                Metadata::new_from_vec(bytes, format)
            }
            Data::PrivateFile(file) => Metadata::new_from_path(file.path()),
        }
    }

    pub fn exif(&self, path: &Path) -> crate::ExifSnapshot {
        let exif = match &self.data {
            Data::Bytes(bytes) => exif::Reader::new()
                .read_from_container(&mut Cursor::new(bytes))
                .ok(),
            Data::PrivateFile(file) => File::open(file.path()).ok().and_then(|input| {
                exif::Reader::new()
                    .read_from_container(&mut BufReader::new(input))
                    .ok()
            }),
        };
        crate::exif_snapshot(path, exif, || self.metadata().ok())
    }

    pub fn dimensions(&self) -> Result<(u32, u32), String> {
        match &self.data {
            Data::Bytes(bytes) => ImageReader::new(Cursor::new(bytes))
                .with_guessed_format()
                .map_err(|e| e.to_string())?
                .into_dimensions(),
            Data::PrivateFile(file) => image::image_dimensions(file.path()),
        }
        .map_err(|e| format!("无法读取图片尺寸：{e}"))
    }

    pub fn decode(self, orientation: u32) -> Result<RgbaImage, String> {
        match self.data {
            Data::Bytes(bytes) => {
                crate::export::decode_reader(ImageReader::new(Cursor::new(bytes)), orientation)
            }
            Data::PrivateFile(file) => {
                crate::export::decode_color_managed(file.path(), orientation)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reading_pixels_and_metadata_uses_one_revision_even_after_path_replacement() {
        for limit in [IN_MEMORY, 0] {
            let dir = tempfile::tempdir().unwrap();
            let path = crate::test_fixtures::jpeg_with_exif(dir.path());
            let source = Original::capture(&path, None, limit).unwrap();
            let image = crate::export::decode_color_managed(&path, 1).unwrap();
            let original = source.metadata().unwrap().encode().unwrap();
            let revision = source.revision.clone();
            verify(&path, Some(&revision)).unwrap();
            let replacement = dir.path().join("new.jpg");
            image::RgbImage::new(600, 400).save(&replacement).unwrap();
            std::fs::remove_file(&path).unwrap();
            std::fs::rename(replacement, &path).unwrap();
            assert_eq!(verify(&path, Some(&revision)), Err(CHANGED.into()));
            assert_eq!(source.exif(&path).make.as_deref(), Some("FixtureCamera"));
            assert_eq!(source.metadata().unwrap().encode().unwrap(), original);
            assert_eq!(source.decode(1).unwrap(), image);
            assert!(Original::capture(&path, Some(&revision), limit).is_err());
        }
    }
}
