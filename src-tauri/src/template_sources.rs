use crate::templates::{
    atomic_write, config as official_config, directory, is_loopback_http, read_limited,
    safe_version, template_http_client_with_options, validate_template_entry,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use ring::signature::{ED25519, UnparsedPublicKey};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

const MAX_SOURCE_INDEX: usize = 64 * 1024;
const MAX_SOURCE_PAYLOAD: usize = 8 * 1024 * 1024;
const MAX_SOURCE_CACHE: usize = 12 * 1024 * 1024;
const MAX_SOURCES: usize = 24;
const MAX_TEMPLATES_PER_SOURCE: usize = 500;
const MAX_LOCAL_FILES: usize = 100;

static SOURCES_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TemplateSourceConfig {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub url: String,
    #[serde(default)]
    pub public_key: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub allow_insecure_local: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceRegistry {
    version: u8,
    #[serde(default)]
    official_mirror_url: Option<String>,
    #[serde(default)]
    sources: Vec<TemplateSourceConfig>,
}

impl Default for SourceRegistry {
    fn default() -> Self {
        Self {
            version: 1,
            official_mirror_url: None,
            sources: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SyncedSourceCache {
    pub format: String,
    pub version: u8,
    pub source_id: String,
    pub feed_version: String,
    pub revision: u64,
    pub notes: String,
    pub sha256: String,
    pub etag: Option<String>,
    pub synced_at: u64,
    pub verified_signature: bool,
    pub mode: String,
    #[serde(default)]
    catalog_sha256: Option<String>,
    pub catalog: String,
    pub template_count: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourceState {
    pub config: TemplateSourceConfig,
    pub current: Option<SyncedSourceCache>,
    pub previous_version: Option<String>,
    pub issue: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourcesSnapshot {
    pub official_base_url: String,
    pub official_mirror_url: Option<String>,
    pub sources: Vec<SourceState>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourceTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub version: String,
    pub template_count: usize,
    pub signed: bool,
    pub mode: String,
    pub message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FeedPackEntry {
    path: String,
    sha256: String,
    bytes: usize,
    #[serde(default)]
    template_count: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomFeedManifest {
    format: String,
    schema_version: u8,
    revision: u64,
    version: String,
    min_app_version: String,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    bytes: Option<usize>,
    #[serde(default)]
    packs: Option<Vec<FeedPackEntry>>,
    template_count: usize,
    #[serde(default)]
    notes: String,
}

enum DownloadOutcome {
    NotModified,
    Body { text: String, etag: Option<String> },
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn is_valid_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn validate_source_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 40
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
        || matches!(
            id,
            "official"
                | "curated"
                | "personal"
                | "all"
                | "favorites"
                | "recent"
                | "__proto__"
                | "constructor"
                | "prototype"
        )
    {
        return Err("模板源 ID 无效，请仅使用字母、数字、下划线或连字符".into());
    }
    Ok(())
}

fn validate_public_key(key: &str) -> Result<Vec<u8>, String> {
    let trimmed = key.trim();
    if trimmed.len() > 128 {
        return Err("Ed25519 公钥长度无效".into());
    }
    let decoded = STANDARD
        .decode(trimmed)
        .map_err(|_| "Ed25519 公钥不是有效的 Base64")?;
    if decoded.len() != 32 {
        return Err("Ed25519 公钥必须是 32 字节（Base64 编码）".into());
    }
    Ok(decoded)
}

fn validate_remote_url(raw: &str, allow_insecure_local: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("请输入有效的模板源地址".into());
    }
    if trimmed.bytes().any(|b| b <= 0x20 || b == 0x7f) || trimmed.contains('#') {
        return Err("模板源地址包含无效字符".into());
    }
    let is_https = trimmed.to_ascii_lowercase().starts_with("https://");
    let is_local_http = allow_insecure_local && is_loopback_http(trimmed);
    if !is_https && !is_local_http {
        return Err(if allow_insecure_local {
            "仅支持 HTTPS 地址，或本机 http://localhost / http://127.0.0.1".into()
        } else {
            "远程模板源必须使用 HTTPS 地址".into()
        });
    }
    let after_scheme = trimmed
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or("");
    let authority = after_scheme.split('/').next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err("模板源地址格式无效，不能包含账号凭据".into());
    }
    Ok(trimmed.to_owned())
}

fn normalize_mirror_url(raw: Option<String>) -> Result<Option<String>, String> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let validated = validate_remote_url(trimmed, false)?;
    let normalized = if validated.ends_with('/') {
        validated
    } else {
        format!("{validated}/")
    };
    Ok(Some(normalized))
}

fn validate_source_config(config: &TemplateSourceConfig) -> Result<TemplateSourceConfig, String> {
    validate_source_id(&config.id)?;
    let name = config.name.trim();
    if name.is_empty() || name.encode_utf16().count() > 60 {
        return Err("模板源名称不能为空且最多 60 个字符".into());
    }
    let kind = config.kind.trim();
    if kind != "remote" && kind != "local" {
        return Err("模板源类型仅支持远程源（remote）或本地目录（local）".into());
    }
    let url = if kind == "remote" {
        validate_remote_url(&config.url, config.allow_insecure_local)?
    } else {
        let path = config.url.trim();
        if path.is_empty() || path.len() > 2048 || path.contains('\0') {
            return Err("请选择有效的本地模板文件夹路径".into());
        }
        path.to_owned()
    };
    let public_key = match config.public_key.as_deref().map(str::trim) {
        Some(key) if !key.is_empty() => {
            validate_public_key(key)?;
            Some(key.to_owned())
        }
        _ => None,
    };
    Ok(TemplateSourceConfig {
        id: config.id.clone(),
        name: name.to_owned(),
        kind: kind.to_owned(),
        url,
        public_key,
        enabled: config.enabled,
        allow_insecure_local: kind == "remote" && config.allow_insecure_local,
    })
}

fn safe_relative_feed_path(path: &str) -> Result<&str, String> {
    if path.is_empty()
        || path.len() > 240
        || path.starts_with('/')
        || path.contains('\\')
        || path.contains("://")
        || path.contains('?')
        || path.contains('#')
    {
        return Err("模板清单包含不安全的文件路径".into());
    }
    for segment in path.split('/') {
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || !segment
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        {
            return Err("模板清单包含不安全的文件路径".into());
        }
    }
    Ok(path)
}

fn verify_ed25519(public_key_b64: &str, payload: &[u8], signature_b64: &str) -> Result<(), String> {
    if signature_b64.len() > 160 {
        return Err("模板源签名长度无效".into());
    }
    let key_bytes = validate_public_key(public_key_b64)?;
    let sig_bytes = STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| "模板源签名格式无效")?;
    UnparsedPublicKey::new(&ED25519, key_bytes)
        .verify(payload, &sig_bytes)
        .map_err(|_| "模板源签名校验失败，已保留原缓存".into())
}

fn registry_path(dir: &Path) -> PathBuf {
    dir.join("sources.json")
}

fn source_cache_dir(dir: &Path, id: &str) -> PathBuf {
    dir.join("sources").join(id)
}

fn read_registry(dir: &Path) -> Result<SourceRegistry, String> {
    let path = registry_path(dir);
    match fs::symlink_metadata(&path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Ok(SourceRegistry::default());
        }
        Ok(meta) if meta.is_file() => (),
        _ => return Err("无法读取模板源配置，已保留原记录。请检查 sources.json".into()),
    }
    let raw = read_limited(&path, 512 * 1024)?;
    let registry: SourceRegistry =
        serde_json::from_str(&raw).map_err(|_| "模板源配置损坏，请先备份并恢复 sources.json")?;
    let mut ids = HashSet::new();
    if registry.version != 1
        || registry.sources.len() > MAX_SOURCES
        || registry
            .sources
            .iter()
            .any(|cfg| validate_source_id(&cfg.id).is_err() || !ids.insert(&cfg.id))
    {
        return Err("模板源配置版本或内容不受支持，已保留原记录。请先备份 sources.json".into());
    }
    Ok(registry)
}

fn write_registry(dir: &Path, registry: &SourceRegistry) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(registry).map_err(|_| "无法序列化模板源配置")?;
    atomic_write(&registry_path(dir), &bytes)
}

pub(crate) fn effective_official_base_url(dir: &Path) -> String {
    read_registry(dir)
        .ok()
        .and_then(|registry| registry.official_mirror_url)
        .filter(|url| validate_remote_url(url, false).is_ok())
        .unwrap_or_else(|| official_config().base_url)
}

fn read_source_cache(
    path: &Path,
    expected_source_id: &str,
    is_remote: bool,
) -> Result<SyncedSourceCache, String> {
    let raw = read_limited(path, MAX_SOURCE_CACHE)?;
    let mut cache: SyncedSourceCache =
        serde_json::from_str(&raw).map_err(|_| "自定义模板源缓存损坏")?;
    if cache.format != "yingkuang-source-cache" || cache.version != 1 {
        return Err("自定义模板源缓存格式不支持".into());
    }
    if cache.source_id != expected_source_id
        || !is_valid_sha256(&cache.sha256)
        || cache.template_count == 0
        || cache.template_count > MAX_TEMPLATES_PER_SOURCE
    {
        return Err("自定义模板源缓存校验失败".into());
    }
    // The feed checksum describes the original payload, not this normalized catalog.
    if let Some(digest) = &cache.catalog_sha256
        && *digest != sha256_hex(cache.catalog.as_bytes())
    {
        return Err("自定义模板源缓存内容校验失败".into());
    }
    let validated = extract_templates_from_document(&cache.catalog, expected_source_id, is_remote)?;
    if validated.len() != cache.template_count {
        return Err("自定义模板源缓存模板数量校验失败".into());
    }
    cache.catalog = pack_normalized_catalog(
        expected_source_id,
        &cache.feed_version,
        cache.revision,
        &validated,
    )?;
    cache.catalog_sha256 = Some(sha256_hex(cache.catalog.as_bytes()));
    Ok(cache)
}

fn source_state(dir: &Path, config: TemplateSourceConfig) -> SourceState {
    let is_remote = config.kind == "remote";
    let cache_dir = source_cache_dir(dir, &config.id);
    let current_path = cache_dir.join("current.json");
    let previous = read_source_cache(&cache_dir.join("previous.json"), &config.id, is_remote).ok();
    match read_source_cache(&current_path, &config.id, is_remote) {
        Ok(current) => SourceState {
            config,
            previous_version: previous
                .filter(|prev| prev.sha256 != current.sha256)
                .map(|prev| prev.feed_version),
            current: Some(current),
            issue: None,
        },
        Err(error) if current_path.exists() || previous.is_some() => SourceState {
            config,
            issue: Some(if previous.is_some() {
                format!("{error}；已回退到可用缓存")
            } else {
                format!("{error}；没有可用缓存，请重新同步")
            }),
            current: previous,
            previous_version: None,
        },
        Err(_) => SourceState {
            config,
            current: previous,
            previous_version: None,
            issue: None,
        },
    }
}

fn snapshot_at(dir: &Path) -> Result<SourcesSnapshot, String> {
    let reg = read_registry(dir)?;
    let sources = reg
        .sources
        .into_iter()
        .map(|cfg| source_state(dir, cfg))
        .collect();
    Ok(SourcesSnapshot {
        official_base_url: official_config().base_url,
        official_mirror_url: reg.official_mirror_url,
        sources,
    })
}

fn download_url(
    url: &str,
    limit: usize,
    https_only: bool,
    etag: Option<&str>,
) -> Result<DownloadOutcome, String> {
    let client = template_http_client_with_options(https_only, is_loopback_http(url))?;
    let mut req = client
        .get(url)
        .header(reqwest::header::CACHE_CONTROL, "no-cache");
    if let Some(tag) = etag
        && !tag.is_empty()
        && tag.len() <= 256
    {
        req = req.header(reqwest::header::IF_NONE_MATCH, tag);
    }
    let response = req
        .send()
        .map_err(|cause| format!("无法连接模板源：{cause}"))?;
    if response.status() == reqwest::StatusCode::NOT_MODIFIED {
        return Ok(DownloadOutcome::NotModified);
    }
    if !response.status().is_success() {
        return Err(format!(
            "模板源请求失败（HTTP {}）",
            response.status().as_u16()
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err("模板源响应超过大小上限".into());
    }
    let next_etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());
    let mut data = Vec::new();
    response
        .take((limit + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|_| "模板下载中断，已保留原缓存")?;
    if data.len() > limit {
        return Err("模板源响应超过大小上限".into());
    }
    let text = String::from_utf8(data).map_err(|_| "模板源响应不是有效的 UTF-8 文本")?;
    Ok(DownloadOutcome::Body {
        text,
        etag: next_etag,
    })
}

fn parent_base_url(index_url: &str) -> String {
    let clean = index_url.split('?').next().unwrap_or(index_url);
    if let Some((prefix, _)) = clean.rsplit_once('/') {
        prefix.to_owned()
    } else {
        clean.to_owned()
    }
}

fn sanitize_template_for_source(
    mut template: Value,
    source_id: &str,
    is_remote: bool,
) -> Result<Value, String> {
    if is_remote {
        template["cover"] = Value::String("/demo.jpg".into());
    }
    template["builtIn"] = Value::Bool(false);
    template["sourceId"] = Value::String(source_id.to_owned());
    if let Some(layouts) = template.get_mut("layouts").and_then(Value::as_object_mut) {
        for orientation in ["landscape", "portrait"] {
            if let Some(layers) = layouts
                .get_mut(orientation)
                .and_then(|doc| doc.get_mut("layers"))
                .and_then(Value::as_array_mut)
            {
                for layer in layers {
                    let is_profile = layer["source"].as_str().is_some_and(|s| {
                        matches!(s, "profileName" | "profileCopyright" | "signatureImage")
                    });
                    if is_profile {
                        layer["customValue"] = Value::String(String::new());
                    }
                }
            }
        }
    }
    validate_template_entry(&template, false, is_remote, false)?;
    Ok(template)
}

fn extract_templates_from_document(
    source: &str,
    source_id: &str,
    is_remote: bool,
) -> Result<Vec<Value>, String> {
    let parsed: Value = serde_json::from_str(source).map_err(|_| "模板文件不是有效的 JSON")?;
    let format = parsed["format"].as_str().unwrap_or("");
    let version = parsed["version"].as_u64().unwrap_or(0);
    if !matches!(
        format,
        "yingkuang-builtin-templates" | "yingkuang-template-backup"
    ) || version != 1
    {
        return Err("模板文件格式不受支持，需为映框模板包或备份 JSON".into());
    }
    let items = parsed["templates"]
        .as_array()
        .ok_or("模板文件缺少 templates 数组")?;
    if items.is_empty() || items.len() > MAX_TEMPLATES_PER_SOURCE {
        return Err(format!("模板数量需在 1 到 {MAX_TEMPLATES_PER_SOURCE} 之间"));
    }
    let mut ids = HashSet::new();
    let mut cleaned = Vec::with_capacity(items.len());
    for item in items {
        let sanitized = sanitize_template_for_source(item.clone(), source_id, is_remote)?;
        let id = sanitized["id"].as_str().ok_or("模板缺少有效 ID")?;
        if !ids.insert(id.to_owned()) {
            return Err(format!("模板包中存在重复模板 ID：{id}"));
        }
        cleaned.push(sanitized);
    }
    Ok(cleaned)
}

fn parse_custom_manifest(raw: &str) -> Result<CustomFeedManifest, String> {
    if raw.len() > MAX_SOURCE_INDEX {
        return Err("模板源索引文件过大".into());
    }
    let manifest: CustomFeedManifest =
        serde_json::from_str(raw).map_err(|_| "模板源索引 JSON 格式无效")?;
    if manifest.format != "yingkuang-template-feed"
        || !matches!(manifest.schema_version, 1 | 2)
        || manifest.revision == 0
        || manifest.revision > 9_007_199_254_740_991
        || !safe_version(&manifest.version)
        || manifest.template_count == 0
        || manifest.template_count > MAX_TEMPLATES_PER_SOURCE
        || manifest.notes.chars().count() > 2000
    {
        return Err("模板源索引字段不受支持".into());
    }
    let min_ver = semver::Version::parse(&manifest.min_app_version)
        .map_err(|_| "模板源最低应用版本格式无效")?;
    let app_ver = semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap();
    if app_ver < min_ver {
        return Err(format!(
            "此模板源需要映框 {} 或更高版本",
            manifest.min_app_version
        ));
    }
    Ok(manifest)
}

fn pack_normalized_catalog(
    source_id: &str,
    version: &str,
    revision: u64,
    templates: &[Value],
) -> Result<String, String> {
    let default_id = templates
        .first()
        .and_then(|t| t["id"].as_str())
        .ok_or("模板列表为空")?;
    let value = json!({
        "format": "yingkuang-template-backup",
        "version": 1,
        "exportedAt": "source-sync",
        "sourceId": source_id,
        "contentVersion": version,
        "revision": revision,
        "defaultTemplateId": default_id,
        "templates": templates,
    });
    serde_json::to_string(&value).map_err(|_| "模板缓存序列化失败".into())
}

fn load_manifest_templates<F>(
    manifest: &CustomFeedManifest,
    source_id: &str,
    is_remote: bool,
    mut load_relative: F,
) -> Result<(Vec<Value>, String), String>
where
    F: FnMut(&str, usize) -> Result<String, String>,
{
    let mut all_templates: Vec<Value> = Vec::new();
    let mut seen_ids = HashSet::new();
    let mut aggregate_hasher = Sha256::new();
    let mut total_bytes: usize = 0;

    if let Some(ref packs) = manifest.packs {
        if packs.is_empty() || packs.len() > 64 {
            return Err("模板源分包数量无效".into());
        }
        for pack in packs {
            let rel = safe_relative_feed_path(&pack.path)?;
            if !is_valid_sha256(&pack.sha256) || pack.bytes == 0 || pack.bytes > MAX_SOURCE_PAYLOAD
            {
                return Err("模板源分包校验参数无效".into());
            }
            total_bytes = total_bytes
                .checked_add(pack.bytes)
                .filter(|&sum| sum <= MAX_SOURCE_PAYLOAD)
                .ok_or("模板源总体积超过 8 MB 上限")?;
            let body = load_relative(rel, pack.bytes)?;
            if body.len() != pack.bytes || sha256_hex(body.as_bytes()) != pack.sha256 {
                return Err(format!("分包 {rel} 完整性校验失败"));
            }
            aggregate_hasher.update(body.as_bytes());
            let items = extract_templates_from_document(&body, source_id, is_remote)?;
            if let Some(expected) = pack.template_count
                && items.len() != expected
            {
                return Err(format!("分包 {rel} 模板数量与清单不一致"));
            }
            for item in items {
                let id = item["id"].as_str().unwrap().to_owned();
                if !seen_ids.insert(id.clone()) {
                    return Err(format!("模板源各分包之间存在重复 ID：{id}"));
                }
                all_templates.push(item);
                if all_templates.len() > MAX_TEMPLATES_PER_SOURCE {
                    return Err(format!("单源模板数超过上限 {MAX_TEMPLATES_PER_SOURCE}"));
                }
            }
        }
    } else {
        let rel = safe_relative_feed_path(manifest.path.as_deref().ok_or("模板清单缺少 path")?)?;
        let expected_sha = manifest.sha256.as_deref().ok_or("模板清单缺少 sha256")?;
        let expected_bytes = manifest.bytes.ok_or("模板清单缺少 bytes")?;
        if !is_valid_sha256(expected_sha)
            || expected_bytes == 0
            || expected_bytes > MAX_SOURCE_PAYLOAD
        {
            return Err("模板清单校验字段无效".into());
        }
        let body = load_relative(rel, expected_bytes)?;
        if body.len() != expected_bytes || sha256_hex(body.as_bytes()) != expected_sha {
            return Err("模板文件 SHA-256 校验失败，已保留原缓存".into());
        }
        aggregate_hasher.update(body.as_bytes());
        all_templates = extract_templates_from_document(&body, source_id, is_remote)?;
    }

    if all_templates.len() != manifest.template_count {
        return Err("模板实际数量与索引声明不一致".into());
    }
    Ok((all_templates, format!("{:x}", aggregate_hasher.finalize())))
}

fn sync_remote_feed(
    config: &TemplateSourceConfig,
    index_url: &str,
    index_raw: String,
    etag: Option<String>,
) -> Result<SyncedSourceCache, String> {
    let https_only = !config.allow_insecure_local;
    let base = parent_base_url(index_url);
    let verified_signature = if let Some(ref pub_key) = config.public_key {
        let sig_url = format!("{base}/index.sig");
        let DownloadOutcome::Body { text: sig_raw, .. } =
            download_url(&sig_url, 256, https_only, None)?
        else {
            return Err("无法读取模板源签名文件 index.sig".into());
        };
        verify_ed25519(pub_key, index_raw.as_bytes(), &sig_raw)?;
        true
    } else {
        false
    };

    let manifest = parse_custom_manifest(&index_raw)?;
    let (all_templates, final_sha) =
        load_manifest_templates(&manifest, &config.id, true, |rel, expected_bytes| {
            let url = format!("{base}/{rel}");
            let DownloadOutcome::Body { text, .. } =
                download_url(&url, expected_bytes, https_only, None)?
            else {
                return Err("模板文件下载异常".into());
            };
            Ok(text)
        })?;
    let catalog = pack_normalized_catalog(
        &config.id,
        &manifest.version,
        manifest.revision,
        &all_templates,
    )?;
    Ok(SyncedSourceCache {
        format: "yingkuang-source-cache".into(),
        version: 1,
        source_id: config.id.clone(),
        feed_version: manifest.version,
        revision: manifest.revision,
        notes: manifest.notes,
        sha256: final_sha,
        etag,
        synced_at: now_ms(),
        verified_signature,
        mode: if verified_signature {
            "signed-feed".into()
        } else {
            "https-feed".into()
        },
        catalog_sha256: Some(sha256_hex(catalog.as_bytes())),
        catalog,
        template_count: all_templates.len(),
    })
}

fn fetch_remote_source(
    config: &TemplateSourceConfig,
    current_etag: Option<&str>,
) -> Result<Option<SyncedSourceCache>, String> {
    let https_only = !config.allow_insecure_local;
    let trimmed = config.url.trim();
    let path_without_query = trimmed.split('?').next().unwrap_or(trimmed);
    let probe_url = if path_without_query.to_ascii_lowercase().ends_with(".json") {
        trimmed.to_owned()
    } else if let Some((base, query)) = trimmed.split_once('?') {
        format!("{}/index.json?{query}", base.trim_end_matches('/'))
    } else {
        format!("{}/index.json", trimmed.trim_end_matches('/'))
    };

    let outcome = download_url(&probe_url, MAX_SOURCE_PAYLOAD, https_only, current_etag)?;
    let DownloadOutcome::Body { text, etag } = outcome else {
        return Ok(None); // 304 Not Modified
    };

    let parsed: Value = serde_json::from_str(&text).map_err(|_| "远程模板源返回的不是有效 JSON")?;
    let format = parsed["format"].as_str().unwrap_or("");
    match format {
        "yingkuang-template-feed" => {
            let cache = sync_remote_feed(config, &probe_url, text, etag)?;
            Ok(Some(cache))
        }
        "yingkuang-official-template-package" => {
            let index_str = parsed["index"].as_str().ok_or("离线包缺少 index 字段")?;
            let sig_str = parsed["signature"]
                .as_str()
                .ok_or("离线包缺少 signature 字段")?;
            let catalog_str = parsed["catalog"]
                .as_str()
                .ok_or("离线包缺少 catalog 字段")?;
            let verified_signature = if let Some(ref pub_key) = config.public_key {
                verify_ed25519(pub_key, index_str.as_bytes(), sig_str)?;
                true
            } else {
                false
            };
            let manifest = parse_custom_manifest(index_str)?;
            let expected_sha = manifest.sha256.as_deref().ok_or("离线包索引缺少 sha256")?;
            let expected_bytes = manifest.bytes.ok_or("离线包索引缺少 bytes")?;
            if !is_valid_sha256(expected_sha)
                || expected_bytes == 0
                || expected_bytes > MAX_SOURCE_PAYLOAD
                || catalog_str.len() != expected_bytes
                || sha256_hex(catalog_str.as_bytes()) != expected_sha
            {
                return Err("模板包内容与索引哈希不一致".into());
            }
            let items = extract_templates_from_document(catalog_str, &config.id, true)?;
            if items.len() != manifest.template_count {
                return Err("模板包数量与索引不一致".into());
            }
            let catalog =
                pack_normalized_catalog(&config.id, &manifest.version, manifest.revision, &items)?;
            Ok(Some(SyncedSourceCache {
                format: "yingkuang-source-cache".into(),
                version: 1,
                source_id: config.id.clone(),
                feed_version: manifest.version,
                revision: manifest.revision,
                notes: manifest.notes,
                sha256: expected_sha.to_owned(),
                etag,
                synced_at: now_ms(),
                verified_signature,
                mode: if verified_signature {
                    "signed-package".into()
                } else {
                    "https-package".into()
                },
                catalog_sha256: Some(sha256_hex(catalog.as_bytes())),
                catalog,
                template_count: items.len(),
            }))
        }
        "yingkuang-template-backup" | "yingkuang-builtin-templates" => {
            if config.public_key.is_some() {
                return Err("已配置公钥的签名源必须指向 index.json 清单或带签名模板包".into());
            }
            let digest = sha256_hex(text.as_bytes());
            let items = extract_templates_from_document(&text, &config.id, true)?;
            let version = parsed["contentVersion"]
                .as_str()
                .filter(|v| safe_version(v))
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("file-{}", &digest[..8]));
            let revision = parsed["revision"].as_u64().unwrap_or(1);
            let catalog = pack_normalized_catalog(&config.id, &version, revision, &items)?;
            Ok(Some(SyncedSourceCache {
                format: "yingkuang-source-cache".into(),
                version: 1,
                source_id: config.id.clone(),
                feed_version: version,
                revision,
                notes: "单文件远程模板直链".into(),
                sha256: digest,
                etag,
                synced_at: now_ms(),
                verified_signature: false,
                mode: "direct-json".into(),
                catalog_sha256: Some(sha256_hex(catalog.as_bytes())),
                catalog,
                template_count: items.len(),
            }))
        }
        _ => Err("远程地址不是受支持的映框模板源（支持 index.json 清单或导出的模板 JSON）".into()),
    }
}

fn read_local_confined(root_canon: &Path, rel: &str, max: usize) -> Result<String, String> {
    let rel = safe_relative_feed_path(rel)?;
    let mut cursor = root_canon.to_path_buf();
    for segment in rel.split('/') {
        cursor.push(segment);
        let meta = fs::symlink_metadata(&cursor).map_err(|_| format!("本地目录缺少文件：{rel}"))?;
        if meta.file_type().is_symlink() {
            return Err("拒绝读取模板目录中的符号链接".into());
        }
    }
    if !cursor.is_file() {
        return Err(format!("本地目录缺少文件：{rel}"));
    }
    let canon = fs::canonicalize(&cursor).map_err(|_| format!("本地目录缺少文件：{rel}"))?;
    if !canon.starts_with(root_canon) {
        return Err("拒绝读取模板目录之外的文件".into());
    }
    read_limited(&canon, max)
}

fn fetch_local_source(config: &TemplateSourceConfig) -> Result<SyncedSourceCache, String> {
    let root = Path::new(&config.url);
    let root_canon = fs::canonicalize(root).map_err(|_| "找不到指定的本地模板文件夹")?;
    if !root_canon.is_dir() {
        return Err("本地模板源路径不是文件夹".into());
    }

    let index_path = root_canon.join("index.json");
    if index_path.exists() {
        let index_raw = read_local_confined(&root_canon, "index.json", MAX_SOURCE_INDEX)?;
        let verified_signature = if let Some(ref pub_key) = config.public_key {
            let sig_raw = read_local_confined(&root_canon, "index.sig", 256)?;
            verify_ed25519(pub_key, index_raw.as_bytes(), &sig_raw)?;
            true
        } else {
            false
        };
        let manifest = parse_custom_manifest(&index_raw)?;
        let (all_templates, final_sha) =
            load_manifest_templates(&manifest, &config.id, false, |rel, expected_bytes| {
                read_local_confined(&root_canon, rel, expected_bytes.min(MAX_SOURCE_PAYLOAD))
            })?;
        let catalog = pack_normalized_catalog(
            &config.id,
            &manifest.version,
            manifest.revision,
            &all_templates,
        )?;
        return Ok(SyncedSourceCache {
            format: "yingkuang-source-cache".into(),
            version: 1,
            source_id: config.id.clone(),
            feed_version: manifest.version,
            revision: manifest.revision,
            notes: manifest.notes,
            sha256: final_sha,
            etag: None,
            synced_at: now_ms(),
            verified_signature,
            mode: "local-feed".into(),
            catalog_sha256: Some(sha256_hex(catalog.as_bytes())),
            catalog,
            template_count: all_templates.len(),
        });
    }

    if config.public_key.is_some() {
        return Err("已配置公钥的本地源需要在文件夹根目录提供 index.json 与 index.sig".into());
    }

    let mut json_files: Vec<PathBuf> = Vec::new();
    let entries = fs::read_dir(&root_canon).map_err(|_| "无法读取本地模板文件夹")?;
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.starts_with('.') || !name.to_ascii_lowercase().ends_with(".json") {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.file_type().is_file() {
            continue;
        }
        json_files.push(path);
    }
    json_files.sort();
    if json_files.is_empty() {
        return Err("文件夹中没有找到 .json 模板文件".into());
    }
    if json_files.len() > MAX_LOCAL_FILES {
        return Err(format!("本地目录 JSON 文件过多（上限 {MAX_LOCAL_FILES}）"));
    }

    let mut all_templates = Vec::new();
    let mut seen_ids = HashSet::new();
    let mut hasher = Sha256::new();
    let mut skipped_non_templates = 0usize;
    let mut total_bytes: usize = 0;
    for file in json_files {
        let body = read_limited(&file, MAX_SOURCE_PAYLOAD)?;
        let Ok(items) = extract_templates_from_document(&body, &config.id, false) else {
            skipped_non_templates += 1;
            continue;
        };
        total_bytes = total_bytes
            .checked_add(body.len())
            .filter(|&sum| sum <= MAX_SOURCE_PAYLOAD)
            .ok_or("本地模板文件夹总体积超过 8 MB 上限")?;
        hasher.update(body.as_bytes());
        for item in items {
            let id = item["id"].as_str().unwrap().to_owned();
            if seen_ids.insert(id) {
                all_templates.push(item);
                if all_templates.len() > MAX_TEMPLATES_PER_SOURCE {
                    return Err(format!("本地目录模板数超过上限 {MAX_TEMPLATES_PER_SOURCE}"));
                }
            }
        }
    }
    if all_templates.is_empty() {
        return Err("本地目录中没有有效的映框模板 JSON 文件".into());
    }
    let digest = format!("{:x}", hasher.finalize());
    let version = format!("local-{}", &digest[..8]);
    let catalog = pack_normalized_catalog(&config.id, &version, 1, &all_templates)?;
    let notes = if skipped_non_templates > 0 {
        format!("从本地文件夹加载（忽略 {skipped_non_templates} 个非模板 JSON）")
    } else {
        "从本地文件夹加载".into()
    };
    Ok(SyncedSourceCache {
        format: "yingkuang-source-cache".into(),
        version: 1,
        source_id: config.id.clone(),
        feed_version: version,
        revision: 1,
        notes,
        sha256: digest,
        etag: None,
        synced_at: now_ms(),
        verified_signature: false,
        mode: "local-folder".into(),
        catalog_sha256: Some(sha256_hex(catalog.as_bytes())),
        catalog,
        template_count: all_templates.len(),
    })
}

fn persist_synced_cache(
    dir: &Path,
    cache: SyncedSourceCache,
    is_remote: bool,
) -> Result<SyncedSourceCache, String> {
    let bytes = serde_json::to_vec(&cache).map_err(|_| "无法序列化源缓存")?;
    if bytes.len() > MAX_SOURCE_CACHE {
        return Err("模板源缓存体积超过 12 MB 上限".into());
    }
    let cache_dir = source_cache_dir(dir, &cache.source_id);
    let current_path = cache_dir.join("current.json");
    if let Ok(existing) = read_source_cache(&current_path, &cache.source_id, is_remote)
        && existing.sha256 != cache.sha256
    {
        let prev_bytes = serde_json::to_vec(&existing).map_err(|_| "无法保存源回退记录")?;
        atomic_write(&cache_dir.join("previous.json"), &prev_bytes)?;
    }
    atomic_write(&current_path, &bytes)?;
    Ok(cache)
}

fn sync_source_at(dir: &Path, id: &str) -> Result<SourceState, String> {
    let (config, existing_cache) = {
        let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
        let reg = read_registry(dir)?;
        let cfg = reg
            .sources
            .into_iter()
            .find(|item| item.id == id)
            .ok_or("找不到指定的模板源")?;
        let is_remote = cfg.kind == "remote";
        let existing = read_source_cache(
            &source_cache_dir(dir, id).join("current.json"),
            id,
            is_remote,
        )
        .ok();
        (cfg, existing)
    };

    let fetched = if config.kind == "remote" {
        fetch_remote_source(
            &config,
            existing_cache.as_ref().and_then(|c| c.etag.as_deref()),
        )?
    } else {
        Some(fetch_local_source(&config)?)
    };

    let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
    let latest_reg = read_registry(dir)?;
    let current_cfg = latest_reg
        .sources
        .into_iter()
        .find(|item| item.id == id)
        .ok_or("模板源在同步期间已被移除")?;
    if current_cfg.kind != config.kind
        || current_cfg.url != config.url
        || current_cfg.public_key != config.public_key
        || current_cfg.allow_insecure_local != config.allow_insecure_local
    {
        return Err("模板源配置在同步期间已变更，请重新同步".into());
    }
    let is_remote = current_cfg.kind == "remote";
    if let Some(cache) = fetched {
        persist_synced_cache(dir, cache, is_remote)?;
    } else if let Some(mut existing) = existing_cache {
        existing.synced_at = now_ms();
        let bytes = serde_json::to_vec(&existing).map_err(|_| "无法更新同步时间")?;
        atomic_write(&source_cache_dir(dir, id).join("current.json"), &bytes)?;
    }
    Ok(source_state(dir, current_cfg))
}

fn test_source_config(raw: TemplateSourceConfig) -> Result<SourceTestResult, String> {
    let config = validate_source_config(&raw)?;
    let start = Instant::now();
    let cache = if config.kind == "remote" {
        fetch_remote_source(&config, None)?.ok_or("模板源未返回内容")?
    } else {
        fetch_local_source(&config)?
    };
    let latency_ms = start.elapsed().as_millis() as u64;
    let message = format!(
        "连接正常：发现 {} 个模板（{}，{}）",
        cache.template_count,
        cache.feed_version,
        if cache.verified_signature {
            "Ed25519 签名已验证"
        } else if config.kind == "local" {
            "本地目录"
        } else {
            "HTTPS 校验通过"
        }
    );
    Ok(SourceTestResult {
        ok: true,
        latency_ms,
        version: cache.feed_version,
        template_count: cache.template_count,
        signed: cache.verified_signature,
        mode: cache.mode,
        message,
    })
}

fn save_source_at(dir: &Path, raw: TemplateSourceConfig) -> Result<SourcesSnapshot, String> {
    let config = validate_source_config(&raw)?;
    let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
    let mut reg = read_registry(dir)?;
    let duplicate_name = reg
        .sources
        .iter()
        .any(|item| item.id != config.id && item.name.to_lowercase() == config.name.to_lowercase());
    if duplicate_name {
        return Err("已有同名模板源，请换一个名称".into());
    }
    if let Some(existing) = reg.sources.iter_mut().find(|item| item.id == config.id) {
        let target_changed = existing.url != config.url
            || existing.kind != config.kind
            || existing.public_key != config.public_key
            || existing.allow_insecure_local != config.allow_insecure_local;
        *existing = config.clone();
        if target_changed {
            // Drop stale/unverified caches when source URL, type or signing key changes.
            let cache_dir = source_cache_dir(dir, &config.id);
            if cache_dir.exists() {
                let _ = fs::remove_dir_all(&cache_dir);
            }
        }
    } else {
        if reg.sources.len() >= MAX_SOURCES {
            return Err(format!("最多支持配置 {MAX_SOURCES} 个自定义模板源"));
        }
        reg.sources.push(config);
    }
    write_registry(dir, &reg)?;
    snapshot_at(dir)
}

fn remove_source_at(dir: &Path, id: &str) -> Result<SourcesSnapshot, String> {
    validate_source_id(id)?;
    let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
    let mut reg = read_registry(dir)?;
    reg.sources.retain(|item| item.id != id);
    write_registry(dir, &reg)?;
    let cache_dir = source_cache_dir(dir, id);
    if cache_dir.exists() {
        let _ = fs::remove_dir_all(&cache_dir);
    }
    snapshot_at(dir)
}

fn rollback_source_at(dir: &Path, id: &str) -> Result<SourceState, String> {
    validate_source_id(id)?;
    let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
    let reg = read_registry(dir)?;
    let config = reg
        .sources
        .into_iter()
        .find(|item| item.id == id)
        .ok_or("找不到指定的模板源")?;
    let is_remote = config.kind == "remote";
    let cache_dir = source_cache_dir(dir, id);
    let previous = read_source_cache(&cache_dir.join("previous.json"), id, is_remote)?;
    let bytes = serde_json::to_vec(&previous).map_err(|_| "模板源回退失败")?;
    atomic_write(&cache_dir.join("current.json"), &bytes)?;
    Ok(SourceState {
        config,
        current: Some(previous),
        previous_version: None,
        issue: None,
    })
}

#[tauri::command]
pub(crate) async fn list_template_sources(
    app: tauri::AppHandle,
) -> Result<SourcesSnapshot, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
        snapshot_at(&dir)
    })
    .await
    .map_err(|_| "读取模板源列表失败")?
}

#[tauri::command]
pub(crate) async fn set_official_mirror(
    app: tauri::AppHandle,
    url: Option<String>,
) -> Result<SourcesSnapshot, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let normalized = normalize_mirror_url(url)?;
        let _guard = SOURCES_LOCK.lock().map_err(|_| "模板源正忙")?;
        let mut reg = read_registry(&dir)?;
        reg.official_mirror_url = normalized;
        write_registry(&dir, &reg)?;
        snapshot_at(&dir)
    })
    .await
    .map_err(|_| "保存官方镜像地址失败")?
}

