use base64::{Engine as _, engine::general_purpose::STANDARD};
use ring::signature::{ED25519, UnparsedPublicKey};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::Manager;

const MAX_CATALOG: usize = 2 * 1024 * 1024;
const MAX_INDEX: usize = 16 * 1024;
const MAX_PACKAGE: usize = 8 * 1024 * 1024;
static CACHE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Config {
    pub(crate) base_url: String,
    pub(crate) public_key: String,
    pub(crate) bundled_revision: u64,
}
pub(crate) fn config() -> Config {
    serde_json::from_str(include_str!("../../src/data/template-update.json"))
        .expect("embedded update configuration")
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct SignedIndex {
    index: String,
    signature: String,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct OfficialPackage {
    format: String,
    version: u8,
    index: String,
    signature: String,
    catalog: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    format: String,
    schema_version: u8,
    revision: u64,
    version: String,
    min_app_version: String,
    path: String,
    sha256: String,
    bytes: usize,
    template_count: usize,
    notes: String,
    fonts: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CacheStatus {
    current: Option<OfficialPackage>,
    previous_version: Option<String>,
    issue: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct UpdateCheck {
    #[serde(flatten)]
    signed: SignedIndex,
    compatible: bool,
}

pub(crate) fn safe_version(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.as_bytes()[0].is_ascii_alphanumeric()
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

fn manifest(signed: &SignedIndex, public_key: &str) -> Result<Manifest, String> {
    if signed.index.len() > MAX_INDEX || signed.signature.len() > 128 {
        return Err("模板更新索引过大".into());
    }
    let key = STANDARD
        .decode(public_key)
        .map_err(|_| "模板更新公钥无效")?;
    let signature = STANDARD
        .decode(signed.signature.trim())
        .map_err(|_| "模板更新签名无效")?;
    UnparsedPublicKey::new(&ED25519, key)
        .verify(signed.index.as_bytes(), &signature)
        .map_err(|_| "模板更新签名校验失败，已保留原模板")?;
    let value: Manifest =
        serde_json::from_str(&signed.index).map_err(|_| "模板更新索引格式不正确")?;
    let historical = value.revision < config().bundled_revision;
    if value.format != "yingkuang-template-feed"
        || value.schema_version != 1
        || value.revision == 0
        || value.revision > 9_007_199_254_740_991
        || !safe_version(&value.version)
        || value.path != format!("releases/{}/templates.json", value.version)
        || value.sha256.len() != 64
        || !value
            .sha256
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        || value.bytes == 0
        || value.bytes > MAX_CATALOG
        || !(1..=100).contains(&value.template_count)
        || value.notes.chars().count() > 2000
        || value.fonts.len() > crate::fonts::builtin_count()
        || !value.fonts.iter().all(|font| {
            crate::fonts::is_builtin(font)
                || (historical
                    && font.len() <= 80
                    && font.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                    && !font.starts_with("YingkuangFont")
                    && font
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b" -".contains(&b)))
        })
    {
        return Err("模板更新索引字段不受支持".into());
    }
    semver::Version::parse(&value.min_app_version).map_err(|_| "模板最低版本格式无效")?;
    Ok(value)
}

fn compatible(value: &Manifest) -> bool {
    semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap()
        >= semver::Version::parse(&value.min_app_version).unwrap()
}
pub(crate) fn short_text(value: &Value, max: usize) -> bool {
    value
        .as_str()
        .is_some_and(|s| s.encode_utf16().count() <= max)
}
pub(crate) fn identifier(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        !s.is_empty()
            && s.len() <= 100
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
            && !matches!(s, "__proto__" | "constructor" | "prototype")
    })
}

pub(crate) fn validate_optional_metadata(template: &Value) -> Result<(), String> {
    if let Some(category) = template.get("category")
        && !category.as_str().is_some_and(|c| {
            matches!(
                c,
                "minimal" | "blur" | "film" | "editorial" | "dark" | "social" | "custom"
            )
        })
    {
        return Err("模板风格分类字段无效".into());
    }
    if let Some(tags) = template.get("tags") {
        let Some(items) = tags.as_array() else {
            return Err("模板标签必须是数组".into());
        };
        if items.len() > 12 {
            return Err("模板标签不能超过 12 个".into());
        }
        let mut seen = HashSet::new();
        for item in items {
            let Some(text) = item.as_str() else {
                return Err("模板标签无效".into());
            };
            let trimmed = text.trim();
            if trimmed.is_empty()
                || trimmed.encode_utf16().count() > 24
                || !seen.insert(trimmed.to_lowercase())
            {
                return Err("模板标签内容无效或重复".into());
            }
        }
    }
    if let Some(author) = template.get("author")
        && !short_text(author, 80)
    {
        return Err("模板作者信息无效".into());
    }
    Ok(())
}

pub(crate) fn is_loopback_http(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("http://localhost:")
        || lower.starts_with("http://localhost/")
        || lower == "http://localhost"
        || lower.starts_with("http://127.0.0.1:")
        || lower.starts_with("http://127.0.0.1/")
        || lower == "http://127.0.0.1"
}

fn is_valid_local_cover(cover: &str) -> bool {
    if cover.len() > 2_000_000 {
        return false;
    }
    if let Some(rest) = cover.strip_prefix('/') {
        let Some((stem, ext)) = rest.rsplit_once('.') else {
            return false;
        };
        return !stem.is_empty()
            && !stem.starts_with('/')
            && !stem.contains("//")
            && stem
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"/_-".contains(&c))
            && matches!(ext, "jpg" | "jpeg" | "png" | "webp");
    }
    for prefix in [
        "data:image/jpeg;base64,",
        "data:image/png;base64,",
        "data:image/webp;base64,",
    ] {
        if let Some(payload) = cover.strip_prefix(prefix) {
            return !payload.is_empty()
                && payload
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c));
        }
    }
    false
}

