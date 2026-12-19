//! Disposable inspection results only. Project edits and original files never
//! live here; a missing, invalid or unwritable cache falls back to inspection.
use crate::PhotoAsset;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};

const BUDGET: u64 = 512 * 1024 * 1024;
const MAX_ENTRY: u64 = 2 * 1024 * 1024;
const CACHE_VERSION: u8 = 3;
static CACHE: OnceLock<InspectionCache> = OnceLock::new();

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Fingerprint {
    size: u64,
    modified: (u64, u32),
    created: Option<(u64, u32)>,
    content_checksum: Option<[u8; 32]>,
    #[cfg(unix)]
    identity: Option<(u64, u64, i64, i64)>,
}

fn fingerprint(path: &Path, verify_contents: bool) -> Option<Fingerprint> {
    // Opening the original prevents a cache hit from hiding a deleted or
    // unreadable source. Windows timestamps can survive in-place edits, so
    // hash compressed source bytes there without decoding image pixels.
    let mut file = File::open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() {
        return None;
    }
    let content_checksum = if verify_contents {
        let mut digest = ring::digest::Context::new(&ring::digest::SHA256);
        let mut buffer = [0; 64 * 1024];
        loop {
            let count = file.read(&mut buffer).ok()?;
            if count == 0 {
                break;
            }
            digest.update(&buffer[..count]);
        }
        Some(digest.finish().as_ref().try_into().ok()?)
    } else {
        None
    };
    let stamp = |time: SystemTime| {
        time.duration_since(UNIX_EPOCH)
            .ok()
            .map(|time| (time.as_secs(), time.subsec_nanos()))
    };
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    Some(Fingerprint {
        size: metadata.len(),
        modified: stamp(metadata.modified().ok()?)?,
        created: metadata.created().ok().and_then(stamp),
        content_checksum,
        #[cfg(unix)]
        identity: (!verify_contents).then(|| {
            (
                metadata.dev(),
                metadata.ino(),
                metadata.ctime(),
                metadata.ctime_nsec(),
            )
        }),
    })
}

#[derive(Serialize, Deserialize)]
struct Entry {
    // Bump when inspection/metadata semantics change, not for template updates.
    version: u8,
    source: Fingerprint,
    photo: String,
    checksum: [u8; 32],
}

#[derive(Default)]
struct Usage {
    bytes: Option<u64>,
    writes: usize,
}

struct InspectionCache {
    root: PathBuf,
    budget: u64,
    usage: Mutex<Usage>,
    // Unix has inode/ctime checks; other platforms verify file contents.
    // Tests on Unix also exercise this Windows policy, without ctime masking it.
    verify_contents: bool,
}

impl InspectionCache {
    fn new(root: PathBuf, budget: u64) -> Self {
        Self {
            root,
            budget,
            usage: Mutex::new(Usage::default()),
            verify_contents: cfg!(not(unix)),
        }
    }

    fn entry_path(&self, path: &Path) -> PathBuf {
        let key = Sha256::digest(path.as_os_str().as_encoded_bytes());
        self.root.join(format!("{key:x}.json"))
    }

    // Scheduling hints only. A file with a matching name may be damaged,
    // stale or no longer readable. Always run the full checks in inspect.
    fn cached_indices(&self, paths: &[String]) -> Vec<usize> {
        if !self.root.is_dir() {
            return Vec::new();
        }
        paths
            .iter()
            .enumerate()
            .filter_map(|(index, path)| self.entry_path(Path::new(path)).is_file().then_some(index))
            .collect()
    }