#[tauri::command]
pub(crate) async fn save_template_source(
    app: tauri::AppHandle,
    config: TemplateSourceConfig,
) -> Result<SourcesSnapshot, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || save_source_at(&dir, config))
        .await
        .map_err(|_| "保存模板源失败")?
}

#[tauri::command]
pub(crate) async fn remove_template_source(
    app: tauri::AppHandle,
    id: String,
) -> Result<SourcesSnapshot, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || remove_source_at(&dir, &id))
        .await
        .map_err(|_| "移除模板源失败")?
}

#[tauri::command]
pub(crate) async fn sync_template_source(
    app: tauri::AppHandle,
    id: String,
) -> Result<SourceState, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || sync_source_at(&dir, &id))
        .await
        .map_err(|_| "同步模板源失败")?
}

#[tauri::command]
pub(crate) async fn rollback_template_source(
    app: tauri::AppHandle,
    id: String,
) -> Result<SourceState, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || rollback_source_at(&dir, &id))
        .await
        .map_err(|_| "回退模板源失败")?
}

#[tauri::command]
pub(crate) async fn test_template_source(
    config: TemplateSourceConfig,
) -> Result<SourceTestResult, String> {
    tauri::async_runtime::spawn_blocking(move || test_source_config(config))
        .await
        .map_err(|_| "测试模板源连接失败")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::rand::SystemRandom;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use std::io::Write;
    use std::net::TcpListener;
    use std::thread;

    fn sample_backup_json(name_suffix: &str) -> String {
        let builtin: Value =
            serde_json::from_str(include_str!("../../src/data/builtin-templates.json")).unwrap();
        let mut first = builtin["templates"][0].clone();
        first["id"] = Value::String(format!("custom-{name_suffix}"));
        first["name"] = Value::String(format!("测试模板 {name_suffix}"));
        first["builtIn"] = Value::Bool(false);
        first["category"] = Value::String("film".into());
        first["tags"] = json!(["胶片", "测试"]);
        first["cover"] = Value::String("data:image/jpeg;base64,/9j/4AAQSkZJRg==".into());
        serde_json::to_string_pretty(&json!({
            "format": "yingkuang-template-backup",
            "version": 1,
            "exportedAt": "2026-12-14T00:00:00Z",
            "defaultTemplateId": format!("custom-{name_suffix}"),
            "templates": [first]
        }))
        .unwrap()
    }

    fn spawn_http_server(
        routes: Vec<(String, String, Option<String>)>,
        expected_requests: usize,
    ) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = thread::spawn(move || {
            for _ in 0..expected_requests {
                let Ok((mut stream, _)) = listener.accept() else {
                    break;
                };
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let path = req
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("/");
                let if_none_match = req.lines().find_map(|line| {
                    let lower = line.to_ascii_lowercase();
                    lower
                        .strip_prefix("if-none-match:")
                        .map(|_| line.split_once(':').unwrap().1.trim().to_owned())
                });
                if let Some((_, body, etag)) = routes.iter().find(|(p, _, _)| p == path) {
                    if let (Some(req_tag), Some(res_tag)) = (&if_none_match, etag)
                        && req_tag == res_tag
                    {
                        let _ = write!(
                            stream,
                            "HTTP/1.1 304 Not Modified\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        );
                        continue;
                    }
                    let etag_hdr = etag
                        .as_ref()
                        .map(|t| format!("ETag: {t}\r\n"))
                        .unwrap_or_default();
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n{etag_hdr}Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                } else {
                    let _ = write!(
                        stream,
                        "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    );
                }
            }
        });
        (format!("http://127.0.0.1:{}", addr.port()), handle)
    }

    #[test]
    fn official_mirror_url_validation_and_persistence() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(
            effective_official_base_url(temp.path()),
            official_config().base_url
        );
        assert!(normalize_mirror_url(Some("http://insecure.example.com".into())).is_err());
        assert!(normalize_mirror_url(Some("https://user:pass@cdn.example.com".into())).is_err());
        let mirror = normalize_mirror_url(Some("https://cdn.example.com/yingkuang".into()))
            .unwrap()
            .unwrap();
        assert_eq!(mirror, "https://cdn.example.com/yingkuang/");
        let reg = SourceRegistry {
            version: 1,
            official_mirror_url: Some(mirror.clone()),
            sources: vec![],
        };
        write_registry(temp.path(), &reg).unwrap();
        assert_eq!(effective_official_base_url(temp.path()), mirror);
    }

    #[test]
    fn invalid_registries_are_never_overwritten_by_source_edits() {
        let temp = tempfile::tempdir().unwrap();
        let path = registry_path(temp.path());
        assert!(snapshot_at(temp.path()).unwrap().sources.is_empty());
        for raw in ["{broken", r#"{"version":99,"sources":[]}"#] {
            fs::write(&path, raw).unwrap();
            assert!(snapshot_at(temp.path()).is_err());
            assert!(remove_source_at(temp.path(), "my-local").is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), raw);
        }
    }

    #[test]
    fn local_folder_source_syncs_plain_json_and_supports_rollback() {
        let data_dir = tempfile::tempdir().unwrap();
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("pack1.json"), sample_backup_json("v1")).unwrap();
        fs::write(folder.path().join("notes.json"), r#"{"unrelated": true}"#).unwrap();

        let cfg = TemplateSourceConfig {
            id: "my-local".into(),
            name: "本机胶片目录".into(),
            kind: "local".into(),
            url: folder.path().to_string_lossy().into_owned(),
            public_key: None,
            enabled: true,
            allow_insecure_local: false,
        };
        save_source_at(data_dir.path(), cfg).unwrap();
        let first = sync_source_at(data_dir.path(), "my-local").unwrap();
        let first_ver = first.current.as_ref().unwrap().feed_version.clone();
        assert_eq!(first.current.as_ref().unwrap().template_count, 1);
        assert!(first.previous_version.is_none());

        fs::write(folder.path().join("pack1.json"), sample_backup_json("v2")).unwrap();
        let second = sync_source_at(data_dir.path(), "my-local").unwrap();
        assert_ne!(second.current.as_ref().unwrap().feed_version, first_ver);
        assert_eq!(second.previous_version.as_deref(), Some(first_ver.as_str()));

        // A missing current file is still a fallback, not a successful sync
        // that deliberately removed any templates added in the newer cache.
        let current = source_cache_dir(data_dir.path(), "my-local").join("current.json");
        fs::rename(&current, current.with_extension("missing")).unwrap();
        let fallback = source_state(data_dir.path(), second.config.clone());
        assert_eq!(fallback.current.as_ref().unwrap().feed_version, first_ver);
        assert!(fallback.issue.as_ref().unwrap().contains("回退"));

        let rolled = rollback_source_at(data_dir.path(), "my-local").unwrap();
        assert_eq!(rolled.current.as_ref().unwrap().feed_version, first_ver);
    }

    #[test]
    fn remote_direct_json_strips_remote_covers_and_honors_etag_304() {
        let data_dir = tempfile::tempdir().unwrap();
        let body = sample_backup_json("remote1");
        let (base, handle) = spawn_http_server(
            vec![("/my.json".into(), body, Some("\"etag-v1\"".into()))],
            2,
        );
        let cfg = TemplateSourceConfig {
            id: "r2-direct".into(),
            name: "个人直链源".into(),
            kind: "remote".into(),
            url: format!("{base}/my.json"),
            public_key: None,
            enabled: true,
            allow_insecure_local: true,
        };
        save_source_at(data_dir.path(), cfg).unwrap();
        let synced = sync_source_at(data_dir.path(), "r2-direct").unwrap();
        let cache = synced.current.unwrap();
        assert_eq!(cache.template_count, 1);
        assert_eq!(cache.mode, "direct-json");
        assert_eq!(cache.etag.as_deref(), Some("\"etag-v1\""));
        let parsed: Value = serde_json::from_str(&cache.catalog).unwrap();
        // Remote cover is stripped to /demo.jpg for safety
        assert_eq!(parsed["templates"][0]["cover"], "/demo.jpg");
        assert_eq!(parsed["templates"][0]["sourceId"], "r2-direct");

        // Second sync triggers 304 Not Modified cleanly
        let again = sync_source_at(data_dir.path(), "r2-direct").unwrap();
        assert_eq!(again.current.unwrap().sha256, cache.sha256);
        handle.join().unwrap();
    }

    #[test]
    fn remote_signed_multipack_feed_v2_verifies_signature_and_rejects_tampering() {
        let rng = SystemRandom::new();
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng).unwrap();
        let key_pair = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let pub_b64 = STANDARD.encode(key_pair.public_key().as_ref());

        let pack_a = sample_backup_json("packa");
        let pack_b = sample_backup_json("packb");
        let index = serde_json::to_string_pretty(&json!({
            "format": "yingkuang-template-feed",
            "schemaVersion": 2,
            "revision": 1,
            "version": "2026.12.1",
            "minAppVersion": "0.6.0-beta.1",
            "templateCount": 2,
            "notes": "双分包签名测试",
            "packs": [
                { "path": "packs/a.json", "sha256": sha256_hex(pack_a.as_bytes()), "bytes": pack_a.len(), "templateCount": 1 },
                { "path": "packs/b.json", "sha256": sha256_hex(pack_b.as_bytes()), "bytes": pack_b.len(), "templateCount": 1 }
            ]
        }))
        .unwrap();
        let sig = STANDARD.encode(key_pair.sign(index.as_bytes()).as_ref());

        let (base, handle) = spawn_http_server(
            vec![
                ("/index.json".into(), index.clone(), None),
                ("/index.sig".into(), sig, None),
                ("/packs/a.json".into(), pack_a, None),
                ("/packs/b.json".into(), pack_b, None),
            ],
            4,
        );

        let cfg = TemplateSourceConfig {
            id: "signed-cdn".into(),
            name: "签名多包 CDN".into(),
            kind: "remote".into(),
            url: format!("{base}/"),
            public_key: Some(pub_b64.clone()),
            enabled: true,
            allow_insecure_local: true,
        };
        let tested = test_source_config(cfg).unwrap();
        assert!(tested.ok);
        assert!(tested.signed);
        assert_eq!(tested.template_count, 2);
        assert_eq!(tested.version, "2026.12.1");
        handle.join().unwrap();

        // Tampered signature must fail
        let (bad_base, bad_handle) = spawn_http_server(
            vec![
                ("/index.json".into(), index, None),
                ("/index.sig".into(), STANDARD.encode([0u8; 64]), None),
            ],
            2,
        );
        let bad_cfg = TemplateSourceConfig {
            id: "signed-bad".into(),
            name: "篡改测试".into(),
            kind: "remote".into(),
            url: bad_base,
            public_key: Some(pub_b64),
            enabled: true,
            allow_insecure_local: true,
        };
        assert!(test_source_config(bad_cfg).is_err());
        bad_handle.join().unwrap();
    }

    #[test]
    fn unsafe_paths_and_reserved_source_ids_are_rejected() {
        assert!(safe_relative_feed_path("../secret.json").is_err());
        assert!(safe_relative_feed_path("/etc/passwd").is_err());
        assert!(safe_relative_feed_path("https://evil.com/a.json").is_err());
        assert!(safe_relative_feed_path("packs/minimal.json").is_ok());
        assert!(validate_source_id("official").is_err());
        assert!(validate_source_id("personal").is_err());
        assert!(validate_source_id("bad/id").is_err());
        assert!(validate_source_id("my-cdn_1").is_ok());
    }

    #[test]
    fn direct_json_query_url_and_cache_invalidation_on_edit() {
        let root = tempfile::tempdir().unwrap();
        let body = sample_backup_json("query-tpl");
        let (base, handle) = spawn_http_server(vec![("/templates.json?v=2".into(), body, None)], 1);
        let cfg = TemplateSourceConfig {
            id: "query-src".into(),
            name: "带参数直链".into(),
            kind: "remote".into(),
            url: format!("{base}/templates.json?v=2"),
            public_key: None,
            enabled: true,
            allow_insecure_local: true,
        };
        save_source_at(root.path(), cfg.clone()).unwrap();
        let synced = sync_source_at(root.path(), "query-src").unwrap();
        assert_eq!(synced.current.as_ref().unwrap().template_count, 1);
        handle.join().unwrap();

        // Changing URL/key must purge stale cache so old templates are not served under new trust config.
        let mut updated = cfg;
        updated.url = format!("{base}/other.json");
        let snap = save_source_at(root.path(), updated).unwrap();
        let state = snap
            .sources
            .iter()
            .find(|s| s.config.id == "query-src")
            .unwrap();
        assert!(state.current.is_none());
    }

    #[test]
    fn tampered_disk_cache_and_bad_local_cover_are_rejected() {
        let root = tempfile::tempdir().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let mut bad_doc: Value = serde_json::from_str(&sample_backup_json("bad-cover")).unwrap();
        bad_doc["templates"][0]["cover"] = Value::String("/bad cover name.jpg".into());
        fs::write(
            folder.path().join("bad.json"),
            serde_json::to_string(&bad_doc).unwrap(),
        )
        .unwrap();
        let cfg = TemplateSourceConfig {
            id: "bad-local".into(),
            name: "错误封面目录".into(),
            kind: "local".into(),
            url: folder.path().to_string_lossy().into(),
            public_key: None,
            enabled: true,
            allow_insecure_local: false,
        };
        assert!(test_source_config(cfg).is_err());

        // Write valid source, then tamper sourceId in current.json on disk
        let good_folder = tempfile::tempdir().unwrap();
        fs::write(
            good_folder.path().join("ok.json"),
            sample_backup_json("ok-tpl"),
        )
        .unwrap();
        let good_cfg = TemplateSourceConfig {
            id: "tamper-test".into(),
            name: "防篡改缓存".into(),
            kind: "local".into(),
            url: good_folder.path().to_string_lossy().into(),
            public_key: None,
            enabled: true,
            allow_insecure_local: false,
        };
        save_source_at(root.path(), good_cfg).unwrap();
        sync_source_at(root.path(), "tamper-test").unwrap();
        let cache_path = source_cache_dir(root.path(), "tamper-test").join("current.json");
        let mut cache_json: Value =
            serde_json::from_str(&fs::read_to_string(&cache_path).unwrap()).unwrap();
        let mut altered = cache_json.clone();
        let mut catalog: Value =
            serde_json::from_str(altered["catalog"].as_str().unwrap()).unwrap();
        catalog["templates"][0]["name"] = json!("意外修改");
        altered["catalog"] = json!(catalog.to_string());
        fs::write(&cache_path, altered.to_string()).unwrap();
        assert!(read_source_cache(&cache_path, "tamper-test", false).is_err());
        // Legacy records lack the local checksum. Re-validate and normalize them.
        altered.as_object_mut().unwrap().remove("catalogSha256");
        fs::write(&cache_path, altered.to_string()).unwrap();
        assert!(
            read_source_cache(&cache_path, "tamper-test", false)
                .unwrap()
                .catalog_sha256
                .is_some()
        );
        cache_json["sourceId"] = Value::String("other-source".into());
        fs::write(&cache_path, serde_json::to_vec(&cache_json).unwrap()).unwrap();
        let snap = snapshot_at(root.path()).unwrap();
        let state = snap
            .sources
            .iter()
            .find(|s| s.config.id == "tamper-test")
            .unwrap();
        assert!(state.current.is_none());
        assert!(state.issue.as_ref().unwrap().contains("请重新同步"));
    }

    #[cfg(unix)]
    #[test]
    fn local_feed_rejects_symlink_inside_root() {
        let folder = tempfile::tempdir().unwrap();
        let payload = sample_backup_json("sym-tpl");
        fs::write(folder.path().join("real.json"), &payload).unwrap();
        std::os::unix::fs::symlink(
            folder.path().join("real.json"),
            folder.path().join("link.json"),
        )
        .unwrap();
        let index = serde_json::to_string_pretty(&json!({
            "format": "yingkuang-template-feed",
            "schemaVersion": 2,
            "revision": 1,
            "version": "2026.12.2",
            "minAppVersion": "0.6.0-beta.1",
            "path": "link.json",
            "sha256": sha256_hex(payload.as_bytes()),
            "bytes": payload.len(),
            "templateCount": 1,
            "notes": ""
        }))
        .unwrap();
        fs::write(folder.path().join("index.json"), index).unwrap();
        let cfg = TemplateSourceConfig {
            id: "sym-local".into(),
            name: "符号链接拒绝测试".into(),
            kind: "local".into(),
            url: folder.path().to_string_lossy().into(),
            public_key: None,
            enabled: true,
            allow_insecure_local: false,
        };
        let err = test_source_config(cfg).unwrap_err();
        assert!(err.contains("符号链接"));
    }
}