pub(crate) fn validate_template_entry(
    template: &Value,
    require_builtin: bool,
    require_demo_cover: bool,
    allowed_archive_fonts: Option<&[String]>,
) -> Result<(), String> {
    let cover_ok = if require_demo_cover {
        template["cover"] == "/demo.jpg"
    } else {
        template["cover"].as_str().is_some_and(is_valid_local_cover)
    };
    if !identifier(&template["id"])
        || !short_text(&template["name"], 120)
        || template["name"].as_str().unwrap().trim().is_empty()
        || !short_text(&template["description"], 500)
        || (require_builtin && template["builtIn"] != true)
        || (!require_builtin && !template["builtIn"].is_boolean())
        || !cover_ok
        || template["updatedAt"]
            .as_f64()
            .is_none_or(|v| !v.is_finite())
    {
        return Err("模板基本信息无效，或包含不允许的图片地址".into());
    }
    validate_optional_metadata(template)?;
    let layouts = &template["layouts"];
    if !layouts.is_object()
        || (layouts.get("landscape").is_none() && layouts.get("portrait").is_none())
    {
        return Err("模板没有可用布局".into());
    }
    for orientation in ["landscape", "portrait"] {
        let Some(document) = layouts.get(orientation) else {
            continue;
        };
        if document["version"] != 1 {
            return Err("模板文档版本不支持".into());
        }
        crate::export::validate_template_document(document)?;
        for region in ["top", "bottom", "left", "right"] {
            let settings = &document["regions"][region];
            if !settings["enabled"].is_boolean()
                || settings["safePadding"]
                    .as_f64()
                    .is_none_or(|v| !(0.0..=100.0).contains(&v))
                || ![-90, 0, 90].contains(&settings["direction"].as_i64().unwrap_or(1))
            {
                return Err("模板区域参数无效".into());
            }
        }
        let layers = document["layers"].as_array().ok_or("模板图层无效")?;
        let mut layer_ids = HashSet::new();
        for layer in layers {
            let source = layer["source"].as_str().ok_or("模板内容来源无效")?;
            let known = [
                "camera",
                "make",
                "model",
                "lens",
                "focalLength",
                "aperture",
                "shutter",
                "iso",
                "capturedAt",
                "capturedDate",
                "capturedTime",
                "exposureBias",
                "whiteBalance",
                "meteringMode",
                "exposureProgram",
                "focalLength35mm",
                "artist",
                "copyright",
                "fileName",
                "dimensions",
                "custom",
                "profileName",
                "profileCopyright",
                "signatureImage",
                "brandMark",
                "shape",
                "paletteStrip",
                "vectorMark",
            ];
            let exif = source.strip_prefix("exif:").is_some_and(|key| {
                !key.is_empty()
                    && key.len() <= 120
                    && key
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"_ ()/.,+:-".contains(&c))
            });
            if !short_text(&layer["id"], 100)
                || layer["id"].as_str().unwrap().trim().is_empty()
                || !layer_ids.insert(layer["id"].as_str().unwrap())
                || !short_text(&layer["name"], 120)
                || (!known.contains(&source) && !exif)
                || (source == "brandMark" && layer["customValue"].as_str() != Some(""))
                || layer["textOptions"].get("maxHeight").is_some_and(|v| {
                    v.as_f64()
                        .is_none_or(|height| !(0.0..=200.0).contains(&height))
                })
                || !short_text(&layer["customValue"], 2000)
                || !short_text(&layer["fontFamily"], 200)
                || ![400, 500, 600, 700].contains(&layer["fontWeight"].as_u64().unwrap_or(0))
                || !layer["visible"].is_boolean()
            {
                return Err("模板图层字段无效".into());
            }
            if let Some(options) = layer.get("brandOptions") {
                let fields = options.as_object().ok_or("标识设置无效")?;
                if source != "brandMark"
                    || !fields.iter().all(|(key, value)| match key.as_str() {
                        "field" => {
                            matches!(value.as_str(), Some("make" | "lens" | "avatar" | "studio"))
                        }
                        "ink" => matches!(
                            value.as_str(),
                            Some("original" | "auto" | "text" | "custom")
                        ),
                        "variant" => matches!(
                            value.as_str(),
                            Some("standard" | "black" | "white" | "color" | "auto")
                        ),
                        "mode" => matches!(value.as_str(), Some("prefer" | "image" | "text")),
                        "round" => value.is_boolean(),
                        "width" | "maxHeight" => value.is_number(),
                        "tint" => value.as_str().is_some_and(|c| {
                            c.len() == 7
                                && c.starts_with('#')
                                && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
                        }),
                        _ => false,
                    })
                {
                    return Err("模板标识设置无效或包含本机资源".into());
                }
            }
            let non_text = matches!(
                source,
                "signatureImage" | "shape" | "paletteStrip" | "vectorMark"
            );
            if let Some(archives) = allowed_archive_fonts
                && !non_text
                && layer["fontFamily"]
                    .as_str()
                    .unwrap()
                    .split(',')
                    .any(|font| {
                        !crate::fonts::is_builtin(font.trim())
                            && !archives.iter().any(|s| s == font.trim())
                            && !["serif", "sans-serif", "monospace"].contains(&font.trim())
                    })
            {
                return Err("官方模板需要额外字体，请先更新软件".into());
            }
        }
        if let Some(rules) = document.get("distributions") {
            let rules = rules.as_array().ok_or("模板等间距规则无效")?;
            if rules.len() > 100 {
                return Err("模板等间距规则过多".into());
            }
            let mut used = HashSet::new();
            for rule in rules {
                if let Some(range) = rule.get("range") {
                    let reference = range["reference"].as_str().unwrap_or("");
                    let ratio = range["ratio"].as_f64().unwrap_or(f64::NAN);
                    let anchor = range["anchor"].as_f64().unwrap_or(f64::NAN);
                    if !range.is_object()
                        || !matches!(
                            reference,
                            "canvas" | "photo" | "top" | "bottom" | "left" | "right"
                        )
                        || !ratio.is_finite()
                        || range
                            .get("gap")
                            .is_some_and(|v| v.as_f64().is_none_or(|n| !(0.0..=200.0).contains(&n)))
                        || ratio <= 0.0
                        || ratio > 1.0
                        || !(anchor as f32).is_finite()
                    {
                        return Err("模板分布范围无效".into());
                    }
                }
                let axis = rule["axis"]
                    .as_str()
                    .filter(|v| matches!(*v, "x" | "y"))
                    .ok_or("模板等间距方向无效")?;
                let ids = rule["layerIds"]
                    .as_array()
                    .filter(|v| {
                        ((if rule.get("range").is_some() || rule.get("free").is_some() {
                            2
                        } else {
                            3
                        })..=100)
                            .contains(&v.len())
                    })
                    .ok_or("模板等间距图层无效")?;
                let number =
                    |n: &serde_json::Value| n.as_f64().is_some_and(|v| (v as f32).is_finite());
                if rule.get("free").is_some_and(|free| {
                    rule.get("range").is_some()
                        || free
                            .get("gap")
                            .is_some_and(|v| v.as_f64().is_none_or(|n| !(0.0..=200.0).contains(&n)))
                        || !number(&free["anchor"])
                        || !number(&free["span"])
                        || free["span"].as_f64().unwrap_or_default() <= 0.
                }) || rule.get("offsets").is_some_and(|values| {
                    values
                        .as_array()
                        .is_none_or(|a| a.len() != ids.len() || !a.iter().all(number))
                }) {
                    return Err("模板分布位置无效".into());
                }
                if let Some(sections) = rule.get("sections") {
                    let sections = sections
                        .as_array()
                        .filter(|v| !v.is_empty() && v.len() <= ids.len() / 2)
                        .ok_or("模板分组范围无效")?;
                    let mut claimed = HashSet::new();
                    for part in sections {
                        let members = part["layerIds"]
                            .as_array()
                            .filter(|v| v.len() >= 2 && v.len() < ids.len())
                            .ok_or("模板分组成员无效")?;
                        if !ids.windows(members.len()).any(|w| w == members)
                            || !members.iter().all(|id| claimed.insert(id.as_str()))
                            || !matches!(
                                part["reference"].as_str(),
                                Some("canvas" | "photo" | "top" | "bottom" | "left" | "right")
                            )
                            || part["ratio"].as_f64().is_none_or(|n| n <= 0. || n > 1.)
                        {
                            return Err("模板分组范围无效".into());
                        }
                    }
                }
                for id in ids {
                    let id = id.as_str().ok_or("模板等间距图层无效")?;
                    if !layer_ids.contains(id) || !used.insert((axis, id)) {
                        return Err("模板等间距图层重复或不存在".into());
                    }
                }
            }
        }
        if let Some(rules) = document.get("alignments") {
            let rules = rules.as_array().ok_or("模板对齐规则无效")?;
            if rules.len() > 300 {
                return Err("模板对齐规则过多".into());
            }
            let mut used = HashSet::new();
            for rule in rules {
                if rule.get("inset").is_some_and(|v| {
                    v.as_f64().is_none_or(|n| !(0.0..=2000.0).contains(&n))
                        || rule["reference"] == "selection"
                        || !matches!(
                            rule["action"].as_str(),
                            Some("left" | "right" | "top" | "bottom")
                        )
                }) {
                    return Err("模板对齐边距无效".into());
                }
                let action = rule["action"]
                    .as_str()
                    .filter(|v| {
                        matches!(
                            *v,
                            "left"
                                | "center-x"
                                | "right"
                                | "top"
                                | "center-y"
                                | "bottom"
                                | "third-1"
                                | "third-2"
                                | "quarter-1"
                                | "quarter-2"
                                | "quarter-3"
                                | "fifth-1"
                                | "fifth-2"
                                | "fifth-3"
                                | "fifth-4"
                        )
                    })
                    .ok_or("模板对齐方式无效")?;
                let reference = rule["reference"]
                    .as_str()
                    .filter(|v| {
                        matches!(
                            *v,
                            "canvas" | "photo" | "selection" | "top" | "bottom" | "left" | "right"
                        )
                    })
                    .ok_or("模板对齐参照无效")?;
                // Legacy thirds remain readable; new fractions need a stable outer reference.
                if reference == "selection"
                    && (action.starts_with("quarter-") || action.starts_with("fifth-"))
                {
                    return Err("等分定位需要画布、照片或参数区参照".into());
                }
                let axis = match action {
                    "third-1" | "third-2" | "quarter-1" | "quarter-2" | "quarter-3" | "fifth-1"
                    | "fifth-2" | "fifth-3" | "fifth-4"
                        if matches!(reference, "left" | "right") =>
                    {
                        "x"
                    }
                    "left" | "center-x" | "right" => "x",
                    _ => "y",
                };
                let ids = rule["layerIds"]
                    .as_array()
                    .filter(|v| (1..=100).contains(&v.len()))
                    .ok_or("模板对齐图层无效")?;
                if rule.get("maxWidthRatio").is_some_and(|ratio| {
                    reference == "selection"
                        || !matches!(action, "left" | "right" | "center-x")
                        || ratio.as_f64().is_none_or(|r| !(0.01..=1.0).contains(&r))
                }) || rule.get("fitOnlyGap").is_some_and(|gap| {
                    rule.get("maxWidthRatio").is_none()
                        || rule.get("alignStartTo").is_some()
                        || gap.as_f64().is_none_or(|n| !(0.0..=200.0).contains(&n))
                }) || rule.get("alignStartTo").is_some_and(|anchor| {
                    action != "right"
                        || reference == "selection"
                        || ids.contains(anchor)
                        || anchor.as_str().is_none_or(|id| !layer_ids.contains(id))
                }) {
                    return Err("模板行宽或列对齐参照无效".into());
                }
                for id in ids {
                    let id = id.as_str().ok_or("模板对齐图层无效")?;
                    if !layer_ids.contains(id)
                        || (rule.get("fitOnlyGap").is_none() && !used.insert((axis, id)))
                        || (rule.get("maxWidthRatio").is_some() && !used.insert(("fit", id)))
                    {
                        return Err("模板对齐图层重复或不存在".into());
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
fn validate_catalog(source: &str, expected_count: usize) -> Result<(), String> {
    validate_catalog_fonts(source, expected_count, &[])
}

fn validate_catalog_fonts(
    source: &str,
    expected_count: usize,
    archives: &[String],
) -> Result<(), String> {
    let catalog: Value = serde_json::from_str(source).map_err(|_| "官方模板不是有效 JSON")?;
    let templates = catalog["templates"]
        .as_array()
        .ok_or("官方模板缺少模板列表")?;
    let mut ids = HashSet::new();
    if catalog["format"] != "yingkuang-builtin-templates"
        || catalog["version"] != 1
        || templates.len() != expected_count
    {
        return Err("官方模板格式不支持".into());
    }
    for template in templates {
        validate_template_entry(template, true, true, Some(archives))?;
        if !ids.insert(template["id"].as_str().unwrap()) {
            return Err("官方模板存在重复 ID".into());
        }
    }
    if !ids.contains(catalog["defaultTemplateId"].as_str().unwrap_or("")) {
        return Err("官方默认模板不存在".into());
    }
    Ok(())
}

fn verify_package(pack: &OfficialPackage) -> Result<Manifest, String> {
    if pack.format != "yingkuang-official-template-package" || pack.version != 1 {
        return Err("不是受支持的官方模板包".into());
    }
    let value = manifest(
        &SignedIndex {
            index: pack.index.clone(),
            signature: pack.signature.clone(),
        },
        &config().public_key,
    )?;
    if !compatible(&value) {
        return Err(format!(
            "此模板需要映框 {} 或更高版本",
            value.min_app_version
        ));
    }
    if pack.catalog.len() != value.bytes
        || format!("{:x}", Sha256::digest(pack.catalog.as_bytes())) != value.sha256
    {
        return Err("官方模板文件校验失败，已保留原模板".into());
    }
    // Only authenticated, older snapshots may use names declared by that
    // release but no longer installed. The current catalog stays strict.
    let archive: &[String] = if value.revision < config().bundled_revision {
        &value.fonts
    } else {
        &[]
    };
    validate_catalog_fonts(&pack.catalog, value.template_count, archive)?;
    let catalog: Value = serde_json::from_str(&pack.catalog).map_err(|_| "官方模板格式无效")?;
    if catalog["revision"].as_u64() != Some(value.revision)
        || catalog["contentVersion"] != value.version
    {
        return Err("官方模板内容版本与签名索引不一致".into());
    }
    Ok(value)
}

pub(crate) fn read_limited(path: &Path, max: usize) -> Result<String, String> {
    let file = fs::File::open(path).map_err(|_| "无法读取本机模板缓存")?;
    let mut data = Vec::new();
    file.take((max + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|_| "读取模板文件失败")?;
    if data.len() > max {
        return Err("模板文件过大".into());
    }
    String::from_utf8(data).map_err(|_| "模板文件不是 UTF-8".into())
}
fn read_package(path: &Path) -> Result<Option<OfficialPackage>, String> {
    let pack = serde_json::from_str(&read_limited(path, MAX_PACKAGE)?)
        .map_err(|_| "本机官方模板缓存损坏")?;
    // An older installation may have cached a catalog with fewer templates.
    let revision = verify_package(&pack)?.revision;
    Ok((revision >= config().bundled_revision).then_some(pack))
}
pub(crate) fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("模板缓存目录无效")?;
    fs::create_dir_all(parent).map_err(|_| "无法创建模板缓存目录")?;
    let mut temporary =
        tempfile::NamedTempFile::new_in(parent).map_err(|_| "无法创建临时模板文件")?;
    temporary
        .write_all(bytes)
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|_| "无法完整保存模板，请检查磁盘空间")?;
    temporary
        .persist(path)
        .map_err(|_| "无法切换官方模板缓存，已保留原模板")?;
    Ok(())
}
fn status(directory: &Path) -> CacheStatus {
    let current = directory.join("current.json");
    let previous = read_package(&directory.join("previous.json"))
        .ok()
        .flatten();
    match read_package(&current) {
        Ok(Some(pack)) => CacheStatus {
            previous_version: previous
                .filter(|p| p.index != pack.index)
                .and_then(|p| verify_package(&p).ok().map(|m| m.version)),
            current: Some(pack),
            issue: None,
        },
        Err(error) if current.exists() => CacheStatus {
            current: previous,
            previous_version: None,
            issue: Some(format!("{error}；继续使用可用的离线模板")),
        },
        Ok(None) | Err(_) => CacheStatus {
            current: previous,
            previous_version: None,
            issue: None,
        },
    }
}
fn install(directory: &Path, pack: OfficialPackage) -> Result<CacheStatus, String> {
    let incoming = verify_package(&pack)?;
    let _guard = CACHE_LOCK.lock().map_err(|_| "模板缓存正忙，请重试")?;
    let current = status(directory).current.or_else(|| {
        if incoming.revision > config().bundled_revision {
            serde_json::from_str::<OfficialPackage>(include_str!(
                "../../src/data/bundled-template-package.json"
            ))
            .ok()
            .filter(|pack| verify_package(pack).is_ok())
        } else {
            None
        }
    });
    if incoming.revision < config().bundled_revision
        || current
            .as_ref()
            .and_then(|p| verify_package(p).ok())
            .is_some_and(|m| m.revision > incoming.revision)
    {
        return Err("此模板版本较旧，请使用恢复上一版功能".into());
    }
    if let Some(current) = current {
        if current.index == pack.index {
            return Ok(status(directory));
        }
        if verify_package(&current)?.revision == incoming.revision {
            return Err("官方模板版本号重复且内容不一致，已保留原模板".into());
        }
        atomic_write(
            &directory.join("previous.json"),
            &serde_json::to_vec(&current).map_err(|_| "无法保存模板回退记录")?,
        )?;
    }
    atomic_write(
        &directory.join("current.json"),
        &serde_json::to_vec(&pack).map_err(|_| "模板包序列化失败")?,
    )?;
    Ok(status(directory))
}
pub(crate) fn template_http_client_with_options(
    https_only: bool,
    bypass_proxy: bool,
) -> Result<reqwest::blocking::Client, String> {
    // rustls-no-provider requires selection before reqwest starts its runtime.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let redirect = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= 3 {
            return attempt.error("重定向次数过多");
        }
        let target = attempt.url();
        let allowed_scheme =
            target.scheme() == "https" || (!https_only && is_loopback_http(target.as_str()));
        if !allowed_scheme {
            return attempt.error("拒绝重定向到不受信任的非 HTTPS 地址");
        }
        attempt.follow()
    });
    let mut builder = reqwest::blocking::Client::builder()
        .https_only(https_only)
        .redirect(redirect)
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("Yingkuang/", env!("CARGO_PKG_VERSION")));
    if bypass_proxy {
        builder = builder.no_proxy();
    }
    builder.build().map_err(|_| "无法初始化模板下载连接".into())
}
fn template_http_client() -> Result<reqwest::blocking::Client, String> {
    template_http_client_with_options(true, false)
}
fn download_from(base_url: &str, path: &str, limit: usize) -> Result<String, String> {
    let client = template_http_client()?;
    let trimmed = base_url.trim_end_matches('/');
    let response = client
        .get(format!("{trimmed}/{path}"))
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .send()
        .map_err(|_| "无法连接官方模板源，请稍后重试或离线导入")?;
    if !response.status().is_success() {
        return Err(format!(
            "官方模板源暂不可用（HTTP {}），已有模板仍可离线使用",
            response.status().as_u16()
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err("官方模板响应过大".into());
    }
    let mut data = Vec::new();
    response
        .take((limit + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|_| "模板下载中断，已保留原模板")?;
    if data.len() > limit {
        return Err("官方模板响应过大".into());
    }
    String::from_utf8(data).map_err(|_| "官方模板响应格式无效".into())
}
#[cfg(test)]
fn download(path: &str, limit: usize) -> Result<String, String> {
    download_from(&config().base_url, path, limit)
}
pub(crate) fn directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("templates"))
        .map_err(|_| "无法定位模板缓存目录".into())
}

#[tauri::command]
pub(crate) async fn read_official_templates(app: tauri::AppHandle) -> Result<CacheStatus, String> {
    let path = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CACHE_LOCK.lock().map_err(|_| "模板缓存正忙")?;
        Ok(status(&path))
    })
    .await
    .map_err(|_| "模板缓存读取任务失败")?
}
#[tauri::command]
pub(crate) async fn check_template_update(app: tauri::AppHandle) -> Result<UpdateCheck, String> {
    let dir = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let base_url = crate::template_sources::effective_official_base_url(&dir);
        let signed = SignedIndex {
            index: download_from(&base_url, "index.json", MAX_INDEX)?,
            signature: download_from(&base_url, "index.sig", 128)?
                .trim()
                .to_owned(),
        };
        let value = manifest(&signed, &config().public_key)?;
        Ok(UpdateCheck {
            signed,
            compatible: compatible(&value),
        })
    })
    .await
    .map_err(|_| "模板更新检查任务失败")?
}
#[tauri::command]
pub(crate) async fn install_template_update(
    app: tauri::AppHandle,
    signed: SignedIndex,
) -> Result<CacheStatus, String> {
    let path = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let value = manifest(&signed, &config().public_key)?;
        if !compatible(&value) {
            return Err(format!(
                "此模板需要映框 {} 或更高版本",
                value.min_app_version
            ));
        }
        let base_url = crate::template_sources::effective_official_base_url(&path);
        let catalog = download_from(&base_url, &value.path, value.bytes)?;
        install(
            &path,
            OfficialPackage {
                format: "yingkuang-official-template-package".into(),
                version: 1,
                index: signed.index,
                signature: signed.signature,
                catalog,
            },
        )
    })
    .await
    .map_err(|_| "模板更新安装任务失败")?
}
#[tauri::command]
pub(crate) async fn import_official_templates(
    app: tauri::AppHandle,
    source: String,
) -> Result<CacheStatus, String> {
    let path = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if source.len() > MAX_PACKAGE {
            return Err("官方模板包超过 8 MB".into());
        }
        let pack = serde_json::from_str(&source).map_err(|_| "不是有效的官方模板包")?;
        install(&path, pack)
    })
    .await
    .map_err(|_| "官方模板导入任务失败")?
}
#[tauri::command]
pub(crate) async fn rollback_official_templates(
    app: tauri::AppHandle,
) -> Result<CacheStatus, String> {
    let path = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = CACHE_LOCK.lock().map_err(|_| "模板缓存正忙")?;
        let previous = read_package(&path.join("previous.json"))?
            .ok_or("上一版模板早于软件内置版本，已保留当前模板")?;
        atomic_write(
            &path.join("current.json"),
            &serde_json::to_vec(&previous).map_err(|_| "模板回退失败")?,
        )?;
        // The previous file stays intact so a failed pointer switch is recoverable.
        Ok(CacheStatus {
            current: Some(previous),
            previous_version: None,
            issue: None,
        })
    })
    .await
    .map_err(|_| "模板回退任务失败")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signed_history_validates_before_retired_font_fallback() {
        let mut pack: OfficialPackage = serde_json::from_str(include_str!(
            "../../template-feed/releases/2026.12.17/official-templates.json"
        ))
        .unwrap();
        let manifest = verify_package(&pack).unwrap();
        assert!(manifest.revision < config().bundled_revision);
        assert!(validate_catalog(&pack.catalog, manifest.template_count).is_err());
        pack.catalog.push(' ');
        assert!(verify_package(&pack).is_err());
    }

    #[test]
    fn template_http_client_initializes_tls_without_network() {
        let first = template_http_client().expect("cold HTTPS client initialization");
        let second = template_http_client().expect("repeated HTTPS client initialization");
        drop((first, second));
        tauri::async_runtime::block_on(async {
            tauri::async_runtime::spawn_blocking(|| {
                drop(template_http_client().expect("Tauri blocking worker HTTPS client"));
            })
            .await
            .expect("Tauri blocking worker completed");
        });
    }
    fn published_catalog() -> (Value, usize) {
        let pack = published();
        let index: Manifest = serde_json::from_str(&pack.index).unwrap();
        (
            serde_json::from_str(&pack.catalog).unwrap(),
            index.template_count,
        )
    }
    fn published() -> OfficialPackage {
        serde_json::from_str(include_str!("../../src/data/bundled-template-package.json")).unwrap()
    }
    #[test]
    #[ignore = "requires the deployed public GitHub Pages template feed"]
    fn official_feed_network_smoke() {
        let signed = SignedIndex {
            index: download("index.json", MAX_INDEX).unwrap(),
            signature: download("index.sig", 128).unwrap().trim().into(),
        };
        let metadata = manifest(&signed, &config().public_key).unwrap();
        let catalog = download(&metadata.path, metadata.bytes).unwrap();
        let pack = OfficialPackage {
            format: "yingkuang-official-template-package".into(),
            version: 1,
            index: signed.index,
            signature: signed.signature,
            catalog,
        };
        let directory = tempfile::tempdir().unwrap();
        let result = install(directory.path(), pack).unwrap();
        assert!(result.current.is_some());
        println!(
            "Verified public template feed {} with {} templates",
            metadata.version, metadata.template_count
        );
    }
    #[test]
    fn actual_published_package_has_valid_signature_hash_fonts_and_documents() {
        let value = verify_package(&published()).unwrap();
        let bundled = include_str!("../../src/data/builtin-templates.json");
        validate_catalog(bundled, value.template_count).unwrap();
    }
    #[test]
    fn older_signed_cache_cannot_replace_the_bundled_catalog_or_become_a_rollback() {
        let temp = tempfile::tempdir().unwrap();
        let old = include_bytes!("../../template-feed/releases/2026.10.3/official-templates.json");
        for file in ["current.json", "previous.json"] {
            fs::write(temp.path().join(file), old).unwrap();
        }
        let initial = status(temp.path());
        assert!(initial.current.is_none() && initial.issue.is_none());
        let updated = install(temp.path(), published()).unwrap();
        assert!(updated.current.is_some() && updated.previous_version.is_none());
    }
    #[test]
    fn tampering_and_unsupported_payloads_do_not_replace_existing_cache() {
        let temp = tempfile::tempdir().unwrap();
        let pack = published();
        install(temp.path(), pack.clone()).unwrap();
        let original = fs::read(temp.path().join("current.json")).unwrap();
        let mut changed = pack.clone();
        changed.catalog.push(' ');
        assert!(install(temp.path(), changed).is_err());
        let mut changed = pack;
        changed.index.push(' ');
        assert!(install(temp.path(), changed).is_err());
        assert_eq!(
            fs::read(temp.path().join("current.json")).unwrap(),
            original
        );
    }
    #[test]
    fn corrupt_cache_uses_verified_previous_without_deleting_corrupt_data() {
        let temp = tempfile::tempdir().unwrap();
        let pack = published();
        fs::write(
            temp.path().join("previous.json"),
            serde_json::to_vec(&pack).unwrap(),
        )
        .unwrap();
        fs::write(temp.path().join("current.json"), b"broken").unwrap();
        let result = status(temp.path());
        assert!(result.current.is_some());
        assert!(result.issue.is_some());
        assert_eq!(
            fs::read(temp.path().join("current.json")).unwrap(),
            b"broken"
        );
    }
    #[test]
    fn distribution_ranges_validate_ratios_references_and_two_members() {
        let (mut catalog, count) = published_catalog();
        let document = &mut catalog["templates"][0]["layouts"]["landscape"];
        let members: Vec<Value> = document["layers"]
            .as_array()
            .unwrap()
            .iter()
            .take(2)
            .map(|layer| layer["id"].clone())
            .collect();
        let range = serde_json::json!({"reference":"canvas","ratio":0.6,"anchor":0.5});
        document["distributions"] =
            serde_json::json!([{"axis":"x","layerIds":members,"range":range}]);
        assert!(validate_catalog(&catalog.to_string(), count).is_ok());
        for invalid_range in [
            Value::Null,
            serde_json::json!({}),
            serde_json::json!({"reference":"selection","ratio":0.6,"anchor":0.5}),
            serde_json::json!({"reference":"canvas","ratio":0.0,"anchor":0.5}),
            serde_json::json!({"reference":"canvas","ratio":1.1,"anchor":0.5}),
            serde_json::json!({"reference":"canvas","ratio":0.6,"anchor":1e40}),
        ] {
            let mut invalid = catalog.clone();
            invalid["templates"][0]["layouts"]["landscape"]["distributions"][0]["range"] =
                invalid_range;
            assert!(validate_catalog(&invalid.to_string(), count).is_err());
        }
        catalog["templates"][0]["layouts"]["landscape"]["distributions"][0]
            .as_object_mut()
            .unwrap()
            .remove("range");
        assert!(validate_catalog(&catalog.to_string(), count).is_err());
        let path = "/templates/0/layouts/landscape/distributions/0";
        let row = catalog.pointer_mut(path).unwrap();
        row["free"] = serde_json::json!({"anchor":0.5,"span":0.25,"gap":14});
        assert!(validate_catalog(&catalog.to_string(), count).is_ok());
        for gap in [
            serde_json::json!(-1),
            serde_json::json!(201),
            serde_json::json!("14"),
        ] {
            catalog.pointer_mut(path).unwrap()["free"]["gap"] = gap;
            assert!(validate_catalog(&catalog.to_string(), count).is_err());
        }
    }
    #[test]
    fn split_rows_validate_offsets_ranges_and_independent_sizing() {
        let (mut catalog, count) = published_catalog();
        let doc = &mut catalog["templates"][0]["layouts"]["landscape"];
        let ids: Vec<_> = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .take(3)
            .map(|layer| layer["id"].clone())
            .collect();
        let section = serde_json::json!({"layerIds":&ids[..2],"reference":"canvas","ratio":0.4});
        doc["distributions"] = serde_json::json!([{
            "axis":"x","layerIds":ids,"sections":[section],"offsets":[0,1,0],
            "free":{"anchor":0.5,"span":0.6}
        }]);
        doc["alignments"] = serde_json::json!([
            {"layerIds":ids,"action":"right","reference":"canvas","maxWidthRatio":0.7,"fitOnlyGap":12},
            {"layerIds":&ids[..2],"action":"left","reference":"photo"}
        ]);
        assert!(validate_catalog(&catalog.to_string(), count).is_ok());
        let mut duplicate = catalog.clone();
        duplicate["templates"][0]["layouts"]["landscape"]["alignments"][1]["maxWidthRatio"] =
            0.2.into();
        assert!(validate_catalog(&duplicate.to_string(), count).is_err());
        for (field, value) in [
            ("offsets", serde_json::json!([1, 2])),
            ("offsets", serde_json::json!([1, 2, "3"])),
            ("free", serde_json::json!({"anchor":0.5,"span":-1})),
            (
                "range",
                serde_json::json!({"reference":"canvas","ratio":0.4,"anchor":0.5}),
            ),
            ("sections", serde_json::json!([section, section])),
            (
                "sections",
                serde_json::json!([{"layerIds":[ids[0],ids[2]],"reference":"photo","ratio":0.4}]),
            ),
        ] {
            let mut bad = catalog.clone();
            bad["templates"][0]["layouts"]["landscape"]["distributions"][0][field] = value;
            assert!(
                validate_catalog(&bad.to_string(), count).is_err(),
                "{field}"
            );
        }
    }

    #[test]
    fn vector_dot_requires_a_circular_non_bleed_shape() {
        let (catalog, _) = published_catalog();
        let mut doc = catalog["templates"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| &t["layouts"]["landscape"])
            .find(|d| {
                d["layers"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|l| l["shapeOptions"]["kind"] == "dot")
            })
            .unwrap()
            .clone();
        let index = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .position(|l| l["shapeOptions"]["kind"] == "dot")
            .unwrap();
        assert!(crate::export::validate_template_document(&doc).is_ok());
        doc["layers"][index]["shapeOptions"]["fullWidth"] = true.into();
        assert!(crate::export::validate_template_document(&doc).is_err());
        doc["layers"][index]["shapeOptions"]["fullWidth"] = false.into();
        doc["layers"][index]["shapeOptions"]["height"] = 999.into();
        assert!(crate::export::validate_template_document(&doc).is_err());
    }

    #[test]
    fn alignment_rules_validate_references_axes_and_members() {
        let (mut catalog, count) = published_catalog();
        let document = &mut catalog["templates"][0]["layouts"]["landscape"];
        let members: Vec<Value> = document["layers"]
            .as_array()
            .unwrap()
            .iter()
            .take(3)
            .map(|layer| layer["id"].clone())
            .collect();
        let rule = serde_json::json!({"action":"center-x","reference":"bottom","layerIds":members});
        document["alignments"] = serde_json::json!([rule.clone()]);
        assert!(validate_catalog(&catalog.to_string(), count).is_ok());
        let mut free_row = catalog.clone();
        let free = &mut free_row["templates"][0]["layouts"]["landscape"]["alignments"][0];
        free["maxWidthRatio"] = serde_json::json!(0.6);
        free["fitOnlyGap"] = serde_json::json!(12);
        assert!(validate_catalog(&free_row.to_string(), count).is_ok());
        for invalid in [
            serde_json::json!(-1),
            serde_json::json!(201),
            serde_json::json!("12"),
        ] {
            free_row["templates"][0]["layouts"]["landscape"]["alignments"][0]["fitOnlyGap"] =
                invalid;
            assert!(validate_catalog(&free_row.to_string(), count).is_err());
        }
        for (field, value) in [
            ("fitOnlyGap", serde_json::json!(8)),
            ("action", serde_json::json!("execute")),
            ("reference", serde_json::json!("missing")),
            ("layerIds", serde_json::json!([])),
            ("layerIds", serde_json::json!(["missing"])),
            ("layerIds", serde_json::json!([members[0], members[0]])),
        ] {
            let mut invalid = catalog.clone();
            invalid["templates"][0]["layouts"]["landscape"]["alignments"][0][field] = value;
            assert!(validate_catalog(&invalid.to_string(), count).is_err());
        }
        for action in [
            "third-1",
            "third-2",
            "quarter-1",
            "quarter-2",
            "quarter-3",
            "fifth-1",
            "fifth-2",
            "fifth-3",
            "fifth-4",
        ] {
            let mut second = rule.clone();
            second["action"] = serde_json::json!(action);
            second["reference"] = serde_json::json!("left");
            catalog["templates"][0]["layouts"]["landscape"]["alignments"] =
                serde_json::json!([rule, second]);
            assert!(validate_catalog(&catalog.to_string(), count).is_err());
            catalog["templates"][0]["layouts"]["landscape"]["alignments"][1]["reference"] =
                serde_json::json!("bottom");
            assert!(validate_catalog(&catalog.to_string(), count).is_ok());
        }
        for action in ["quarter-0", "quarter-4", "fifth-0", "fifth-5"] {
            catalog["templates"][0]["layouts"]["landscape"]["alignments"][1]["action"] =
                serde_json::json!(action);
            assert!(validate_catalog(&catalog.to_string(), count).is_err());
        }
        for action in [
            "third-1",
            "third-2",
            "quarter-1",
            "quarter-2",
            "quarter-3",
            "fifth-1",
            "fifth-2",
            "fifth-3",
            "fifth-4",
        ] {
            catalog["templates"][0]["layouts"]["landscape"]["alignments"] =
                serde_json::json!([{"action":action,"reference":"selection","layerIds":members}]);
            assert_eq!(
                validate_catalog(&catalog.to_string(), count).is_ok(),
                action.starts_with("third-")
            );
        }
    }
    #[test]
    fn malformed_rules_external_covers_and_missing_fonts_are_rejected() {
        let (catalog, count) = published_catalog();
        for (pointer, value) in [
            (
                "/templates/0/cover",
                Value::String("https://example.com/photo.jpg".into()),
            ),
            (
                "/templates/0/layouts/landscape/layers/0/fontFamily",
                Value::String("Unknown Font".into()),
            ),
            (
                "/templates/0/layouts/landscape/distributions/0/layerIds/0",
                Value::String("missing".into()),
            ),
        ] {
            let mut changed = catalog.clone();
            *changed.pointer_mut(pointer).unwrap() = value;
            assert!(validate_catalog(&changed.to_string(), count).is_err());
        }
    }
}