    fn load(&self, path: &Path, source: &Fingerprint) -> Option<PhotoAsset> {
        let mut file = File::open(self.entry_path(path)).ok()?;
        if file.metadata().ok()?.len() > MAX_ENTRY {
            return None;
        }
        let mut bytes = Vec::new();
        Read::by_ref(&mut file)
            .take(MAX_ENTRY + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        if bytes.len() as u64 > MAX_ENTRY {
            return None;
        }
        let entry: Entry = serde_json::from_slice(&bytes).ok()?;
        let checksum: [u8; 32] = Sha256::digest(entry.photo.as_bytes()).into();
        if entry.version != CACHE_VERSION || entry.source != *source || entry.checksum != checksum {
            return None;
        }
        let photo: PhotoAsset = serde_json::from_str(&entry.photo).ok()?;
        if photo.path != path.to_string_lossy()
            || photo.id != crate::photo_id(path)
            || photo.width == 0
            || photo.height == 0
            || !photo.megapixels.is_finite()
            || !photo
                .thumbnail_data_url
                .starts_with("data:image/jpeg;base64,")
        {
            return None;
        }
        // Approximate LRU. Failure to update a cache timestamp is harmless.
        let _ = file.set_modified(SystemTime::now());
        Some(photo)
    }

    fn files(&self) -> Vec<(PathBuf, u64, SystemTime)> {
        fs::read_dir(&self.root)
            .into_iter()
            .flatten()
            .filter_map(|entry| {
                let entry = entry.ok()?;
                let path = entry.path();
                let name = path.file_stem()?.to_str()?;
                if path.extension()? != "json"
                    || name.len() != 64
                    || !name.bytes().all(|c| c.is_ascii_hexdigit())
                {
                    return None;
                }
                let metadata = entry.metadata().ok()?;
                metadata.is_file().then(|| {
                    (
                        path,
                        metadata.len(),
                        metadata.modified().unwrap_or(UNIX_EPOCH),
                    )
                })
            })
            .collect()
    }

    fn store(
        &self,
        path: &Path,
        source: Fingerprint,
        photo: &PhotoAsset,
        preserve: bool,
    ) -> Option<()> {
        let photo = serde_json::to_string(photo).ok()?;
        let checksum = Sha256::digest(photo.as_bytes()).into();
        let bytes = serde_json::to_vec(&Entry {
            version: CACHE_VERSION,
            source,
            photo,
            checksum,
        })
        .ok()?;
        if bytes.len() as u64 > MAX_ENTRY.min(self.budget) {
            return None;
        }
        // Only cache bookkeeping/writes share a lock, never image decoding.
        let mut usage = self.usage.lock().ok()?;
        fs::create_dir_all(&self.root).ok()?;
        if usage.bytes.is_none() || usage.writes >= 128 {
            usage.bytes = Some(self.files().iter().map(|(_, size, _)| size).sum());
            usage.writes = 0;
        }
        let destination = self.entry_path(path);
        let previous = fs::metadata(&destination)
            .map(|meta| meta.len())
            .unwrap_or(0);
        let mut total = usage.bytes.unwrap_or(0).saturating_sub(previous) + bytes.len() as u64;
        // The active original or a stale candidate may need decoding before
        // the remaining hits. A failed admission must not displace those hits.
        if preserve && total > self.budget {
            return None;
        }
        let mut temporary = tempfile::NamedTempFile::new_in(&self.root).ok()?;
        temporary.write_all(&bytes).ok()?;
        temporary.persist(&destination).ok()?;
        usage.writes += 1;
        if total > self.budget {
            let mut files = self.files();
            total = files.iter().map(|(_, size, _)| size).sum();
            files.sort_by_key(|(_, _, modified)| *modified);
            // Leave a little space for the next few writes instead of
            // scanning and sorting thousands of files on every cold decode.
            let target = if total > self.budget && self.budget >= MAX_ENTRY * 2 {
                self.budget - self.budget / 64
            } else {
                self.budget
            };
            for (path, size, _) in files {
                if total <= target {
                    break;
                }
                if fs::remove_file(path).is_ok() {
                    total = total.saturating_sub(size);
                }
            }
        }
        usage.bytes = Some(total);
        Some(())
    }

    #[cfg(test)]
    fn inspect(
        &self,
        path: PathBuf,
        decode: impl FnOnce(PathBuf) -> Result<PhotoAsset, String>,
    ) -> Result<PhotoAsset, String> {
        self.inspect_with_policy(path, false, decode)
    }

    fn inspect_with_policy(
        &self,
        path: PathBuf,
        preserve: bool,
        decode: impl FnOnce(PathBuf) -> Result<PhotoAsset, String>,
    ) -> Result<PhotoAsset, String> {
        let before = fingerprint(&path, self.verify_contents);
        if let Some(source) = &before
            && let Some(photo) = self.load(&path, source)
        {
            return Ok(photo);
        }
        let photo = decode(path.clone())?;
        if let Some(before) = before
            && fingerprint(&path, self.verify_contents).as_ref() == Some(&before)
        {
            let _ = self.store(&path, before, &photo, preserve);
        }
        Ok(photo)
    }
}

pub fn initialize(root: PathBuf) {
    let _ = CACHE.set(InspectionCache::new(root, BUDGET));
}

pub fn cached_indices(paths: &[String]) -> Vec<usize> {
    CACHE
        .get()
        .map(|cache| cache.cached_indices(paths))
        .unwrap_or_default()
}

pub fn inspect(path: PathBuf, preserve_cache: bool) -> Result<PhotoAsset, String> {
    match CACHE.get() {
        Some(cache) => {
            cache.inspect_with_policy(path, preserve_cache, crate::inspect_image_uncached)
        }
        None => crate::inspect_image_uncached(path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, time::Duration};

    #[test]
    fn windows_cache_reloads_equal_length_exif_edits_with_preserved_timestamps() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let mut cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        // Force the Windows policy on Unix too: ctime/inode must not mask an
        // insufficient content check. On Windows this is the default policy.
        #[cfg(windows)]
        assert!(cache.verify_contents);
        cache.verify_contents = true;
        let calls = Cell::new(0);
        let decode = |path| {
            calls.set(calls.get() + 1);
            crate::inspect_image_uncached(path)
        };
        cache.inspect(original.clone(), decode).unwrap();
        let before = fs::metadata(&original).unwrap();
        let mut bytes = fs::read(&original).unwrap();
        let old = b"FixtureCamera";
        let offset = bytes
            .windows(old.len())
            .position(|part| part == old)
            .unwrap();
        bytes[offset..offset + old.len()].copy_from_slice(b"ChangedCamera");
        fs::write(&original, bytes).unwrap();
        File::options()
            .write(true)
            .open(&original)
            .unwrap()
            .set_modified(before.modified().unwrap())
            .unwrap();
        let after = fs::metadata(&original).unwrap();
        assert_eq!(before.len(), after.len());
        assert_eq!(before.modified().unwrap(), after.modified().unwrap());
        assert_eq!(before.created().ok(), after.created().ok());
        let changed = cache.inspect(original.clone(), decode).unwrap();
        assert_eq!(changed.metadata.make.as_deref(), Some("ChangedCamera"));
        assert_eq!(calls.get(), 2);
        let warm = cache.inspect(original.clone(), decode).unwrap();
        assert_eq!(calls.get(), 2, "Unchanged content must still use the cache");
        assert_eq!(
            serde_json::to_value(warm).unwrap(),
            serde_json::to_value(crate::inspect_image_uncached(original).unwrap()).unwrap()
        );
    }

    #[test]
    fn windows_cache_checks_content_beyond_the_first_buffer() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        // JPEG permits trailing data. Keep the decoded photo identical while
        // changing a byte past the first hash buffer, with unchanged stamps.
        File::options()
            .append(true)
            .open(&original)
            .unwrap()
            .write_all(&vec![0; 192 * 1024])
            .unwrap();
        let mut cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        cache.verify_contents = true;
        let calls = Cell::new(0);
        let decode = |path| {
            calls.set(calls.get() + 1);
            crate::inspect_image_uncached(path)
        };
        let first = cache.inspect(original.clone(), decode).unwrap();
        let before = fs::metadata(&original).unwrap();
        let mut bytes = fs::read(&original).unwrap();
        *bytes.last_mut().unwrap() = 1;
        fs::write(&original, bytes).unwrap();
        File::options()
            .write(true)
            .open(&original)
            .unwrap()
            .set_modified(before.modified().unwrap())
            .unwrap();
        let second = cache.inspect(original, decode).unwrap();
        assert_eq!(calls.get(), 2, "Hash the whole file, not only the header");
        assert_ne!(first.source_revision, second.source_revision);
        let mut first = first;
        first.source_revision.clone_from(&second.source_revision);
        assert_eq!(
            serde_json::to_value(first).unwrap(),
            serde_json::to_value(second).unwrap()
        );
    }

    #[test]
    fn windows_cache_rebuilds_entries_without_content_checks() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let mut cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        cache.verify_contents = true;
        cache
            .inspect(original.clone(), crate::inspect_image_uncached)
            .unwrap();
        let file = cache.entry_path(&original);
        let mut legacy: Entry = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        legacy.version = 1;
        legacy.source.content_checksum = None;
        fs::write(&file, serde_json::to_vec(&legacy).unwrap()).unwrap();
        let calls = Cell::new(0);
        cache
            .inspect(original.clone(), |path| {
                calls.set(calls.get() + 1);
                crate::inspect_image_uncached(path)
            })
            .unwrap();
        assert_eq!(calls.get(), 1, "Legacy results must be regenerated");
        let updated: Entry = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        assert_eq!(updated.version, CACHE_VERSION);
        assert!(updated.source.content_checksum.is_some());
        cache
            .inspect(original, |_| {
                panic!("Regenerated result should be reusable")
            })
            .unwrap();
    }

    #[test]
    fn discovery_is_only_a_hint_and_early_misses_protect_unread_entries() {
        let root = tempfile::tempdir().unwrap();
        let photo = crate::test_fixtures::jpeg_with_exif(root.path());
        let first = root.path().join("first.jpg");
        let stale = root.path().join("stale.jpg");
        fs::copy(&photo, &first).unwrap();
        fs::copy(&photo, &stale).unwrap();
        let mut cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        let paths = [&first, &photo, &stale].map(|path| path.to_string_lossy().into_owned());
        assert!(cache.cached_indices(&paths).is_empty());
        cache
            .inspect(photo.clone(), crate::inspect_image_uncached)
            .unwrap();
        cache
            .inspect(stale.clone(), crate::inspect_image_uncached)
            .unwrap();
        cache.budget = cache.files().iter().map(|(_, size, _)| size).sum();
        fs::write(&stale, b"broken original").unwrap();
        assert_eq!(cache.cached_indices(&paths), [1, 2]);
        cache
            .inspect_with_policy(first.clone(), true, crate::inspect_image_uncached)
            .unwrap();
        assert!(!cache.entry_path(&first).exists());
        assert!(
            cache
                .inspect_with_policy(stale, true, crate::inspect_image_uncached)
                .is_err()
        );
        cache
            .inspect_with_policy(photo, true, |_| panic!("lost an unread hit"))
            .unwrap();
        assert!(cache.files().iter().map(|(_, size, _)| size).sum::<u64>() <= cache.budget);
    }

    #[test]
    fn normal_large_album_fits_the_bounded_disk_cache() {
        // 720px editor thumbnails from textured 24 MP images, including
        // metadata and the JSON envelope, averaged 135 KiB per file.
        let representative_bytes = 3_000 * 135 * 1024;
        assert!(
            (representative_bytes..=512 * 1024 * 1024).contains(&BUDGET),
            "3,000 typical photos would evict each other on every reopen"
        );
    }

    #[test]
    fn unchanged_photos_survive_cache_reopen_without_redecoding() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let directory = root.path().join("cache");
        let cache = InspectionCache::new(directory.clone(), BUDGET);
        let calls = Cell::new(0);
        let decode = |path| {
            calls.set(calls.get() + 1);
            crate::inspect_image_uncached(path)
        };
        let first = cache.inspect(original.clone(), decode).unwrap();
        let reopened = InspectionCache::new(directory, BUDGET);
        let second = reopened.inspect(original, decode).unwrap();
        assert_eq!(calls.get(), 1);
        assert_eq!(
            serde_json::to_value(first).unwrap(),
            serde_json::to_value(second).unwrap()
        );
    }

    #[test]
    fn changed_missing_and_corrupt_sources_never_use_stale_inspection() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        let calls = Cell::new(0);
        let decode = |path| {
            calls.set(calls.get() + 1);
            crate::inspect_image_uncached(path)
        };
        cache.inspect(original.clone(), decode).unwrap();
        let file = File::options().write(true).open(&original).unwrap();
        file.set_modified(SystemTime::now() + Duration::from_secs(10))
            .unwrap();
        cache.inspect(original.clone(), decode).unwrap();
        assert_eq!(calls.get(), 2);
        fs::write(&original, b"not a photo").unwrap();
        assert!(cache.inspect(original.clone(), decode).is_err());
        fs::remove_file(&original).unwrap();
        assert!(cache.inspect(original, decode).is_err());
    }

    #[test]
    fn damaged_entries_and_unwritable_cache_regenerate_without_losing_the_photo() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        let calls = Cell::new(0);
        let decode = |path| {
            calls.set(calls.get() + 1);
            crate::inspect_image_uncached(path)
        };
        cache.inspect(original.clone(), decode).unwrap();
        fs::write(cache.entry_path(&original), b"broken cache").unwrap();
        cache.inspect(original.clone(), decode).unwrap();
        let mut entry: Entry =
            serde_json::from_slice(&fs::read(cache.entry_path(&original)).unwrap()).unwrap();
        entry.photo = entry.photo.replace("FixtureCamera", "IncorrectCamera");
        fs::write(
            cache.entry_path(&original),
            serde_json::to_vec(&entry).unwrap(),
        )
        .unwrap();
        let photo = cache.inspect(original.clone(), decode).unwrap();
        assert_eq!(photo.metadata.make.as_deref(), Some("FixtureCamera"));
        assert_eq!(calls.get(), 3);
        let blocked = root.path().join("not-a-directory");
        fs::write(&blocked, b"occupied").unwrap();
        let unavailable = InspectionCache::new(blocked, BUDGET);
        assert!(unavailable.inspect(original, decode).is_ok());
    }

    #[test]
    fn least_recent_entries_are_bounded_without_touching_originals() {
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let a = root.path().join("a.jpg");
        let b = root.path().join("b.jpg");
        let c = root.path().join("c.jpg");
        for path in [&a, &b, &c] {
            fs::copy(&original, path).unwrap();
        }
        let mut cache = InspectionCache::new(root.path().join("cache"), BUDGET);
        cache
            .inspect(a.clone(), crate::inspect_image_uncached)
            .unwrap();
        let size = fs::metadata(cache.entry_path(&a)).unwrap().len();
        cache.budget = size * 2 + 128;
        File::options()
            .write(true)
            .open(cache.entry_path(&a))
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_secs(1))
            .unwrap();
        cache
            .inspect(b.clone(), crate::inspect_image_uncached)
            .unwrap();
        cache
            .inspect(c.clone(), crate::inspect_image_uncached)
            .unwrap();
        assert!(!cache.entry_path(&a).exists());
        assert!(cache.entry_path(&b).exists() && cache.entry_path(&c).exists());
        assert!(cache.files().iter().map(|(_, size, _)| size).sum::<u64>() <= cache.budget);
        assert!(a.exists() && b.exists() && c.exists());
    }

    #[test]
    fn cache_writes_do_not_serialize_image_decoding() {
        use std::sync::{Arc, Condvar, mpsc};
        let root = tempfile::tempdir().unwrap();
        let original = crate::test_fixtures::jpeg_with_exif(root.path());
        let other = root.path().join("other.jpg");
        fs::copy(&original, &other).unwrap();
        let cache = Arc::new(InspectionCache::new(root.path().join("cache"), BUDGET));
        let gate = Arc::new((Mutex::new(false), Condvar::new()));
        let (sender, received) = mpsc::channel();
        let handles = [original, other].map(|path| {
            let cache = Arc::clone(&cache);
            let gate = Arc::clone(&gate);
            let sender = sender.clone();
            std::thread::spawn(move || {
                cache.inspect(path, |path| {
                    sender.send(()).unwrap();
                    let ready = gate.0.lock().unwrap();
                    drop(gate.1.wait_while(ready, |ready| !*ready).unwrap());
                    crate::inspect_image_uncached(path)
                })
            })
        });
        let parallel = received.recv_timeout(Duration::from_secs(2)).is_ok()
            && received.recv_timeout(Duration::from_secs(2)).is_ok();
        *gate.0.lock().unwrap() = true;
        gate.1.notify_all();
        for handle in handles {
            handle.join().unwrap().unwrap();
        }
        assert!(
            parallel,
            "Cache bookkeeping held a lock during image decoding"
        );
        assert_eq!(cache.files().len(), 2);
    }

    #[test]
    #[ignore = "Generated 24 MP inspection benchmark; no private originals"]
    fn generated_photo_cache_benchmark() {
        let root = tempfile::tempdir().unwrap();
        let original = root.path().join("generated.jpg");
        image::RgbImage::from_fn(6000, 4000, |x, y| {
            image::Rgb([(x % 256) as u8, (y % 256) as u8, 100])
        })
        .save(&original)
        .unwrap();
        for verify_contents in [false, true] {
            let mut cache =
                InspectionCache::new(root.path().join(format!("cache-{verify_contents}")), BUDGET);
            cache.verify_contents = verify_contents;
            let start = std::time::Instant::now();
            let first = cache
                .inspect(original.clone(), crate::inspect_image_uncached)
                .unwrap();
            let cold = start.elapsed();
            let start = std::time::Instant::now();
            for _ in 0..10 {
                cache
                    .inspect(original.clone(), |_| {
                        panic!("Cached original was decoded again")
                    })
                    .unwrap();
            }
            let warm = start.elapsed() / 10;
            assert_eq!((first.width, first.height), (6000, 4000));
            eprintln!(
                "generated 24 MP inspection: content_check={verify_contents}, cold={cold:?}, cached={warm:?}"
            );
        }
    }
}
