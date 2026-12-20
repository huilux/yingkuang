mod contact_sheet;
mod graphics;
mod ink;
#[cfg(test)]
mod layout_parity;
mod marks;
mod preflight;
use preflight::inspect_export_source;
mod tasks;
mod typography;
mod variable_kerning;
use crate::{
    ExifSnapshot, apply_orientation,
    original::{self, Original},
    read_exif,
};
use ab_glyph::{Font, FontArc, PxScale};
use base64::prelude::*;
use image::{
    DynamicImage, ImageDecoder, ImageEncoder, ImageReader, Pixel, Rgba, RgbaImage,
    codecs::{
        jpeg::JpegEncoder,
        png::{CompressionType, FilterType as PngFilterType, PngEncoder},
    },
    imageops::{self, FilterType},
};
#[cfg(test)]
use imageproc::drawing::draw_text_mut;
use lcms2::{Intent, PixelFormat, Profile, Transform};
use little_exif::{exif_tag::ExifTag, ifd::ExifTagGroup, metadata::Metadata};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{BufWriter, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};
use tauri::{AppHandle, Emitter};

static EXPORT_TASKS: tasks::Tasks = tasks::Tasks::new();

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    items: Vec<ExportItem>,
    settings: ExportSettings,
    #[serde(default)]
    assets: HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportItem {
    #[serde(default)]
    source_revision: Option<String>,
    #[serde(default)]
    contact_sheet: Option<contact_sheet::ContactSheet>,
    path: String,
    document: EditorDocument,
    #[serde(default)]
    overrides: HashMap<String, String>,
    #[serde(default)]
    output_suffix: Option<String>,
    #[serde(default)]
    crop: Option<PhotoCrop>,
}

impl ExportRequest {
    fn expand_assets(&mut self) {
        if self.assets.is_empty() {
            return;
        }
        fn expand_item(item: &mut ExportItem, assets: &HashMap<String, String>) {
            for value in item.overrides.values_mut() {
                if let Some(key) = value.strip_prefix("@asset:")
                    && let Some(asset) = assets.get(key)
                {
                    value.clone_from(asset);
                }
            }
            if let Some(sheet) = &mut item.contact_sheet {
                for child in &mut sheet.items {
                    expand_item(child, assets);
                }
            }
        }
        for item in &mut self.items {
            expand_item(item, &self.assets);
        }
    }
    // The public desktop boundary requires an inspected version for every
    // real photo, including the children of a contact sheet. Synthetic page
    // envelopes do not refer to an additional original.
    fn check_revisions(&self) -> Result<(), String> {
        for item in &self.items {
            let originals = item.contact_sheet.as_ref().map_or_else(
                || std::slice::from_ref(item),
                |sheet| sheet.items.as_slice(),
            );
            if originals
                .iter()
                .any(|item| item.source_revision.as_deref().is_none_or(str::is_empty))
            {
                return Err("缺少原片版本信息，请重新载入照片并核对后再导出".into());
            }
        }
        Ok(())
    }
}
#[derive(Debug, Clone, Deserialize)]
struct PhotoCrop {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(default)]
    rotation: f64,
}

fn normalized_rotation(rotation: f64) -> Result<f64, String> {
    if !rotation.is_finite() || rotation.abs() > 180.0 {
        return Err("旋转角度无效，请使用 -180° 至 180° 之间的角度".into());
    }
    let angle = (rotation + 180.0).rem_euclid(360.0) - 180.0;
    Ok((angle * 1_000_000.0 + 0.5).floor() / 1_000_000.0)
}

fn rotation_dimensions(width: u32, height: u32, rotation: f64) -> Result<(u32, u32), String> {
    let rotation = normalized_rotation(rotation)?;
    let quarter = (rotation / 90.0).round() as i32;
    let fine = (rotation - f64::from(quarter) * 90.0).abs().to_radians();
    let (w, h) = if quarter.abs() % 2 == 1 {
        (height, width)
    } else {
        (width, height)
    };
    if fine < 1e-10 {
        return Ok((w, h));
    }
    let (w, h) = (f64::from(w), f64::from(h));
    let (sin, cos) = fine.sin_cos();
    let (shorter, longer) = (w.min(h), w.max(h));
    let (rw, rh) = if shorter <= 2.0 * sin * cos * longer || (sin - cos).abs() < 1e-10 {
        (
            shorter / 2.0 / if w >= h { sin } else { cos },
            shorter / 2.0 / if w >= h { cos } else { sin },
        )
    } else {
        let cos2 = cos * cos - sin * sin;
        ((w * cos - h * sin) / cos2, (h * cos - w * sin) / cos2)
    };
    Ok((
        ((rw + 1e-9).floor() as u32).max(1),
        ((rh + 1e-9).floor() as u32).max(1),
    ))
}

// Coordinates refer to the orientation-corrected, rotated safe rectangle. Keep this nearest-edge
// rounding in sync with photo-crop.ts; even a subpixel selection retains one pixel.
fn crop_rectangle(
    width: u32,
    height: u32,
    crop: Option<&PhotoCrop>,
) -> Result<(u32, u32, u32, u32), String> {
    let (width, height) = rotation_dimensions(width, height, crop.map_or(0.0, |c| c.rotation))?;
    let Some(crop) = crop else {
        return Ok((0, 0, width, height));
    };
    if width == 0
        || height == 0
        || ![crop.x, crop.y, crop.width, crop.height]
            .iter()
            .all(|v| v.is_finite())
        || crop.x < 0.0
        || crop.y < 0.0
        || crop.width <= 0.0
        || crop.height <= 0.0
        || crop.x + crop.width > 1.0 + 1e-9
        || crop.y + crop.height > 1.0 + 1e-9
    {
        return Err("裁切区域无效，请重新选择照片区域".into());
    }
    let x = ((crop.x * f64::from(width)).round() as u32).min(width - 1);
    let y = ((crop.y * f64::from(height)).round() as u32).min(height - 1);
    let right = (((crop.x + crop.width) * f64::from(width)).round() as u32).clamp(x + 1, width);
    let bottom = (((crop.y + crop.height) * f64::from(height)).round() as u32).clamp(y + 1, height);
    Ok((x, y, right - x, bottom - y))
}

fn transform_photo(source: RgbaImage, crop: Option<&PhotoCrop>) -> Result<RgbaImage, String> {
    let (width, height) = source.dimensions();
    let (x, y, crop_width, crop_height) = crop_rectangle(width, height, crop)?;
    let angle = normalized_rotation(crop.map_or(0.0, |c| c.rotation))?;
    // Quarter turns are pixel permutations: preserve exact detail and alpha.
    if (angle % 90.0).abs() < 1e-10 {
        let turned = match ((angle / 90.0).round() as i32).rem_euclid(4) {
            1 => imageops::rotate90(&source),
            2 => imageops::rotate180(&source),
            3 => imageops::rotate270(&source),
            _ => source,
        };
        return Ok(
            if (x, y, crop_width, crop_height) == (0, 0, turned.width(), turned.height()) {
                turned
            } else {
                imageops::crop_imm(&turned, x, y, crop_width, crop_height).to_image()
            },
        );
    }
    let (rotated_width, rotated_height) = rotation_dimensions(width, height, angle)?;
    let (sin, cos) = angle.to_radians().sin_cos();
    // Sample only the final selected rectangle, avoiding a full rotated allocation.
    // Interpolate premultiplied alpha to prevent dark fringes on transparent PNGs.
    Ok(RgbaImage::from_fn(crop_width, crop_height, |px, py| {
        let dx = f64::from(x + px) + 0.5 - f64::from(rotated_width) / 2.0;
        let dy = f64::from(y + py) + 0.5 - f64::from(rotated_height) / 2.0;
        let sx =
            (cos * dx + sin * dy + f64::from(width) / 2.0 - 0.5).clamp(0.0, f64::from(width - 1));
        let sy = (-sin * dx + cos * dy + f64::from(height) / 2.0 - 0.5)
            .clamp(0.0, f64::from(height - 1));
        let (x0, y0) = (sx.floor() as u32, sy.floor() as u32);
        let (fx, fy) = (sx - f64::from(x0), sy - f64::from(y0));
        let mut channels = [0.0_f64; 4];
        for (xx, yy, weight) in [
            (x0, y0, (1.0 - fx) * (1.0 - fy)),
            ((x0 + 1).min(width - 1), y0, fx * (1.0 - fy)),
            (x0, (y0 + 1).min(height - 1), (1.0 - fx) * fy),
            ((x0 + 1).min(width - 1), (y0 + 1).min(height - 1), fx * fy),
        ] {
            let pixel = source.get_pixel(xx, yy).0;
            let alpha = f64::from(pixel[3]) * weight;
            for channel in 0..3 {
                channels[channel] += f64::from(pixel[channel]) * alpha;
            }
            channels[3] += alpha;
        }
        if channels[3] <= 0.0 {
            return Rgba([0, 0, 0, 0]);
        }
        Rgba([
            (channels[0] / channels[3]).round() as u8,
            (channels[1] / channels[3]).round() as u8,
            (channels[2] / channels[3]).round() as u8,
            channels[3].round() as u8,
        ])
    }))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportSettings {
    directory: String,
    format: String,
    quality: u8,
    #[serde(default)]
    target_kb: Option<u32>,
    #[serde(default)]
    min_quality: Option<u8>,
    size: String,
    long_edge: u32,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
    #[serde(default)]
    no_upscale: bool,
    metadata: String,
    include_gps: bool,
    suffix: String,
    collision: String,
    #[serde(default = "default_png_compression")]
    png_compression: String,
}

fn default_png_compression() -> String {
    "standard".to_owned()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditorDocument {
    version: u8,
    frame: FrameSettings,
    regions: Regions,
    layers: Vec<WatermarkLayer>,
    // Ephemeral output checks, never written to a template or session.
    #[serde(default)]
    ink_pairs: Vec<[String; 2]>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FrameSettings {
    #[serde(rename = "type")]
    frame_type: String,
    color: String,
    blur: f32,
    brightness: f32,
    padding_x: f32,
    padding_y: f32,
    radius: f32,
    shadow: f32,
    #[serde(default)]
    mount_width: f32,
    #[serde(default)]
    canvas_ratio: Option<f32>,
    #[serde(default)]
    photo_border_width: Option<f32>,
    #[serde(default)]
    photo_border_color: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct Regions {
    top: RegionSettings,
    bottom: RegionSettings,
    left: RegionSettings,
    right: RegionSettings,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegionSettings {
    enabled: bool,
    extra: f32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WatermarkLayer {
    #[serde(default)]
    id: String,
    #[serde(default)]
    brand_options: Option<marks::BrandOptions>,
    name: String,
    source: String,
    custom_value: String,
    region: String,
    x: f32,
    y: f32,
    font_family: String,
    font_size: f32,
    font_weight: u16,
    color: String,
    opacity: f32,
    rotation: i32,
    visible: bool,
    #[serde(default)]
    letter_spacing: Option<f32>,
    #[serde(default)]
    line_height: Option<f32>,
    #[serde(default)]
    text_align: Option<String>,
    #[serde(default)]
    shape_options: Option<graphics::ShapeOptions>,
    #[serde(default)]
    palette_options: Option<graphics::PaletteOptions>,
    #[serde(default)]
    mark_options: Option<graphics::MarkOptions>,
}

#[derive(Debug, Clone, Copy)]
struct Rect {
    x: f32,
    y: f32,
    width: f32,
    height: f32,
}

#[derive(Debug, Clone)]
struct Geometry {
    width: f32,
    height: f32,
    photo: Rect,
    regions: HashMap<&'static str, Rect>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProgress {
    current: usize,
    completed: usize,
    total: usize,
    file_name: String,
    succeeded: usize,
    failed: usize,
    skipped: usize,
    stage: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    outcome: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    run_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFailure {
    file_name: String,
    path: String,
    reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    elapsed_ms: u64,
    total: usize,
    succeeded: usize,
    failed: usize,
    skipped: usize,
    cancelled: bool,
    output_directory: String,
    failures: Vec<ExportFailure>,
    warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPreflight {
    ready: bool,
    changed_sources: Vec<String>,
    total: usize,
    estimated_pixels: u64,
    largest_width: u32,
    largest_height: u32,
    largest_file_name: String,
    errors: Vec<String>,
    warnings: Vec<String>,
}

#[derive(Default)]
struct ExportRenderer {
    fonts: HashMap<String, FontArc>,
}

fn calculate_geometry(width: u32, height: u32, document: &EditorDocument) -> Geometry {
    let ratio = width as f32 / height as f32;
    let (photo_width, photo_height) = if ratio >= 1.0 {
        (ratio * 1000.0, 1000.0)
    } else {
        (1000.0, 1000.0 / ratio)
    };
    let horizontal = document.frame.padding_x * 10.0;
    let vertical = document.frame.padding_y * 10.0;
    let left_extra = if document.regions.left.enabled {
        document.regions.left.extra * 10.0
    } else {
        0.0
    };
    let right_extra = if document.regions.right.enabled {
        document.regions.right.extra * 10.0
    } else {
        0.0
    };
    let top_extra = if document.regions.top.enabled {
        document.regions.top.extra * 10.0
    } else {
        0.0
    };
    let bottom_extra = if document.regions.bottom.enabled {
        document.regions.bottom.extra * 10.0
    } else {
        0.0
    };
    let base_width = photo_width + horizontal * 2.0 + left_extra + right_extra;
    let base_height = photo_height + vertical * 2.0 + top_extra + bottom_extra;
    let canvas_width = document
        .frame
        .canvas_ratio
        .map_or(base_width, |ratio| base_width.max(base_height * ratio));
    let canvas_height = document
        .frame
        .canvas_ratio
        .map_or(base_height, |ratio| base_height.max(base_width / ratio));
    let photo = Rect {
        x: horizontal + left_extra + (canvas_width - base_width) / 2.0,
        y: vertical + top_extra + (canvas_height - base_height) / 2.0,
        width: photo_width,
        height: photo_height,
    };
    let mut regions = HashMap::new();
    regions.insert(
        "canvas",
        Rect {
            x: 0.0,
            y: 0.0,
            width: canvas_width,
            height: canvas_height,
        },
    );
    regions.insert(
        "top",
        Rect {
            x: 0.0,
            y: 0.0,
            width: canvas_width,
            height: photo.y,
        },
    );
    regions.insert(
        "bottom",
        Rect {
            x: 0.0,
            y: photo.y + photo.height,
            width: canvas_width,
            height: canvas_height - photo.y - photo.height,
        },
    );
    regions.insert(
        "left",
        Rect {
            x: 0.0,
            y: photo.y,
            width: photo.x,
            height: photo.height,
        },
    );
    regions.insert(
        "right",
        Rect {
            x: photo.x + photo.width,
            y: photo.y,
            width: canvas_width - photo.x - photo.width,
            height: photo.height,
        },
    );
    Geometry {
        width: canvas_width,
        height: canvas_height,
        photo,
        regions,
    }
}

fn output_geometry(
    width: u32,
    height: u32,
    document: &EditorDocument,
    settings: &ExportSettings,
) -> Geometry {
    if settings.size == "exact"
        && let (Some(target_width), Some(target_height)) = (settings.width, settings.height)
    {
        let mut document = document.clone();
        document.frame.canvas_ratio = Some(target_width as f32 / target_height.max(1) as f32);
        return calculate_geometry(width, height, &document);
    }
    calculate_geometry(width, height, document)
}
fn output_scale(source_width: u32, geometry: &Geometry, settings: &ExportSettings) -> f32 {
    let original = source_width as f32 / geometry.photo.width;
    if settings.size == "exact" {
        return settings.width.unwrap_or(1) as f32 / geometry.width;
    }
    if settings.size != "long-edge" {
        return original;
    }
    let requested = settings.long_edge as f32 / geometry.width.max(geometry.height);
    if settings.no_upscale {
        requested.min(original)
    } else {
        requested
    }
}

fn output_dimensions(
    width: u32,
    height: u32,
    document: &EditorDocument,
    settings: &ExportSettings,
) -> (u32, u32) {
    let geometry = output_geometry(width, height, document, settings);
    if settings.size == "exact" {
        return (settings.width.unwrap_or(0), settings.height.unwrap_or(0));
    }
    let scale = output_scale(width, &geometry, settings);
    (
        (geometry.width * scale).round().max(1.0) as u32,
        (geometry.height * scale).round().max(1.0) as u32,
    )
}

fn validate_export_settings(settings: &ExportSettings) -> Vec<String> {
    let mut errors = Vec::new();
    if !matches!(settings.format.as_str(), "jpeg" | "png") {
        errors.push("不支持的导出格式".to_owned());
    }
    if let Some(target) = settings.target_kb {
        if settings.format != "jpeg" || !(16..=100000).contains(&target) {
            errors.push("JPEG 目标大小须为 16–100000 KiB 的整数".into());
        }
        let minimum = settings.min_quality.unwrap_or(40);
        if minimum == 0 || minimum > 100 || minimum > settings.quality {
            errors.push("JPEG 最低质量须在 1–100 之间，且不高于指定质量".into());
        }
    }
    if !matches!(settings.size.as_str(), "original" | "long-edge" | "exact") {
        errors.push("不支持的成品尺寸模式".to_owned());
    }
    if settings.size == "exact"
        && !settings.width.zip(settings.height).is_some_and(|(w, h)| {
            (16..=30000).contains(&w)
                && (16..=30000).contains(&h)
                && (0.1..=10.0).contains(&(w as f64 / h as f64))
        })
    {
        errors.push("精确宽高须为 16–30000 的整数，宽高比须在 1:10 至 10:1 之间".into());
    }
    if settings.size == "long-edge" && !(800..=30_000).contains(&settings.long_edge) {
        errors.push("成品长边须为 800–30000 之间的整数".to_owned());
    }
    if !(1..=100).contains(&settings.quality) {
        errors.push("JPEG 质量须为 1–100 之间的整数".to_owned());
    }
    if settings.suffix.chars().count() > 80
        || settings
            .suffix
            .chars()
            .any(|character| character.is_control() || r#"<>:"/\|?*"#.contains(character))
    {
        errors.push("文件名后缀不能包含路径或系统保留字符，且最多 80 个字符".to_owned());
    }
    if !matches!(settings.collision.as_str(), "number" | "skip") {
        errors.push("不支持的重名处理方式".to_owned());
    }
    if !matches!(settings.metadata.as_str(), "none" | "basic" | "supported") {
        errors.push("不支持的元数据保留方式".to_owned());
    }
    if !matches!(
        settings.png_compression.as_str(),
        "fast" | "standard" | "small"
    ) {
        errors.push("不支持的 PNG 压缩方式".to_owned());
    }
    errors
}

// Keep the supported 96 MP photos plus framing within the budget while
// rejecting accidental multi-gigabyte canvases before allocating them.
const MAX_OUTPUT_PIXELS: u64 = 256_000_000;
const MAX_TEXT_PIXELS: u64 = 64_000_000;

fn validate_output_dimensions(width: u32, height: u32) -> Result<(), String> {
    if width == 0
        || height == 0
        || width > 30_000
        || height > 30_000
        || width as u64 * height as u64 > MAX_OUTPUT_PIXELS
    {
        return Err(format!(
            "成品 {width} × {height} px（{} 像素）超出限制，单边最多 30000，像素总数最多 2.56 亿，请降低成品长边或边框尺寸",
            u64::from(width) * u64::from(height)
        ));
    }
    Ok(())
}

fn validate_document(document: &EditorDocument) -> Result<(), String> {
    if document.version != 1 {
        return Err("不支持的编辑文档版本".into());
    }
    if document.ink_pairs.len() > 4950 {
        return Err("待复核图层对过多".to_owned());
    }
    let frame = &document.frame;
    let bounded = |value: f32, maximum: f32| value.is_finite() && (0.0..=maximum).contains(&value);
    let color = |value: &str| {
        value.len() == 7
            && value.starts_with('#')
            && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    };
    if !matches!(frame.frame_type.as_str(), "solid" | "blur")
        || !color(&frame.color)
        || !bounded(frame.blur, 200.0)
        || !bounded(frame.brightness, 200.0)
        || !bounded(frame.padding_x, 100.0)
        || !bounded(frame.padding_y, 100.0)
        || !bounded(frame.radius, 100.0)
        || !bounded(frame.shadow, 100.0)
        || !bounded(frame.mount_width, 40.0)
        || frame
            .canvas_ratio
            .is_some_and(|ratio| !ratio.is_finite() || !(0.1..=10.0).contains(&ratio))
        || frame
            .photo_border_width
            .is_some_and(|bw| !bounded(bw, 20.0))
        || frame
            .photo_border_color
            .as_deref()
            .is_some_and(|c| !color(c))
    {
        return Err("边框参数超出支持范围，请检查模板".into());
    }
    if [
        &document.regions.top,
        &document.regions.bottom,
        &document.regions.left,
        &document.regions.right,
    ]
    .iter()
    .any(|region| !bounded(region.extra, 100.0))
    {
        return Err("区域尺寸超出支持范围，请检查模板".into());
    }
    if document.layers.len() > 100 {
        return Err("每张照片最多支持 100 个文字图层".into());
    }
    for layer in &document.layers {
        if !layer.x.is_finite()
            || !layer.y.is_finite()
            || !layer.font_size.is_finite()
            || !(1.0..=1000.0).contains(&layer.font_size)
            || !bounded(layer.opacity, 1.0)
            || !color(&layer.color)
            || layer.custom_value.encode_utf16().count() > 2000
            || layer.font_family.encode_utf16().count() > 200
            || layer.name.encode_utf16().count() > 120
            || !matches!(layer.font_weight, 400 | 500 | 600 | 700)
            || !matches!(layer.rotation, -90 | 0 | 90)
            || !matches!(
                layer.region.as_str(),
                "canvas" | "top" | "bottom" | "left" | "right"
            )
            || layer
                .letter_spacing
                .is_some_and(|v| !v.is_finite() || !(-0.1..=1.5).contains(&v))
            || layer
                .line_height
                .is_some_and(|v| !v.is_finite() || !(0.8..=3.0).contains(&v))
            || layer
                .text_align
                .as_deref()
                .is_some_and(|v| !matches!(v, "left" | "center" | "right"))
            || layer.shape_options.as_ref().is_some_and(|opt| {
                layer.source != "shape" || !graphics::validate_shape_options(opt)
            })
            || layer.palette_options.as_ref().is_some_and(|opt| {
                layer.source != "paletteStrip" || !graphics::validate_palette_options(opt)
            })
            || (layer.source == "brandMark"
                && (!layer.custom_value.is_empty() || layer.id.is_empty() || layer.id.len() > 400))
            || layer
                .brand_options
                .as_ref()
                .is_some_and(|opt| layer.source != "brandMark" || !opt.valid())
            || layer.mark_options.as_ref().is_some_and(|opt| {
                layer.source != "vectorMark" || !graphics::validate_mark_options(opt)
            })
        {
            return Err(format!(
                "文字图层“{}”的参数超出支持范围，请检查模板",
                layer.name
            ));
        }
    }
    Ok(())
}

pub(crate) fn validate_template_document(value: &serde_json::Value) -> Result<(), String> {
    let document: EditorDocument =
        serde_json::from_value(value.clone()).map_err(|_| "官方模板中的编辑文档无效".to_owned())?;
    validate_document(&document)
}

fn validate_export_request(request: &ExportRequest) -> Vec<String> {
    let mut errors = validate_export_settings(&request.settings);
    if request.items.is_empty() {
        errors.push("当前范围没有可导出的本地照片".to_owned());
    }
    for item in &request.items {
        if let Some(sheet) = &item.contact_sheet
            && let Err(error) = contact_sheet::validate(sheet)
        {
            errors.push(error);
        }
        if let Some(suffix) = &item.output_suffix {
            let mut settings = request.settings.clone();
            settings.suffix.clone_from(suffix);
            errors.extend(validate_export_settings(&settings));
        }
        if let Err(error) = validate_document(&item.document) {
            errors.push(format!(
                "{}：{error}",
                Path::new(&item.path)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
            ));
        }
    }
    let directory = Path::new(&request.settings.directory);
    if !directory.is_dir() {
        errors.push("输出文件夹不存在".to_owned());
    } else if let Err(error) = tempfile::NamedTempFile::new_in(directory) {
        errors.push(format!("输出文件夹不可写：{error}"));
    }
    errors
}

fn check_layer_sources(
    item: &ExportItem,
    exif: &ExifSnapshot,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(), String> {
    for layer in item
        .document
        .layers
        .iter()
        .filter(|layer| layer.visible && region_enabled(&layer.region, &item.document.regions))
    {
        if graphics::is_graphic_source(&layer.source) {
            continue;
        }
        if matches!(layer.source.as_str(), "signatureImage" | "brandMark") {
            let source = marks::image_for_layer(layer, &item.overrides)?;
            marks::validate(source).map_err(|error| format!("{}：{error}", layer.name))?;
            continue;
        }
        let text = resolve_text(layer, exif, &item.overrides);
        if matches!(layer.source.as_str(), "profileName" | "profileCopyright") && text.is_none() {
            return Err(format!("请先设置{}", layer.name));
        }
        let font = load_font(&layer.font_family, layer.font_weight, fonts)
            .map_err(|error| format!("{}：{error}", layer.name))?;
        if let Some(text) = text {
            if text
                .replace("\r\n", "\n")
                .replace('\r', "\n")
                .split('\n')
                .count()
                > 40
            {
                return Err("文字最多支持 40 行".into());
            }
            font_runs(&text, font, &layer.font_family, layer.font_weight, fonts)
                .map_err(|error| format!("{}：{error}", layer.name))?;
        }
    }
    Ok(())
}

#[cfg(test)]
fn preflight_export_sync(request: &ExportRequest) -> ExportPreflight {
    preflight::run(request, &AtomicBool::new(false), |_| {})
}

fn parse_color(value: &str, alpha: u8) -> Rgba<u8> {
    let value = value.trim_start_matches('#');
    if value.len() == 6 && value.is_ascii() {
        let red = u8::from_str_radix(&value[0..2], 16).unwrap_or(255);
        let green = u8::from_str_radix(&value[2..4], 16).unwrap_or(255);
        let blue = u8::from_str_radix(&value[4..6], 16).unwrap_or(255);
        Rgba([red, green, blue, alpha])
    } else {
        Rgba([255, 255, 255, alpha])
    }
}

pub(crate) fn decode_color_managed(path: &Path, orientation: u32) -> Result<RgbaImage, String> {
    let reader = ImageReader::open(path).map_err(|error| format!("无法打开图片：{error}"))?;
    decode_reader(reader, orientation)
}

pub(crate) fn decode_reader<R: std::io::BufRead + std::io::Seek>(
    reader: ImageReader<R>,
    orientation: u32,
) -> Result<RgbaImage, String> {
    let reader = reader
        .with_guessed_format()
        .map_err(|error| format!("无法识别图片格式：{error}"))?;
    let mut decoder = reader
        .into_decoder()
        .map_err(|error| format!("无法创建图片解码器：{error}"))?;
    let profile = decoder
        .icc_profile()
        .map_err(|error| format!("无法读取 ICC 色彩配置：{error}"))?;
    let image =
        DynamicImage::from_decoder(decoder).map_err(|error| format!("无法解码图片：{error}"))?;
    let mut image = apply_orientation(image, orientation).into_rgba8();
    if let Some(profile) = profile.filter(|profile| !profile.is_empty()) {
        let input = Profile::new_icc(&profile)
            .map_err(|error| format!("无法解析输入 ICC 色彩配置：{error}"))?;
        let output = Profile::new_srgb();
        let transform = Transform::<u8, u8>::new(
            &input,
            PixelFormat::RGBA_8,
            &output,
            PixelFormat::RGBA_8,
            Intent::Perceptual,
        )
        .map_err(|error| format!("无法创建 sRGB 色彩转换：{error}"))?;
        transform.transform_in_place(image.as_mut());
    }
    Ok(image)
}

fn resize_to_fill(image: &RgbaImage, width: u32, height: u32) -> RgbaImage {
    let scale = (width as f64 / image.width() as f64).max(height as f64 / image.height() as f64);
    let resized_width = (image.width() as f64 * scale).ceil() as u32;
    let resized_height = (image.height() as f64 * scale).ceil() as u32;
    let resized = imageops::resize(image, resized_width, resized_height, FilterType::Triangle);
    let x = (resized_width.saturating_sub(width)) / 2;
    let y = (resized_height.saturating_sub(height)) / 2;
    imageops::crop_imm(&resized, x, y, width, height).to_image()
}

fn background_overscan(width: u32, height: u32, blur: f32) -> u32 {
    let short_edge = width.min(height) as f32;
    (short_edge * 0.08)
        .max(blur * 3.0)
        .min(short_edge * 0.25)
        .ceil() as u32
}

fn srgb_to_linear(value: u8) -> f32 {
    let value = value as f32 / 255.0;
    if value <= 0.04045 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb(value: f32) -> f32 {
    let value = value.clamp(0.0, 1.0);
    (if value <= 0.0031308 {
        value * 12.92
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    }) * 255.0
}

// Enlargement needs only the two neighbours on each axis. Precompute their
// positions once rather than rebuilding a general resampling kernel per pixel.
// This path is for the already blurred background; photo resizing keeps its
// antialiasing filter for downsampling and Lanczos for near-size output.
fn upscale_background(source: RgbaImage, width: u32, height: u32) -> RgbaImage {
    if source.dimensions() == (width, height) {
        return source;
    }
    let columns = interpolation_axis(source.width(), width);
    let rows = interpolation_axis(source.height(), height);
    let mut output = RgbaImage::new(width, height);
    let stride = source.width() as usize * 4;
    let pixels = source.as_raw();
    for (target, &(top, bottom, fy)) in output
        .as_mut()
        .chunks_exact_mut(width as usize * 4)
        .zip(&rows)
    {
        let upper = &pixels[top * stride..(top + 1) * stride];
        let lower = &pixels[bottom * stride..(bottom + 1) * stride];
        for (pixel, &(left, right, fx)) in target.chunks_exact_mut(4).zip(&columns) {
            for channel in 0..4 {
                let a = upper[left * 4 + channel] as f32;
                let b = upper[right * 4 + channel] as f32;
                let c = lower[left * 4 + channel] as f32;
                let d = lower[right * 4 + channel] as f32;
                let top = a + (b - a) * fx;
                let bottom = c + (d - c) * fx;
                pixel[channel] = (top + (bottom - top) * fy).round() as u8;
            }
        }
    }
    output
}

fn interpolation_axis(source: u32, target: u32) -> Vec<(usize, usize, f32)> {
    let ratio = source as f32 / target as f32;
    interpolation_axis_at_scale(source, target, ratio)
}

fn interpolation_axis_at_scale(source: u32, target: u32, ratio: f32) -> Vec<(usize, usize, f32)> {
    (0..target)
        .map(|position| {
            let coordinate =
                ((position as f32 + 0.5) * ratio - 0.5).clamp(0.0, (source - 1) as f32);
            let left = coordinate.floor() as usize;
            (
                left,
                (left + 1).min(source as usize - 1),
                coordinate - left as f32,
            )
        })
        .collect()
}

fn make_blurred_background(
    source: &RgbaImage,
    width: u32,
    height: u32,
    blur: f32,
    brightness: f32,
    base: Rgba<u8>,
) -> RgbaImage {
    let preview_scale = (1800.0 / width.max(height) as f32).min(1.0);
    let small_width = (width as f32 * preview_scale).max(1.0).round() as u32;
    let small_height = (height as f32 * preview_scale).max(1.0).round() as u32;
    let small_blur = blur * preview_scale;
    let overscan = background_overscan(small_width, small_height, small_blur);
    let filled = resize_to_fill(
        source,
        small_width.saturating_add(overscan * 2),
        small_height.saturating_add(overscan * 2),
    );
    // SVG filters run in linearRGB. Blur premultiplied linear light and apply
    // brightness there, then return to sRGB before the dark overlay.
    // The resized input has exactly 256 possible channel values. Evaluate the
    // same transfer function once per value, with no quantization of the blur.
    let channels: [f32; 256] = std::array::from_fn(|value| srgb_to_linear(value as u8));
    let linear = image::Rgba32FImage::from_fn(filled.width(), filled.height(), |x, y| {
        let pixel = filled.get_pixel(x, y);
        let alpha = pixel[3] as f32 / 255.0;
        Rgba([
            channels[pixel[0] as usize] * alpha,
            channels[pixel[1] as usize] * alpha,
            channels[pixel[2] as usize] * alpha,
            alpha,
        ])
    });
    drop(filled);
    let filtered = if small_blur >= 4.0 {
        imageops::fast_blur(&linear, small_blur)
    } else if small_blur > 0.0 {
        imageops::blur(&linear, small_blur)
    } else {
        linear
    };
    let brightness = brightness / 100.0;
    let blurred = RgbaImage::from_fn(small_width, small_height, |x, y| {
        let pixel = filtered.get_pixel(x + overscan, y + overscan);
        let alpha = pixel[3];
        let mut result = [0, 0, 0, 255];
        for (channel, overlay) in [16.0, 19.0, 18.0].into_iter().enumerate() {
            let light = if alpha > 0.0 {
                pixel[channel] / alpha * brightness
            } else {
                0.0
            };
            let composited = linear_to_srgb(light) * alpha + base[channel] as f32 * (1.0 - alpha);
            result[channel] = (composited * 0.92 + overlay * 0.08).round() as u8;
        }
        Rgba(result)
    });
    upscale_background(blurred, width, height)
}

fn rounded_contains(x: u32, y: u32, width: u32, height: u32, radius: u32) -> bool {
    if radius == 0 || (x >= radius && x + radius < width) || (y >= radius && y + radius < height) {
        return true;
    }
    let corner_x = if x < radius {
        radius
    } else {
        width.saturating_sub(radius + 1)
    };
    let corner_y = if y < radius {
        radius
    } else {
        height.saturating_sub(radius + 1)
    };
    let dx = x as i64 - corner_x as i64;
    let dy = y as i64 - corner_y as i64;
    dx * dx + dy * dy <= radius as i64 * radius as i64
}

fn apply_rounded_corners(image: &mut RgbaImage, radius: u32) {
    if radius == 0 {
        return;
    }
    let radius = radius.min(image.width() / 2).min(image.height() / 2);
    for y in 0..radius {
        for x in 0..radius {
            if !rounded_contains(x, y, image.width(), image.height(), radius) {
                image.get_pixel_mut(x, y).0[3] = 0;
                image.get_pixel_mut(image.width() - 1 - x, y).0[3] = 0;
                image.get_pixel_mut(x, image.height() - 1 - y).0[3] = 0;
                image
                    .get_pixel_mut(image.width() - 1 - x, image.height() - 1 - y)
                    .0[3] = 0;
            }
        }
    }
}

fn draw_soft_shadow(canvas: &mut RgbaImage, rect: Rect, scale: f32, amount: f32, radius: f32) {
    if amount <= 0.0 {
        return;
    }
    // Match the SVG alpha-mask Gaussian shadow. Bound the working mask instead
    // of allocating an extra full-resolution RGBA image during large exports.
    let work_scale = (1800.0 / canvas.width().max(canvas.height()) as f32).min(1.0);
    let width = (canvas.width() as f32 * work_scale).round().max(1.0) as u32;
    let height = (canvas.height() as f32 * work_scale).round().max(1.0) as u32;
    let s = scale * work_scale;
    let left = rect.x * s;
    let top = (rect.y + amount * 0.28) * s;
    let right = left + rect.width * s;
    let bottom = top + rect.height * s;
    let radius = (radius * s)
        .min((right - left) / 2.0)
        .min((bottom - top) / 2.0);
    let mask = image::GrayImage::from_fn(width, height, |x, y| {
        // Four subpixel samples keep rounded edges stable at preview sizes.
        let mut coverage = 0;
        for dy in [0.25, 0.75] {
            for dx in [0.25, 0.75] {
                let px = x as f32 + dx;
                let py = y as f32 + dy;
                if px < left || px > right || py < top || py > bottom {
                    continue;
                }
                let cx = px.clamp(left + radius, right - radius);
                let cy = py.clamp(top + radius, bottom - radius);
                if (px - cx).powi(2) + (py - cy).powi(2) <= radius * radius {
                    coverage += 1;
                }
            }
        }
        image::Luma([(coverage as f32 * 255.0 / 4.0).round() as u8])
    });
    let mask = imageops::blur(&mask, (amount * 0.42 * s).max(0.1));
    // Keep subtle presets unchanged, but let the upper range deepen the shadow.
    let opacity = (amount / 100.0).min(0.9);
    composite_shadow(canvas, &mask, work_scale, opacity);
}

fn composite_shadow(canvas: &mut RgbaImage, mask: &image::GrayImage, scale: f32, opacity: f32) {
    let alphas: [u8; 256] =
        std::array::from_fn(|sample| (sample as f32 / 255.0 * opacity * 255.0).round() as u8);
    let columns = interpolation_axis_at_scale(mask.width(), canvas.width(), scale);
    let rows = interpolation_axis_at_scale(mask.height(), canvas.height(), scale);
    let stride = mask.width() as usize;
    let target_stride = canvas.width() as usize * 4;
    let samples = mask.as_raw();
    for (target, &(top, bottom, fy)) in canvas.as_mut().chunks_exact_mut(target_stride).zip(&rows) {
        let upper = &samples[top * stride..(top + 1) * stride];
        let lower = &samples[bottom * stride..(bottom + 1) * stride];
        for (pixel, &(left, right, fx)) in target.chunks_exact_mut(4).zip(&columns) {
            let sample = ((1.0 - fx) * (1.0 - fy) * upper[left] as f32
                + (1.0 - fx) * fy * lower[left] as f32
                + fx * (1.0 - fy) * upper[right] as f32
                + fx * fy * lower[right] as f32)
                .round();
            let alpha = alphas[sample as usize];
            if alpha == 0 {
                continue;
            }
            if pixel[3] == 255 {
                // The frame is opaque. Integer source-over avoids converting
                // four channels to premultiplied floats for every output pixel.
                for (channel, shadow) in [7_u16, 9, 9].into_iter().enumerate() {
                    pixel[channel] = ((pixel[channel] as u16 * (255 - alpha as u16)
                        + shadow * alpha as u16)
                        / 255) as u8;
                }
            } else {
                image::Pixel::blend(Rgba::from_slice_mut(pixel), &Rgba([7, 9, 9, alpha]));
            }
        }
    }
}

fn region_enabled(region: &str, regions: &Regions) -> bool {
    match region {
        "top" => regions.top.enabled,
        "bottom" => regions.bottom.enabled,
        "left" => regions.left.enabled,
        "right" => regions.right.enabled,
        _ => true,
    }
}

fn resolve_text(
    layer: &WatermarkLayer,
    exif: &ExifSnapshot,
    overrides: &HashMap<String, String>,
) -> Option<String> {
    if layer.source == "custom" {
        return (!layer.custom_value.trim().is_empty()).then(|| layer.custom_value.clone());
    }
    if let Some(value) = overrides.get(&layer.source) {
        return (!value.trim().is_empty()).then(|| format_layer_value(&layer.source, value));
    }
    let value = match layer.source.as_str() {
        "camera" => exif.camera.clone(),
        "make" => exif.make.clone(),
        "model" => exif.model.clone(),
        "lens" => exif.lens.clone(),
        "focalLength" => exif.focal_length.clone(),
        "aperture" => exif.aperture.clone(),
        "shutter" => exif.shutter.clone(),
        "iso" => exif.iso.clone(),
        "capturedAt" => exif.captured_at.clone(),
        "capturedDate" => exif.captured_date.clone(),
        "capturedTime" => exif.captured_time.clone(),
        "exposureBias" => exif.exposure_bias.clone(),
        "whiteBalance" => exif.white_balance.clone(),
        "meteringMode" => exif.metering_mode.clone(),
        "exposureProgram" => exif.exposure_program.clone(),
        "focalLength35mm" => exif.focal_length_35mm.clone(),
        "artist" => exif.artist.clone(),
        "copyright" => exif.copyright.clone(),
        "fileName" => exif.file_name.clone(),
        "dimensions" => exif.dimensions.clone(),
        source => exif.extra.get(source).cloned(),
    };
    value
        .filter(|value| !value.trim().is_empty())
        .map(|value| format_layer_value(&layer.source, &value))
}

fn format_layer_value(source: &str, value: &str) -> String {
    if source != "capturedAt" {
        return value.to_owned();
    }
    let value = value.trim();
    let Some((date, rest)) = value.split_once(' ') else {
        return value.replacen(':', "-", 2);
    };
    format!("{} {rest}", date.replacen(':', "-", 2))
}

fn load_font(
    family: &str,
    weight: u16,
    cache: &mut HashMap<String, FontArc>,
) -> Result<FontArc, String> {
    let requested = crate::fonts::primary_family(family);
    let cache_key = format!("{requested}-{weight}");
    if let Some(font) = cache.get(&cache_key) {
        return Ok(font.clone());
    }
    let font = crate::fonts::managed_font(requested, weight).ok_or_else(|| {
        format!("不支持字体 {requested}，请在水印面板选择内置字体或导入原字体文件")
    })??;
    cache.insert(cache_key, font.clone());
    Ok(font)
}

type FontRuns = (Vec<FontArc>, Vec<(String, usize)>);

// Match text-segments.ts: preserve connected words and numeric punctuation,
// while centering Chinese, English and numeric segments independently.
fn text_kind(character: char) -> Option<u8> {
    if matches!(character as u32, 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xf900..=0xfaff | 0x20000..=0x323af)
    {
        Some(0)
    } else if character.is_numeric() {
        Some(2)
    } else if character.is_alphabetic() {
        Some(1)
    } else {
        None
    }
}

fn font_runs(
    text: &str,
    primary: FontArc,
    family: &str,
    weight: u16,
    cache: &mut HashMap<String, FontArc>,
) -> Result<FontRuns, String> {
    let mut faces = vec![primary];
    // Match the preview's offline fallback order. Load fallback faces only
    // when required, retaining the cached native font parsing across a batch.
    let first = crate::fonts::primary_family(family);
    for family in [crate::fonts::chinese_fallback(first), "Space Mono", "Inter"] {
        if first == family {
            continue;
        }
        if text
            .chars()
            .all(|c| c.is_ascii_whitespace() || faces.iter().any(|f| f.glyph_id(c).0 != 0))
        {
            break;
        }
        faces.push(load_font(family, weight, cache)?);
    }
    let mut runs: Vec<(String, usize)> = Vec::new();
    let mut kind = text.chars().find_map(text_kind).unwrap_or(1);
    let mut previous_kind = kind;
    for c in text.chars() {
        kind = text_kind(c).unwrap_or(kind);
        let index = if c.is_ascii_whitespace() {
            Some(0)
        } else {
            faces.iter().position(|font| font.glyph_id(c).0 != 0)
        }
        .ok_or_else(|| format!("当前字体不支持字符“{c}”，请离线导入包含该字形的 TTF/OTF 字体"))?;
        if let Some((run, _)) = runs
            .last_mut()
            .filter(|(_, previous)| *previous == index && kind == previous_kind)
        {
            run.push(c);
        } else {
            runs.push((c.to_string(), index));
        }
        previous_kind = kind;
    }
    Ok((faces, runs))
}

fn draw_layers(
    canvas: &mut RgbaImage,
    item: &ExportItem,
    exif: &ExifSnapshot,
    geometry: &Geometry,
    scale: f32,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(), String> {
    draw_layers_with_palette(canvas, item, exif, geometry, scale, fonts, &[])
}

fn draw_layers_with_palette(
    canvas: &mut RgbaImage,
    item: &ExportItem,
    exif: &ExifSnapshot,
    geometry: &Geometry,
    scale: f32,
    fonts: &mut HashMap<String, FontArc>,
    photo_palette: &[Rgba<u8>],
) -> Result<(), String> {
    compose_layers(
        Some(canvas),
        item,
        exif,
        geometry,
        scale,
        fonts,
        photo_palette,
    )
}

// Use the exact same rotation, integer origin and antialiasing for preflight
// and delivery. With no background only candidate layers need rasterizing.
fn compose_layers(
    mut canvas: Option<&mut RgbaImage>,
    item: &ExportItem,
    exif: &ExifSnapshot,
    geometry: &Geometry,
    scale: f32,
    fonts: &mut HashMap<String, FontArc>,
    photo_palette: &[Rgba<u8>],
) -> Result<(), String> {
    let extent = (
        (geometry.width * scale).round() as i64,
        (geometry.height * scale).round() as i64,
    );
    let mut checks = ink::InkCheck::new(&item.document, extent);
    for layer in &item.document.layers {
        if !layer.visible
            || !region_enabled(&layer.region, &item.document.regions)
            || (canvas.is_none() && !checks.contains(layer))
        {
            continue;
        }
        let bounds = geometry
            .regions
            .get(layer.region.as_str())
            .unwrap_or(&geometry.regions["canvas"]);
        let center = (
            (bounds.x + bounds.width * layer.x) * scale,
            (bounds.y + bounds.height * layer.y) * scale,
        );
        let image = if graphics::is_graphic_source(&layer.source) {
            graphics::render_graphic_layer(layer, scale, photo_palette, center)?
        } else if matches!(layer.source.as_str(), "signatureImage" | "brandMark") {
            let source = marks::image_for_layer(layer, &item.overrides)?;
            let tint = (layer.source == "brandMark")
                .then(|| item.overrides.get(&format!("brandTint:{}", layer.id)))
                .flatten();
            marks::render(source, layer, scale, tint.map(String::as_str))?
        } else {
            let Some(text) = resolve_text(layer, exif, &item.overrides) else {
                continue;
            };
            if text.chars().count() > 2000 {
                return Err(format!(
                    "文字图层“{}”超过 2000 个字符，请缩短显示值",
                    layer.name
                ));
            }
            let font = load_font(&layer.font_family, layer.font_weight, fonts)
                .map_err(|error| format!("{}：{error}", layer.name))?;
            typography::render(
                layer,
                &text,
                font,
                (layer.font_size * scale).max(1.),
                parse_color(&layer.color, 255),
                fonts,
            )
            .map_err(|error| format!("文字图层“{}”：{error}", layer.name))?
        };
        let image = match layer.rotation {
            90 => imageops::rotate90(&image),
            -90 => imageops::rotate270(&image),
            _ => image,
        };
        let x = (center.0 - image.width() as f32 / 2.).round() as i64;
        let y = (center.1 - image.height() as f32 / 2.).round() as i64;
        checks.check(layer, &image, x, y)?;
        if let Some(output) = canvas.as_deref_mut() {
            imageops::overlay(output, &image, x, y);
        }
    }
    Ok(())
}

fn decode_signature(source: &str) -> Result<RgbaImage, String> {
    if source.len() > 350_000 {
        return Err("PNG 签名超过大小限制".into());
    }
    let encoded = source
        .strip_prefix("data:image/png;base64,")
        .ok_or("签名必须为 PNG 图片")?;
    let bytes = BASE64_STANDARD
        .decode(encoded)
        .map_err(|_| "PNG 签名编码无效")?;
    let decoder = image::codecs::png::PngDecoder::new(std::io::Cursor::new(bytes))
        .map_err(|_| "PNG 签名无法解码")?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 || width > 2048 || height > 2048 {
        return Err("PNG 签名长边最多 2048px".into());
    }
    DynamicImage::from_decoder(decoder)
        .map(|image| image.to_rgba8())
        .map_err(|_| "PNG 签名无法解码".into())
}

fn sample_signature(source: &RgbaImage, width: u32, height: u32, opacity: f32) -> RgbaImage {
    // Interpolate premultiplied alpha so transparent signatures have no dark fringe.
    RgbaImage::from_fn(width, height, |x, y| {
        let sx = ((f64::from(x) + 0.5) * f64::from(source.width()) / f64::from(width) - 0.5)
            .clamp(0.0, f64::from(source.width() - 1));
        let sy = ((f64::from(y) + 0.5) * f64::from(source.height()) / f64::from(height) - 0.5)
            .clamp(0.0, f64::from(source.height() - 1));
        let (x0, y0) = (sx.floor() as u32, sy.floor() as u32);
        let (fx, fy) = (sx - f64::from(x0), sy - f64::from(y0));
        let mut channels = [0.0_f64; 4];
        for (xx, yy, weight) in [
            (x0, y0, (1.0 - fx) * (1.0 - fy)),
            ((x0 + 1).min(source.width() - 1), y0, fx * (1.0 - fy)),
            (x0, (y0 + 1).min(source.height() - 1), (1.0 - fx) * fy),
            (
                (x0 + 1).min(source.width() - 1),
                (y0 + 1).min(source.height() - 1),
                fx * fy,
            ),
        ] {
            let pixel = source.get_pixel(xx, yy);
            let alpha = f64::from(pixel[3]) * weight;
            for channel in 0..3 {
                channels[channel] += f64::from(pixel[channel]) * alpha;
            }
            channels[3] += alpha;
        }
        if channels[3] <= 0.0 {
            return Rgba([0, 0, 0, 0]);
        }
        Rgba([
            (channels[0] / channels[3]).round() as u8,
            (channels[1] / channels[3]).round() as u8,
            (channels[2] / channels[3]).round() as u8,
            (channels[3] * f64::from(opacity)).round() as u8,
        ])
    })
}

fn text_ink_middle(image: &RgbaImage) -> Option<f32> {
    // Strong ink avoids antialias fringes when centering. Small punctuation
    // may contain only faint pixels; those still belong in the final image.
    for threshold in [32, 0] {
        let mut first = None;
        let mut last = 0;
        for (y, mut row) in image.rows().enumerate() {
            if row.any(|pixel| pixel[3] > threshold) {
                first.get_or_insert(y);
                last = y;
            }
        }
        if let Some(top) = first {
            return Some((top + last + 1) as f32 / 2.0);
        }
    }
    None
}

fn css_font_scale(font: &impl Font, css_pixels: f32) -> PxScale {
    let font_units = font
        .units_per_em()
        .filter(|units| units.is_finite() && *units > 0.0)
        .unwrap_or_else(|| font.height_unscaled());
    PxScale::from(css_pixels * font.height_unscaled() / font_units)
}

fn resize_photo(source: RgbaImage, width: u32, height: u32) -> RgbaImage {
    if source.width() == width && source.height() == height {
        return source;
    }
    let needs_prefilter =
        source.width() > width.saturating_mul(2) || source.height() > height.saturating_mul(2);
    if needs_prefilter {
        imageops::resize(&source, width, height, FilterType::Triangle)
    } else {
        imageops::resize(&source, width, height, FilterType::Lanczos3)
    }
}

fn render_item_with_renderer(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
) -> Result<(RgbaImage, u32, u32), String> {
    validate_document(&item.document)?;
    if item.contact_sheet.is_some() {
        return contact_sheet::render(item, settings, renderer);
    }
    let source = Original::open(Path::new(&item.path), item.source_revision.as_deref())?;
    render_original(item, settings, renderer, source)
}

fn draw_mount(canvas: &mut RgbaImage, photo: Rect, scale: f32, frame: &FrameSettings) {
    let pad_x = frame.padding_x * 5.5;
    let pad_y = frame.padding_y * 6.0;
    let w = frame.mount_width;
    if pad_x.min(pad_y) <= w {
        return;
    }
    let x0 = ((photo.x - pad_x) * scale).round() as u32;
    let y0 = ((photo.y - pad_y) * scale).round() as u32;
    let x1 = (((photo.x + photo.width + pad_x) * scale).round() as u32).min(canvas.width());
    let y1 = (((photo.y + photo.height + pad_y) * scale).round() as u32).min(canvas.height());
    let fade = (120.0 * scale).round() as u32;
    for y in y1..(y1 + fade).min(canvas.height()) {
        let alpha = 0.08 * (1.0 - (y - y1) as f32 / fade as f32);
        for x in x0..x1 {
            canvas
                .get_pixel_mut(x, y)
                .blend(&Rgba([24, 24, 24, (alpha * 255.0).round() as u8]));
        }
    }
    for y in y0..y1 {
        let dy = (y - y0).min(y1 - y - 1);
        for x in x0..x1 {
            let d = ((x - x0).min(x1 - x - 1).min(dy) as f32 + 0.5) / scale;
            if d >= w + 32.0 {
                continue;
            }
            let alpha = if d < w {
                1.0
            } else {
                0.34 * (1.0 - (d - w) / 32.0).powi(2)
            };
            canvas
                .get_pixel_mut(x, y)
                .blend(&Rgba([24, 24, 24, (alpha * 255.0).round() as u8]));
        }
    }
}

fn render_original(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
    source: Original,
) -> Result<(RgbaImage, u32, u32), String> {
    let mut exif = source.exif(Path::new(&item.path));
    let (mut width, mut height) = source.dimensions()?;
    if matches!(exif.orientation, 5..=8) {
        std::mem::swap(&mut width, &mut height);
    }
    let (_, _, width, height) = crop_rectangle(width, height, item.crop.as_ref())?;
    let (output_width, output_height) = output_dimensions(width, height, &item.document, settings);
    validate_output_dimensions(output_width, output_height)?;
    let source = source.decode(exif.orientation)?;
    let (source_width, source_height) = source.dimensions();
    exif.dimensions = Some(format!("{source_width} × {source_height}"));
    let source = transform_photo(source, item.crop.as_ref())?;
    let (source_width, source_height) = source.dimensions();
    let geometry = output_geometry(source_width, source_height, &item.document, settings);
    let scale = output_scale(source_width, &geometry, settings);
    let canvas_width = (geometry.width * scale).round().max(1.0) as u32;
    let canvas_height = (geometry.height * scale).round().max(1.0) as u32;
    validate_output_dimensions(canvas_width, canvas_height)?;
    let photo_width = (geometry.photo.width * scale).round().max(1.0) as u32;
    let photo_height = (geometry.photo.height * scale).round().max(1.0) as u32;
    let mut photo = resize_photo(source, photo_width, photo_height);
    let mut canvas = if item.document.frame.frame_type == "blur" {
        make_blurred_background(
            &photo,
            canvas_width,
            canvas_height,
            item.document.frame.blur * scale,
            item.document.frame.brightness,
            parse_color(&item.document.frame.color, 255),
        )
    } else {
        RgbaImage::from_pixel(
            canvas_width,
            canvas_height,
            parse_color(&item.document.frame.color, 255),
        )
    };
    let max_palette_count = item
        .document
        .layers
        .iter()
        .filter(|l| {
            l.visible
                && region_enabled(&l.region, &item.document.regions)
                && l.source == "paletteStrip"
                && l.palette_options
                    .as_ref()
                    .and_then(|p| p.colors.as_ref())
                    .is_none_or(Vec::is_empty)
        })
        .map(|l| l.palette_options.as_ref().map_or(5, |p| p.count))
        .max()
        .unwrap_or(0);
    let extracted_palette = if max_palette_count > 0 {
        graphics::extract_photo_palette(&photo, max_palette_count)
    } else {
        Vec::new()
    };
    draw_soft_shadow(
        &mut canvas,
        geometry.photo,
        scale,
        item.document.frame.shadow,
        item.document.frame.radius * 2.0,
    );
    let frame = &item.document.frame;
    if frame.mount_width > 0.0 {
        draw_mount(&mut canvas, geometry.photo, scale, frame);
    }
    let photo_radius_px = item.document.frame.radius * scale * 2.0;
    apply_rounded_corners(&mut photo, photo_radius_px.round() as u32);
    if let Some(border_width) = item.document.frame.photo_border_width
        && border_width > 0.0
    {
        let border_color = parse_color(
            item.document
                .frame
                .photo_border_color
                .as_deref()
                .unwrap_or("#FFFFFF"),
            255,
        );
        graphics::draw_photo_inner_border(
            &mut photo,
            border_width * scale,
            photo_radius_px,
            border_color,
        );
    }
    imageops::overlay(
        &mut canvas,
        &photo,
        (geometry.photo.x * scale).round() as i64,
        (geometry.photo.y * scale).round() as i64,
    );
    drop(photo);
    draw_layers_with_palette(
        &mut canvas,
        item,
        &exif,
        &geometry,
        scale,
        &mut renderer.fonts,
        &extracted_palette,
    )?;
    Ok((canvas, canvas_width, canvas_height))
}

#[cfg(test)]
fn render_item(
    item: &ExportItem,
    settings: &ExportSettings,
) -> Result<(RgbaImage, u32, u32), String> {
    render_item_with_renderer(item, settings, &mut ExportRenderer::default())
}

fn unique_output_path(input: &Path, settings: &ExportSettings) -> Result<Option<PathBuf>, String> {
    unique_output_path_with_reserved(input, settings, &HashSet::new())
}

fn unique_output_path_with_reserved(
    input: &Path,
    settings: &ExportSettings,
    reserved: &HashSet<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    let directory = Path::new(&settings.directory);
    let stem = input
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("照片");
    let extension = if settings.format == "png" {
        "png"
    } else {
        "jpg"
    };
    let suffix = &settings.suffix;
    let candidate = directory.join(format!("{stem}{suffix}.{extension}"));
    if !reserved.contains(&candidate) && !path_occupied(&candidate)? && candidate != input {
        return Ok(Some(candidate));
    }
    if settings.collision == "skip" {
        return Ok(None);
    }
    for number in 2..=9999 {
        let path = directory.join(format!("{stem}{suffix}-{number}.{extension}"));
        if !reserved.contains(&path) && !path_occupied(&path)? && path != input {
            return Ok(Some(path));
        }
    }
    Err("同名文件编号已超过 9999".to_owned())
}

fn path_occupied(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) if error.kind() == ErrorKind::InvalidFilename => Err(format!(
            "输出文件名或路径过长或无效，请缩短原文件名、后缀或输出目录路径（{error}）"
        )),
        Err(error) => Err(format!("无法检查输出文件：{error}")),
    }
}

fn jpeg_bytes(
    image: &DynamicImage,
    quality: u8,
    exif: &[u8],
    profile: &[u8],
) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut bytes, quality);
    encoder
        .set_exif_metadata(exif.to_vec())
        .map_err(|e| format!("无法写入 EXIF：{e}"))?;
    encoder
        .set_icc_profile(profile.to_vec())
        .map_err(|e| format!("无法写入 sRGB 色彩标识：{e}"))?;
    encoder
        .encode_image(image)
        .map_err(|e| format!("JPEG 编码失败：{e}"))?;
    Ok(bytes)
}
fn jpeg_for_settings(
    image: &DynamicImage,
    settings: &ExportSettings,
    exif: &[u8],
    profile: &[u8],
) -> Result<(Vec<u8>, u8), String> {
    let maximum = settings.quality.clamp(1, 100);
    let upper = jpeg_bytes(image, maximum, exif, profile)?;
    let Some(target) = settings.target_kb else {
        return Ok((upper, maximum));
    };
    let target = target as usize * 1024;
    if upper.len() <= target {
        return Ok((upper, maximum));
    }
    drop(upper);
    let minimum = settings.min_quality.unwrap_or(40).clamp(1, maximum);
    let mut best = jpeg_bytes(image, minimum, exif, profile)?;
    let mut quality = minimum;
    if best.len() > target {
        return Err(format!(
            "最低质量 {minimum} 仍为 {:.1} KiB，超过目标 {:.1} KiB；请降低成品尺寸或提高目标大小",
            best.len() as f64 / 1024.0,
            target as f64 / 1024.0
        ));
    }
    let mut low = minimum + 1;
    let mut high = maximum.saturating_sub(1);
    while low <= high {
        let middle = low + (high - low) / 2;
        let candidate = jpeg_bytes(image, middle, exif, profile)?;
        if candidate.len() <= target {
            best = candidate;
            quality = middle;
            low = middle + 1;
        } else {
            high = middle.saturating_sub(1);
        }
    }
    Ok((best, quality))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressionPreview {
    data_url: String,
    before_data_url: String,
    bytes: usize,
    quality: u8,
    width: u32,
    height: u32,
}
fn png_preview(image: &RgbaImage) -> Result<String, String> {
    let scale = (1600.0 / image.width() as f64)
        .min(1600.0 / image.height() as f64)
        .min(1.0);
    let thumbnail = imageops::resize(
        image,
        (image.width() as f64 * scale).round().max(1.0) as u32,
        (image.height() as f64 * scale).round().max(1.0) as u32,
        FilterType::Triangle,
    );
    let mut data = Vec::new();
    PngEncoder::new(&mut data)
        .write_image(
            thumbnail.as_raw(),
            thumbnail.width(),
            thumbnail.height(),
            image::ExtendedColorType::Rgba8,
        )
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        BASE64_STANDARD.encode(data)
    ))
}
fn compression_preview(request: ExportRequest) -> Result<CompressionPreview, String> {
    if request.items.len() != 1 || request.settings.format != "jpeg" {
        return Err("压缩预览需要一张照片和 JPEG 格式".into());
    }
    let errors = validate_export_settings(&request.settings);
    if !errors.is_empty() {
        return Err(errors.join("；"));
    }
    let item = &request.items[0];
    validate_document(&item.document)?;
    if item.contact_sheet.is_some() {
        return Err("压缩预览请选择单张照片".into());
    }
    let path = Path::new(&item.path);
    let source = Original::open(path, item.source_revision.as_deref())?;
    let exif = source.exif(path);
    let (mut source_width, mut source_height) = source.dimensions()?;
    if matches!(exif.orientation, 5..=8) {
        std::mem::swap(&mut source_width, &mut source_height);
    }
    let (_, _, source_width, source_height) =
        crop_rectangle(source_width, source_height, item.crop.as_ref())?;
    let (output_width, output_height) = output_dimensions(
        source_width,
        source_height,
        &item.document,
        &request.settings,
    );
    if output_width as u64 * output_height as u64 > 64_000_000 {
        return Err("压缩预览最多支持 6400 万像素，请降低成品尺寸后预览".into());
    }
    let metadata = (request.settings.metadata != "none").then(|| source.metadata());
    let (image, width, height) = render_original(
        item,
        &request.settings,
        &mut ExportRenderer::default(),
        source,
    )?;
    let (exif, _) = encode_metadata(path, metadata, &request.settings, width, height)?;
    let profile = Profile::new_srgb().icc().map_err(|e| e.to_string())?;
    let before_data_url = png_preview(&image)?;
    let rgb = DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(image).into_rgb8());
    let (bytes, quality) = jpeg_for_settings(&rgb, &request.settings, &exif, &profile)?;
    drop(rgb);
    let decoded = image::load_from_memory(&bytes)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let data_url = png_preview(&decoded)?;
    Ok(CompressionPreview {
        data_url,
        before_data_url,
        bytes: bytes.len(),
        quality,
        width,
        height,
    })
}
#[tauri::command]
pub async fn preview_jpeg(request: ExportRequest) -> Result<CompressionPreview, String> {
    request.check_revisions()?;
    let guard = EXPORT_TASKS.start(None)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        compression_preview(request)
    })
    .await
    .map_err(|e| format!("压缩预览任务异常结束：{e}"))?
}

#[tauri::command]
pub async fn preview_contact_sheet(request: ExportRequest) -> Result<String, String> {
    request.check_revisions()?;
    if request.items.len() != 1 || request.items[0].contact_sheet.is_none() {
        return Err("需要一页拼图内容".into());
    }
    let guard = EXPORT_TASKS.start(None)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let item = &request.items[0];
        let image =
            contact_sheet::preview(item, &request.settings, &mut ExportRenderer::default())?;
        png_preview(&image)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn encode_image(
    image: RgbaImage,
    path: &Path,
    settings: &ExportSettings,
    exif: Vec<u8>,
) -> Result<(), String> {
    let file = File::create(path).map_err(|error| format!("无法创建临时文件：{error}"))?;
    let mut writer = BufWriter::new(file);
    let srgb_profile = Profile::new_srgb()
        .icc()
        .map_err(|error| format!("无法生成 sRGB 色彩标识：{error}"))?;
    if settings.format == "png" {
        let compression = match settings.png_compression.as_str() {
            "fast" => CompressionType::Fast,
            "small" => CompressionType::Best,
            // Level 6 spends several seconds finding slightly smaller matches
            // in large photos. Level 3 preserves all pixels at a useful balance
            // of file size and latency; "small" remains available explicitly.
            _ => CompressionType::Level(3),
        };
        let opaque = image.pixels().all(|pixel| pixel[3] == 255);
        let image = if opaque {
            DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(image).into_rgb8())
        } else {
            DynamicImage::ImageRgba8(image)
        };
        let mut encoder =
            PngEncoder::new_with_quality(&mut writer, compression, PngFilterType::Adaptive);
        encoder
            .set_exif_metadata(exif)
            .map_err(|error| format!("无法写入 EXIF：{error}"))?;
        encoder
            .set_icc_profile(srgb_profile)
            .map_err(|error| format!("无法写入 sRGB 色彩标识：{error}"))?;
        encoder
            .write_image(
                image.as_bytes(),
                image.width(),
                image.height(),
                image.color().into(),
            )
            .map_err(|error| format!("PNG 编码失败：{error}"))?;
    } else {
        let rgb = DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(image).into_rgb8());
        if settings.target_kb.is_some() {
            let (bytes, _) = jpeg_for_settings(&rgb, settings, &exif, &srgb_profile)?;
            writer
                .write_all(&bytes)
                .map_err(|error| format!("JPEG 写入失败：{error}"))?;
        } else {
            let mut encoder =
                JpegEncoder::new_with_quality(&mut writer, settings.quality.clamp(1, 100));
            encoder
                .set_exif_metadata(exif)
                .map_err(|e| format!("无法写入 EXIF：{e}"))?;
            encoder
                .set_icc_profile(srgb_profile)
                .map_err(|e| format!("无法写入 sRGB 色彩标识：{e}"))?;
            encoder
                .encode_image(&rgb)
                .map_err(|e| format!("JPEG 编码失败：{e}"))?;
        }
    }
    writer
        .flush()
        .map_err(|error| format!("无法写入输出文件：{error}"))
}

#[cfg(test)]
fn prepare_metadata(
    input: &Path,
    settings: &ExportSettings,
    width: u32,
    height: u32,
) -> Result<(Vec<u8>, Option<String>), String> {
    let source = (settings.metadata != "none").then(|| Metadata::new_from_path(input));
    encode_metadata(input, source, settings, width, height)
}

fn encode_metadata(
    input: &Path,
    source: Option<std::io::Result<Metadata>>,
    settings: &ExportSettings,
    width: u32,
    height: u32,
) -> Result<(Vec<u8>, Option<String>), String> {
    let Some(source) = source else {
        return Ok((Vec::new(), None));
    };
    let original = match source {
        Ok(metadata) => metadata,
        Err(error) => {
            return Ok((
                Vec::new(),
                Some(format!("{}：未能读取元数据（{error}）", input.display())),
            ));
        }
    };
    let mut metadata = if settings.metadata == "supported" {
        original.clone()
    } else {
        let mut basic = Metadata::new();
        for hex in [
            0x010f, 0x0110, 0x829a, 0x829d, 0x8827, 0x9003, 0x920a, 0xa434,
        ] {
            for tag in original.get_tag_by_hex(hex, None) {
                basic.set_tag(tag.clone());
            }
        }
        basic
    };
    for hex in [0x0100, 0x0101, 0x0112, 0x0201, 0x0202, 0xa002, 0xa003] {
        metadata.remove_tag_by_hex_group(hex, ExifTagGroup::GENERIC);
        metadata.remove_tag_by_hex_group(hex, ExifTagGroup::EXIF);
    }
    metadata.remove_tag_by_hex_group(0x927c, ExifTagGroup::EXIF);
    if settings.include_gps {
        if settings.metadata != "supported" {
            for hex in 0x0000..=0x001f {
                for tag in original.get_tag_by_hex(hex, Some(ExifTagGroup::GPS)) {
                    metadata.set_tag(tag.clone());
                }
            }
        }
    } else {
        for hex in 0x0000..=0x001f {
            metadata.remove_tag_by_hex_group(hex, ExifTagGroup::GPS);
        }
        metadata.remove_tag_by_hex_group(0x8825, ExifTagGroup::GENERIC);
    }
    metadata.set_tag(ExifTag::Orientation(vec![1]));
    metadata.set_tag(ExifTag::ImageWidth(vec![width]));
    metadata.set_tag(ExifTag::ImageHeight(vec![height]));
    metadata.set_tag(ExifTag::ExifImageWidth(vec![width]));
    metadata.set_tag(ExifTag::ExifImageHeight(vec![height]));
    let exif = metadata
        .encode()
        .map_err(|error| format!("无法编码 EXIF：{error}"))?;
    let warning = (settings.metadata == "supported")
        .then(|| "已保留编码器支持的 EXIF；XMP、IPTC 与厂商私有 MakerNote 未复制".to_owned());
    Ok((exif, warning))
}

fn export_one_with_renderer(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
    mut on_stage: impl FnMut(&'static str),
) -> Result<Option<(PathBuf, Vec<String>)>, String> {
    let mut item_settings = settings.clone();
    #[cfg(windows)]
    {
        // tempfile persists via MoveFileExW, unlike std::fs it does not add the
        // extended-length prefix. Use canonical paths for both the temporary
        // file and destination so valid long filenames survive the final move.
        item_settings.directory = fs::canonicalize(&settings.directory)
            .map_err(|error| format!("无法访问输出文件夹：{error}"))?
            .to_string_lossy()
            .into_owned();
    }
    if let Some(suffix) = &item.output_suffix {
        item_settings.suffix.clone_from(suffix);
    }
    let settings = &item_settings;
    let input = Path::new(&item.path);
    if !input.is_file() {
        return Err("原图不存在或不可读取".to_owned());
    }
    let Some(mut output) = unique_output_path(input, settings)? else {
        return Ok(None);
    };
    let extension = if settings.format == "png" {
        ".png"
    } else {
        ".jpg"
    };
    let mut temp = tempfile::Builder::new()
        .prefix(".yingkuang-part-")
        .suffix(extension)
        .tempfile_in(&settings.directory)
        .map_err(|error| format!("无法创建临时文件：{error}"))?
        .into_temp_path();
    on_stage("rendering");
    let (rendered, metadata) = if item.contact_sheet.is_some() {
        (render_item_with_renderer(item, settings, renderer)?, None)
    } else {
        validate_document(&item.document)?;
        let source = Original::open(input, item.source_revision.as_deref())?;
        let metadata = (settings.metadata != "none").then(|| source.metadata());
        (render_original(item, settings, renderer, source)?, metadata)
    };
    let (image, width, height) = rendered;
    on_stage("metadata");
    let (exif, warning) = encode_metadata(input, metadata, settings, width, height)?;
    on_stage("encoding");
    encode_image(image, &temp, settings, exif)?;
    let warnings = warning.into_iter().collect();
    on_stage("finishing");
    loop {
        match temp.persist_noclobber(&output) {
            Ok(()) => break,
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => {
                temp = error.path;
                let Some(next) = unique_output_path(input, settings)? else {
                    return Ok(None);
                };
                output = next;
            }
            Err(error) => return Err(format!("无法完成输出文件：{}", error.error)),
        }
    }
    Ok(Some((output, warnings)))
}

#[cfg(test)]
fn export_one(
    item: &ExportItem,
    settings: &ExportSettings,
) -> Result<Option<(PathBuf, Vec<String>)>, String> {
    export_one_with_renderer(item, settings, &mut ExportRenderer::default(), |_| {})
}

fn emit_progress(app: &AppHandle, progress: ExportProgress) {
    let _ = app.emit("export-progress", progress);
}

fn run_export_with_progress(
    request: ExportRequest,
    cancel: &AtomicBool,
    mut progress: impl FnMut(ExportProgress),
) -> Result<ExportSummary, String> {
    let started = Instant::now();
    let validation_errors = validate_export_request(&request);
    if !validation_errors.is_empty() {
        return Err(validation_errors.join("；"));
    }
    let total = request.items.len();
    let mut succeeded = 0;
    let mut failed = 0;
    let mut skipped = 0;
    let mut failures = Vec::new();
    let mut warnings = Vec::new();
    let mut renderer = ExportRenderer::default();
    for (index, item) in request.items.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            break;
        }
        let file_name = Path::new(&item.path)
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("未命名照片")
            .to_owned();
        progress(ExportProgress {
            current: index + 1,
            completed: index,
            total,
            file_name: file_name.clone(),
            succeeded,
            failed,
            skipped,
            stage: "preparing".to_owned(),
            outcome: None,
            run_id: None,
        });
        let outcome =
            match export_one_with_renderer(item, &request.settings, &mut renderer, |stage| {
                progress(ExportProgress {
                    current: index + 1,
                    completed: index,
                    total,
                    file_name: file_name.clone(),
                    succeeded,
                    failed,
                    skipped,
                    stage: stage.to_owned(),
                    outcome: None,
                    run_id: None,
                });
            }) {
                Ok(Some((_path, item_warnings))) => {
                    succeeded += 1;
                    warnings.extend(item_warnings);
                    "succeeded"
                }
                Ok(None) => {
                    skipped += 1;
                    "skipped"
                }
                Err(reason) => {
                    failed += 1;
                    failures.push(ExportFailure {
                        file_name: file_name.clone(),
                        path: item.path.clone(),
                        reason,
                    });
                    "failed"
                }
            };
        progress(ExportProgress {
            current: index + 1,
            completed: index + 1,
            total,
            file_name,
            succeeded,
            failed,
            skipped,
            stage: "completed-item".to_owned(),
            outcome: Some(outcome),
            run_id: None,
        });
    }
    warnings.sort();
    warnings.dedup();
    Ok(ExportSummary {
        elapsed_ms: started.elapsed().as_millis() as u64,
        total,
        succeeded,
        failed,
        skipped,
        cancelled: succeeded + failed + skipped < total && cancel.load(Ordering::SeqCst),
        output_directory: request.settings.directory,
        failures,
        warnings,
    })
}

#[tauri::command]
pub fn begin_export_task(run_id: String) -> Result<(), String> {
    EXPORT_TASKS.reserve(run_id)
}

#[tauri::command]
pub(crate) fn stage_export_items(
    run_id: String,
    offset: usize,
    items: Vec<ExportItem>,
) -> Result<(), String> {
    EXPORT_TASKS.stage(&run_id, offset, items)
}

#[tauri::command]
pub async fn preflight_export(
    app: AppHandle,
    mut request: ExportRequest,
    run_id: Option<String>,
    item_count: Option<usize>,
) -> Result<ExportPreflight, String> {
    let worker = EXPORT_TASKS.start_request(run_id.as_deref(), &mut request, item_count)?;
    request.expand_assets();
    request.check_revisions()?;
    tauri::async_runtime::spawn_blocking(move || {
        let total = request.items.len();
        let mut last = Instant::now();
        preflight::run(&request, &worker.cancelled, |completed| {
            if run_id.is_some() && (completed == total || last.elapsed().as_millis() >= 90) {
                last = Instant::now();
                emit_progress(
                    &app,
                    ExportProgress {
                        current: completed,
                        completed,
                        total,
                        file_name: "核对原片".into(),
                        succeeded: 0,
                        failed: 0,
                        skipped: 0,
                        stage: "preflight".into(),
                        outcome: None,
                        run_id: run_id.clone(),
                    },
                );
            }
        })
    })
    .await
    .map_err(|error| format!("导出预检异常结束：{error}"))
}

#[tauri::command]
pub async fn export_images(
    app: AppHandle,
    mut request: ExportRequest,
    run_id: Option<String>,
    item_count: Option<usize>,
) -> Result<ExportSummary, String> {
    let worker = EXPORT_TASKS.start_request(run_id.as_deref(), &mut request, item_count)?;
    request.expand_assets();
    request.check_revisions()?;
    tauri::async_runtime::spawn_blocking(move || {
        run_export_with_progress(request, &worker.cancelled, |mut progress| {
            progress.run_id = run_id.clone();
            emit_progress(&app, progress)
        })
    })
    .await
    .map_err(|error| format!("导出任务异常结束：{error}"))?
}

#[tauri::command]
pub fn cancel_export(run_id: String) {
    EXPORT_TASKS.cancel(&run_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_render_contract_matches_frontend_acceptance_cases() {
        let catalog: serde_json::Value =
            serde_json::from_str(include_str!("../../src/data/builtin-templates.json")).unwrap();
        let cases: serde_json::Value = serde_json::from_str(include_str!(
            "../../scripts/fixtures/render-document-contract.json"
        ))
        .unwrap();
        for case in cases.as_array().unwrap() {
            let mut document = catalog["templates"][0]["layouts"]["landscape"].clone();
            document["frame"]["canvasRatio"] = serde_json::json!(1);
            let mut value = case["value"].clone();
            if let Some(count) = case["repeat"].as_u64() {
                value = value.as_str().unwrap().repeat(count as usize).into();
            }
            let path = case["path"].as_str().unwrap();
            if let Some(slot) = document.pointer_mut(path) {
                *slot = value;
            } else if let Some((parent, key)) = path.rsplit_once('/') {
                document
                    .pointer_mut(parent)
                    .unwrap()
                    .as_object_mut()
                    .unwrap()
                    .insert(key.to_owned(), value);
            } else {
                panic!("invalid pointer: {path}");
            }
            assert_eq!(
                validate_template_document(&document).is_ok(),
                case["valid"].as_bool().unwrap(),
                "{}",
                case["name"]
            );
        }
    }

    #[test]
    fn missing_metadata_and_empty_overrides_paint_no_placeholder_pixels() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("no-exif.png");
        RgbaImage::from_pixel(80, 60, Rgba([120, 80, 40, 255]))
            .save(&input)
            .unwrap();
        let mut item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            size: "original".into(),
            ..test_settings(root.path())
        };
        let blank = render_item(&item, &settings).unwrap().0;
        item.document.layers = vec![test_layer("lens"), test_layer("iso")];
        assert_eq!(render_item(&item, &settings).unwrap().0, blank);
        item.overrides.insert("iso".into(), "   ".into());
        assert_eq!(render_item(&item, &settings).unwrap().0, blank);
    }

    #[test]
    fn queue_continues_after_failure_and_reports_exact_progress() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("good.png");
        RgbaImage::from_pixel(24, 16, Rgba([120, 80, 40, 255]))
            .save(&input)
            .unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let request = ExportRequest {
            items: vec![
                item.clone(),
                ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: root
                        .path()
                        .join("missing.png")
                        .to_string_lossy()
                        .into_owned(),
                    ..item.clone()
                },
                item,
            ],
            settings: ExportSettings {
                size: "original".into(),
                format: "png".into(),
                metadata: "none".into(),
                ..test_settings(root.path())
            },
            assets: HashMap::new(),
        };
        let mut events = Vec::new();
        let started = Instant::now();
        let summary = run_export_with_progress(request.clone(), &AtomicBool::new(false), |event| {
            if events.is_empty() {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            events.push(event);
        })
        .unwrap();
        assert!(summary.elapsed_ms >= 20);
        assert!(u128::from(summary.elapsed_ms) <= started.elapsed().as_millis());
        assert_eq!(
            (
                summary.total,
                summary.succeeded,
                summary.failed,
                summary.skipped
            ),
            (3, 2, 1, 0)
        );
        assert!(!summary.cancelled);
        assert!(summary.failures[0].path.ends_with("missing.png"));
        assert_eq!(
            events
                .iter()
                .filter(|event| event.stage == "completed-item")
                .map(|event| event.outcome.unwrap())
                .collect::<Vec<_>>(),
            vec!["succeeded", "failed", "succeeded"]
        );
        assert_eq!(
            events
                .iter()
                .filter(|event| event.stage == "completed-item")
                .map(|event| event.completed)
                .collect::<Vec<_>>(),
            vec![1, 2, 3]
        );
        assert_eq!(
            (
                events.last().unwrap().succeeded,
                events.last().unwrap().failed
            ),
            (2, 1)
        );
        assert!(root.path().join("good-frame-2.png").is_file());
        let mut skipped_request = request;
        skipped_request.settings.collision = "skip".into();
        let mut outcomes = Vec::new();
        run_export_with_progress(skipped_request, &AtomicBool::new(false), |event| {
            if let Some(outcome) = event.outcome {
                outcomes.push(outcome);
            }
        })
        .unwrap();
        assert_eq!(outcomes, vec!["skipped", "failed", "skipped"]);
    }

    #[test]
    fn cancellation_finishes_current_photo_and_only_marks_unfinished_queue() {
        for total in [1, 3] {
            let root = tempfile::tempdir().unwrap();
            let input = root.path().join("photo.png");
            RgbaImage::new(24, 16).save(&input).unwrap();
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let request = ExportRequest {
                items: vec![item; total],
                settings: ExportSettings {
                    size: "original".into(),
                    format: "png".into(),
                    metadata: "none".into(),
                    ..test_settings(root.path())
                },
                assets: HashMap::new(),
            };
            let cancel = AtomicBool::new(false);
            let summary = run_export_with_progress(request, &cancel, |event| {
                if event.stage == "encoding" {
                    cancel.store(true, Ordering::SeqCst);
                }
            })
            .unwrap();
            assert_eq!(summary.succeeded, 1);
            assert_eq!(summary.cancelled, total > 1);
            assert!(root.path().join("photo-frame.png").is_file());
            assert!(!root.path().join("photo-frame-2.png").exists());
        }
    }

    #[test]
    #[cfg(unix)]
    fn dangling_output_symlink_is_preserved() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::new(24, 16).save(&input).unwrap();
        let output = root.path().join("photo-frame.png");
        std::os::unix::fs::symlink(root.path().join("missing-target"), &output).unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            size: "original".into(),
            format: "png".into(),
            ..test_settings(root.path())
        };
        let result = export_one(&item, &settings).unwrap().unwrap();
        assert_eq!(result.0.file_name().unwrap(), "photo-frame-2.png");
        assert!(fs::symlink_metadata(output).unwrap().is_symlink());
    }

    #[test]
    fn oversized_text_is_rejected_before_bitmap_allocation() {
        let mut document = test_document();
        let mut layer = test_layer("custom");
        layer.font_size = 1000.0;
        layer.custom_value = "W".repeat(2000);
        document.layers.push(layer);
        let geometry = calculate_geometry(1000, 1000, &document);
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let error = draw_layers(
            &mut RgbaImage::new(10, 10),
            &item,
            &ExifSnapshot::default(),
            &geometry,
            1.0,
            &mut HashMap::new(),
        )
        .unwrap_err();
        assert!(error.contains("缩小字号"));
    }

    #[test]
    fn multiline_normalizes_line_endings_and_rejects_excessive_lines() {
        let render = |text: &str| {
            let mut document = test_document();
            let mut layer = test_layer("custom");
            layer.custom_value = text.into();
            layer.region = "canvas".into();
            document.layers = vec![layer];
            let geometry = calculate_geometry(600, 400, &document);
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: String::new(),
                document,
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let mut image =
                RgbaImage::new(geometry.width.ceil() as u32, geometry.height.ceil() as u32);
            draw_layers(
                &mut image,
                &item,
                &ExifSnapshot::default(),
                &geometry,
                1.0,
                &mut HashMap::new(),
            )
            .map(|_| image)
        };
        let lf = render("Camera A\nISO100").unwrap();
        assert!(lf == render("Camera A\r\nISO100").unwrap());
        assert!(lf == render("Camera A\rISO100").unwrap());
        assert!(lf != render("Camera A ISO100").unwrap());
        assert!(
            render(&vec!["A"; 41].join("\n"))
                .unwrap_err()
                .contains("40 行")
        );
    }

    #[test]
    fn rendering_rejects_pixel_budget_without_relying_on_preflight() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("square.png");
        RgbaImage::new(100, 100).save(&input).unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            long_edge: 30_000,
            ..test_settings(root.path())
        };
        assert!(export_one(&item, &settings).unwrap_err().contains("像素"));
        assert_eq!(
            fs::read_dir(root.path()).unwrap().count(),
            1,
            "failed export must clean up its temporary file"
        );
    }

    #[test]
    fn export_validation_rejects_unbounded_document_values() {
        let root = tempfile::tempdir().unwrap();
        let mut request = ExportRequest {
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: "photo.png".into(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            settings: test_settings(root.path()),
            assets: HashMap::new(),
        };
        request.items[0].document.frame.padding_x = 1e20;
        assert!(
            !validate_export_request(&request).is_empty(),
            "unbounded padding must fail before allocation"
        );
        request.items[0].document = test_document();
        let mut layer = test_layer("custom");
        layer.font_size = f32::INFINITY;
        request.items[0].document.layers.push(layer);
        assert!(
            !validate_export_request(&request).is_empty(),
            "infinite font size must fail before rendering"
        );
    }

    #[test]
    fn preflight_rejects_output_above_pixel_budget() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("square.png");
        RgbaImage::new(100, 100).save(&input).unwrap();
        let request = ExportRequest {
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            settings: ExportSettings {
                long_edge: 30_000,
                ..test_settings(root.path())
            },
            assets: HashMap::new(),
        };
        let result = preflight_export_sync(&request);
        assert!(
            !result.ready,
            "a 900MP canvas must be rejected before a multi-GB allocation"
        );
        assert!(result.errors.iter().any(|error| error.contains("像素")));
    }

    #[test]
    fn export_never_overwrites_a_file_created_while_rendering() {
        for collision in ["number", "skip"] {
            let root = tempfile::tempdir().unwrap();
            let input = root.path().join("photo.png");
            RgbaImage::from_pixel(24, 16, Rgba([120, 80, 40, 255]))
                .save(&input)
                .unwrap();
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let settings = ExportSettings {
                size: "original".into(),
                format: "png".into(),
                collision: collision.into(),
                ..test_settings(root.path())
            };
            let first = root.path().join("photo-frame.png");
            let result = export_one_with_renderer(
                &item,
                &settings,
                &mut ExportRenderer::default(),
                |stage| {
                    if stage == "finishing" {
                        fs::write(&first, b"another export completed first").unwrap();
                    }
                },
            )
            .unwrap();
            assert!(
                fs::read(&first).unwrap() == b"another export completed first",
                "must preserve a concurrent result"
            );
            if collision == "skip" {
                assert!(result.is_none());
            } else {
                assert_eq!(result.unwrap().0.file_name().unwrap(), "photo-frame-2.png");
            }
            assert!(fs::read_dir(root.path()).unwrap().all(|entry| {
                !entry
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .starts_with('.')
            }));
        }
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn export_reports_buffered_write_failures() {
        let root = tempfile::tempdir().unwrap();
        let settings = ExportSettings {
            format: "png".into(),
            metadata: "none".into(),
            ..test_settings(root.path())
        };
        let result = encode_image(
            RgbaImage::from_pixel(2, 2, Rgba([0, 0, 0, 255])),
            Path::new("/dev/full"),
            &settings,
            Vec::new(),
        );
        assert!(
            result.is_err(),
            "flush errors must not be reported as successful exports"
        );
    }

    #[test]
    fn empty_override_does_not_restore_original_exif_in_output() {
        let exif = ExifSnapshot {
            camera: Some("Original camera".into()),
            ..ExifSnapshot::default()
        };
        for value in ["", "   "] {
            let overrides = HashMap::from([("camera".into(), value.into())]);
            assert!(
                resolve_text(&test_layer("camera"), &exif, &overrides).is_none(),
                "a cleared display value must remain omitted"
            );
        }
        assert_eq!(
            resolve_text(&test_layer("camera"), &exif, &HashMap::new()).as_deref(),
            Some("Original camera")
        );
    }

    #[test]
    fn png_encoding_preserves_pixels_and_omits_only_redundant_alpha() {
        let root = tempfile::tempdir().unwrap();
        for transparent in [false, true] {
            let source = RgbaImage::from_fn(13, 11, |x, y| {
                Rgba([
                    (x * 17) as u8,
                    (y * 23) as u8,
                    137,
                    if transparent { (x * 19) as u8 } else { 255 },
                ])
            });
            for compression in ["fast", "standard", "small"] {
                let path = root.path().join(format!("{transparent}-{compression}.png"));
                let settings = ExportSettings {
                    format: "png".into(),
                    png_compression: compression.into(),
                    ..test_settings(root.path())
                };
                encode_image(source.clone(), &path, &settings, Vec::new()).unwrap();
                let output = image::open(&path).unwrap();
                assert_eq!(
                    output.color(),
                    if transparent {
                        image::ColorType::Rgba8
                    } else {
                        image::ColorType::Rgb8
                    }
                );
                assert_eq!(output.into_rgba8(), source);
                let mut decoder = ImageReader::open(path).unwrap().into_decoder().unwrap();
                assert!(decoder.icc_profile().unwrap().is_some());
            }
        }
    }

    #[test]
    fn shadow_compositing_matches_bilinear_source_over() {
        for opacity in [0.01, 0.12, 0.4] {
            for transparent in [false, true] {
                let mask = image::GrayImage::from_fn(13, 9, |x, y| {
                    image::Luma([((x * 47 + y * 31) % 256) as u8])
                });
                let mut reference = RgbaImage::from_fn(41, 29, |x, y| {
                    Rgba([
                        ((x * 17 + y * 43) % 256) as u8,
                        ((x * 29 + y * 13) % 256) as u8,
                        180,
                        if transparent {
                            ((x * 11 + y * 7) % 256) as u8
                        } else {
                            255
                        },
                    ])
                });
                let mut actual = reference.clone();
                let scale = 13.0 / 41.0;
                for (x, y, pixel) in reference.enumerate_pixels_mut() {
                    let sample = imageops::interpolate_bilinear(
                        &mask,
                        ((x as f32 + 0.5) * scale - 0.5).clamp(0.0, 12.0),
                        ((y as f32 + 0.5) * scale - 0.5).clamp(0.0, 8.0),
                    )
                    .unwrap()[0];
                    pixel.blend(&Rgba([
                        7,
                        9,
                        9,
                        (sample as f32 / 255.0 * opacity * 255.0).round() as u8,
                    ]));
                }
                composite_shadow(&mut actual, &mask, scale, opacity);
                let max_error = reference
                    .as_raw()
                    .iter()
                    .zip(actual.as_raw())
                    .map(|(a, b)| a.abs_diff(*b))
                    .max()
                    .unwrap();
                assert!(
                    max_error <= 1,
                    "opacity {opacity}, transparent {transparent}: {max_error}"
                );
            }
        }
    }

    #[test]
    fn background_enlargement_matches_triangle_sampling() {
        for (width, height, target_width, target_height) in [
            (1, 1, 1, 1),
            (1, 3, 5, 9),
            (7, 1, 21, 2),
            (3, 5, 11, 17),
            (17, 13, 93, 74),
            (80, 60, 160, 120),
        ] {
            let source = RgbaImage::from_fn(width, height, |x, y| {
                Rgba([
                    ((x * 47 + y * 31) % 256) as u8,
                    ((x * 89 + y * 11) % 256) as u8,
                    ((x * 23 + y * 71) % 256) as u8,
                    ((x * 17 + y * 53) % 256) as u8,
                ])
            });
            let reference =
                imageops::resize(&source, target_width, target_height, FilterType::Triangle);
            let actual = upscale_background(source, target_width, target_height);
            let max_error = reference
                .as_raw()
                .iter()
                .zip(actual.as_raw())
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap();
            assert!(
                max_error <= 1,
                "{width}x{height} -> {target_width}x{target_height}: {max_error}"
            );
        }
    }

    #[test]
    fn maximum_shadow_is_deep_and_zero_disables_it() {
        let render = |amount| {
            let mut canvas = RgbaImage::from_pixel(680, 580, Rgba([255, 255, 255, 255]));
            draw_soft_shadow(
                &mut canvas,
                Rect {
                    x: 80.0,
                    y: 80.0,
                    width: 520.0,
                    height: 360.0,
                },
                1.0,
                amount,
                24.0,
            );
            canvas.get_pixel(340, 465).0[0]
        };
        assert_eq!(render(0.0), 255);
        let medium = render(40.0);
        let strong = render(64.0);
        let maximum = render(100.0);
        assert!(medium > strong && strong > maximum);
        assert!(maximum < 170, "maximum shadow stayed too faint: {maximum}");
        assert!(
            strong - maximum > 20,
            "upper range must visibly deepen the shadow"
        );
    }

    #[test]
    #[ignore = "writes fixtures for scripts/render-parity.py"]
    fn preview_parity_fixtures() {
        let root = PathBuf::from(std::env::var("YINGKUANG_PARITY_DIR").expect("fixture directory"));
        fs::create_dir_all(&root).unwrap();
        let source = RgbaImage::from_fn(600, 400, |x, y| {
            if x < 300 {
                Rgba([20, 40, 80, 255])
            } else if y < 200 {
                Rgba([240, 220, 180, 255])
            } else {
                Rgba([70, 180, 100, 255])
            }
        });
        source.save(root.join("source.png")).unwrap();
        let fixed_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: root.join("source.png").to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let fixed_settings = ExportSettings {
            size: "exact".into(),
            width: Some(448),
            height: Some(560),
            ..test_settings(&root)
        };
        render_item(&fixed_item, &fixed_settings)
            .unwrap()
            .0
            .save(root.join("fixed_canvas.png"))
            .unwrap();
        make_blurred_background(&source, 680, 580, 32.0, 75.0, Rgba([255, 255, 255, 255]))
            .save(root.join("background.png"))
            .unwrap();
        make_blurred_background(&source, 1360, 1160, 64.0, 75.0, Rgba([255, 255, 255, 255]))
            .save(root.join("scaled_background.png"))
            .unwrap();
        // Smooth dark gradients expose large quantization steps that flat
        // patches and average colour comparisons miss.
        let ramp = RgbaImage::from_fn(600, 400, |x, y| {
            let value = ((x + y / 4) / 8) as u8;
            Rgba([value, value + 8, value + 16, 255])
        });
        let ramp_path = root.join("dark_ramp.png");
        ramp.save(&ramp_path).unwrap();
        let mut ramp_document = test_document();
        ramp_document.frame.frame_type = "blur".into();
        ramp_document.frame.blur = 40.0;
        ramp_document.frame.brightness = 55.0;
        let ramp_item = ExportItem {
            path: ramp_path.to_string_lossy().into_owned(),
            document: ramp_document,
            ..fixed_item
        };
        let ramp_settings = ExportSettings {
            size: "original".into(),
            ..test_settings(&root)
        };
        render_item(&ramp_item, &ramp_settings)
            .unwrap()
            .0
            .save(root.join("dark_frame.png"))
            .unwrap();
        let photo_item = ExportItem {
            path: Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../public/demo.jpg")
                .to_string_lossy()
                .into_owned(),
            ..ramp_item
        };
        let exported = render_item(&photo_item, &ramp_settings).unwrap().0;
        imageops::resize(&exported, 632, 484, FilterType::Triangle)
            .save(root.join("photo_frame.png"))
            .unwrap();
        let mut shadow = RgbaImage::from_pixel(680, 580, Rgba([255, 255, 255, 255]));
        draw_soft_shadow(
            &mut shadow,
            Rect {
                x: 80.0,
                y: 80.0,
                width: 520.0,
                height: 360.0,
            },
            1.0,
            40.0,
            24.0,
        );
        shadow.save(root.join("shadow.png")).unwrap();
        let mut strong_shadow = RgbaImage::from_pixel(680, 580, Rgba([255, 255, 255, 255]));
        draw_soft_shadow(
            &mut strong_shadow,
            Rect {
                x: 80.0,
                y: 80.0,
                width: 520.0,
                height: 360.0,
            },
            1.0,
            100.0,
            24.0,
        );
        strong_shadow.save(root.join("strong_shadow.png")).unwrap();
        let text_geometry = Geometry {
            width: 600.0,
            height: 400.0,
            photo: Rect {
                x: 0.0,
                y: 0.0,
                width: 600.0,
                height: 400.0,
            },
            regions: HashMap::from([(
                "canvas",
                Rect {
                    x: 0.0,
                    y: 0.0,
                    width: 600.0,
                    height: 400.0,
                },
            )]),
        };
        let png_signature = test_signature_image();
        png_signature
            .save(root.join("png_signature_source.png"))
            .unwrap();
        let signature_url = signature_data_url(&png_signature);
        for rotation in [-90, 0, 90] {
            let mut layer = test_layer("signatureImage");
            layer.region = "canvas".into();
            layer.font_size = 20.0;
            layer.rotation = rotation;
            layer.opacity = 0.65;
            let mut document = test_document();
            document.layers.push(layer);
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: String::new(),
                document,
                overrides: HashMap::from([("signatureImage".into(), signature_url.clone())]),
                output_suffix: None,
                crop: None,
            };
            let mut canvas = RgbaImage::new(600, 400);
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &text_geometry,
                1.0,
                &mut HashMap::new(),
            )
            .unwrap();
            canvas
                .save(root.join(format!("png_signature_{rotation}.png")))
                .unwrap();
        }
        let mut text_document = test_document();
        text_document.layers.push(WatermarkLayer {
            name: "文字度量".to_owned(),
            source: "custom".to_owned(),
            custom_value: "映框　50mm f/2.8".to_owned(),
            region: "canvas".to_owned(),
            x: 0.5,
            y: 0.5,
            font_family: "Noto Sans SC, sans-serif".to_owned(),
            font_size: 32.0,
            font_weight: 400,
            color: "#000000".to_owned(),
            opacity: 1.0,
            rotation: 0,
            visible: true,
            letter_spacing: None,
            line_height: None,
            text_align: None,
            shape_options: None,
            palette_options: None,
            mark_options: None,
            id: String::new(),
            brand_options: None,
        });
        let mut text_canvas = RgbaImage::new(600, 400);
        let text_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document: text_document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        draw_layers(
            &mut text_canvas,
            &text_item,
            &ExifSnapshot::default(),
            &text_geometry,
            1.0,
            &mut HashMap::new(),
        )
        .unwrap();
        text_canvas.save(root.join("text.png")).unwrap();
        for rotation in [-90, 0, 90] {
            let mut item = text_item.clone();
            let layer = &mut item.document.layers[0];
            layer.custom_value = "Camera A\n名字 50mm\nISO100".into();
            layer.font_family = "Space Mono".into();
            layer.font_size = 32.0;
            layer.rotation = rotation;
            let mut canvas = RgbaImage::new(600, 400);
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &text_geometry,
                1.0,
                &mut HashMap::new(),
            )
            .unwrap();
            canvas
                .save(root.join(format!("multiline_{rotation}.png")))
                .unwrap();
        }

        for (name, family, weight) in [
            ("inter_chinese", "Inter, Noto Sans SC, sans-serif", 400),
            ("system_mono", "monospace", 400),
            (
                "jetbrains_mixed",
                "JetBrains Mono, Noto Sans SC, monospace",
                400,
            ),
            ("inter_bold", "Inter, Noto Sans SC, sans-serif", 700),
            (
                "serif_mixed",
                "Cormorant Garamond, Noto Serif SC, serif",
                600,
            ),
            ("song_mixed", "Noto Serif SC, serif", 500),
            (
                "condensed_mixed",
                "Roboto Condensed, Noto Sans SC, sans-serif",
                600,
            ),
        ] {
            let mut item = text_item.clone();
            item.document.layers[0].font_family = family.to_owned();
            item.document.layers[0].font_weight = weight;
            let mut canvas = RgbaImage::new(600, 400);
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &text_geometry,
                1.0,
                &mut HashMap::new(),
            )
            .unwrap();
            canvas.save(root.join(format!("{name}.png"))).unwrap();
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Handwriting {
            name: String,
            family: String,
            text: String,
            size: f32,
            weight: u16,
            expected_size: Option<f32>,
            rotation: Option<i32>,
            opacity: Option<f32>,
            canvas_width: Option<u32>,
            line_height: Option<f32>,
            text_align: Option<String>,
            letter_spacing: Option<f32>,
        }
        let samples: Vec<Handwriting> =
            serde_json::from_str(include_str!("../../scripts/fixtures/handwriting.json")).unwrap();
        for sample in samples {
            let name = sample.name;
            let mut item = text_item.clone();
            let layer = &mut item.document.layers[0];
            layer.font_family = sample.family;
            layer.custom_value = sample.text;
            layer.font_size = sample.expected_size.unwrap_or(sample.size);
            layer.font_weight = sample.weight;
            layer.rotation = sample.rotation.unwrap_or(0);
            layer.opacity = sample.opacity.unwrap_or(1.0);
            layer.letter_spacing = sample.letter_spacing;
            layer.line_height = sample.line_height;
            layer.text_align = sample.text_align;
            let width = sample.canvas_width.unwrap_or(600);
            let mut geometry = text_geometry.clone();
            geometry.width = width as f32;
            geometry.regions.get_mut("canvas").unwrap().width = width as f32;
            let mut canvas = RgbaImage::new(width, 400);
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &geometry,
                1.0,
                &mut HashMap::new(),
            )
            .unwrap();
            canvas.save(root.join(format!("{name}.png"))).unwrap();
        }

        for (name, family, value, size, canvas_width) in [
            ("cinzel_alternating", "Cinzel", "A1".repeat(12), 32.0, 600),
            ("allura_alternating", "Allura", "A1".repeat(12), 32.0, 600),
            (
                "spacemono_alternating",
                "Space Mono",
                "A1".repeat(12),
                32.0,
                600,
            ),
            ("allura_faint", "Allura", ".".into(), 8.0, 600),
            (
                "longcang_long",
                "Long Cang",
                format!("名字{}", "123".repeat(100)),
                80.0,
                9000,
            ),
        ] {
            let mut item = text_item.clone();
            let layer = &mut item.document.layers[0];
            layer.font_family = family.into();
            layer.custom_value = value;
            layer.font_size = size;
            let mut geometry = text_geometry.clone();
            geometry.width = canvas_width as f32;
            geometry.regions.get_mut("canvas").unwrap().width = canvas_width as f32;
            let mut canvas = RgbaImage::new(canvas_width, 400);
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &geometry,
                1.0,
                &mut HashMap::new(),
            )
            .unwrap();
            canvas.save(root.join(format!("{name}.png"))).unwrap();
        }

        let custom_directory = root.join("fonts");
        crate::fonts::initialize(custom_directory.clone());
        let custom = crate::fonts::import_at(
            &custom_directory,
            Path::new("../public/fonts/spacemono/SpaceMono-Regular.ttf"),
        )
        .unwrap();
        let mut item = text_item.clone();
        item.document.layers[0].font_family =
            format!("{}, Noto Sans SC, sans-serif", custom.family);
        let mut canvas = RgbaImage::new(600, 400);
        draw_layers(
            &mut canvas,
            &item,
            &ExifSnapshot::default(),
            &text_geometry,
            1.0,
            &mut HashMap::new(),
        )
        .unwrap();
        canvas.save(root.join("imported_mixed.png")).unwrap();

        let mut rotated_document = text_item.document.clone();
        rotated_document.layers[0].rotation = 90;
        let rotated_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document: rotated_document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut rotated_canvas = RgbaImage::new(600, 400);
        draw_layers(
            &mut rotated_canvas,
            &rotated_item,
            &ExifSnapshot::default(),
            &text_geometry,
            1.0,
            &mut HashMap::new(),
        )
        .unwrap();
        rotated_canvas.save(root.join("text_rotated.png")).unwrap();

        // Phase 3 parity fixtures: photo inner border, tracking/lineHeight/align, shapes, palette strip, vector mark, and new OFL fonts.
        let mut border_doc = test_document();
        border_doc.frame.color = "#1A1C1E".into();
        border_doc.frame.radius = 12.0;
        border_doc.frame.photo_border_width = Some(6.0);
        border_doc.frame.photo_border_color = Some("#F5F2EB".into());
        let border_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: root.join("source.png").to_string_lossy().into_owned(),
            document: border_doc,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let border_settings = ExportSettings {
            size: "long-edge".into(),
            long_edge: 1580,
            ..test_settings(&root)
        };
        render_item(&border_item, &border_settings)
            .unwrap()
            .0
            .save(root.join("photo_border.png"))
            .unwrap();

        let mut typo_layer = test_layer("custom");
        typo_layer.region = "canvas".into();
        typo_layer.font_family = "Outfit, Long Cang, sans-serif".into();
        typo_layer.font_weight = 600;
        typo_layer.font_size = 32.0;
        typo_layer.color = "#000000".into();
        typo_layer.custom_value = "CAMERA A\n50mm f/1.4".into();
        typo_layer.letter_spacing = Some(0.18);
        typo_layer.line_height = Some(1.45);
        typo_layer.text_align = Some("center".into());
        let mut typo_doc = test_document();
        typo_doc.layers.push(typo_layer);
        let typo_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document: typo_doc,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut typo_canvas = RgbaImage::new(600, 400);
        draw_layers(
            &mut typo_canvas,
            &typo_item,
            &ExifSnapshot::default(),
            &text_geometry,
            1.0,
            &mut HashMap::new(),
        )
        .unwrap();
        typo_canvas
            .save(root.join("text_tracking_align.png"))
            .unwrap();

        let mut graphic_doc = test_document();
        let mut shape_line = test_layer("shape");
        shape_line.region = "canvas".into();
        shape_line.x = 0.5;
        shape_line.y = 0.25;
        shape_line.color = "#111111".into();
        shape_line.shape_options = Some(graphics::ShapeOptions {
            full_width: false,
            kind: "frame".into(),
            width: 240.0,
            height: 60.0,
            stroke_width: Some(4.0),
            corner_radius: Some(8.0),
        });
        let mut palette_layer = test_layer("paletteStrip");
        palette_layer.region = "canvas".into();
        palette_layer.x = 0.5;
        palette_layer.y = 0.55;
        palette_layer.color = "#222222".into();
        palette_layer.palette_options = Some(graphics::PaletteOptions {
            count: 3,
            swatch_width: 48.0,
            swatch_height: 20.0,
            gap: 10.0,
            corner_radius: Some(3.0),
            border_width: Some(0.0),
            colors: None,
        });
        let mut mark_layer = test_layer("vectorMark");
        mark_layer.region = "canvas".into();
        mark_layer.x = 0.5;
        mark_layer.y = 0.8;
        mark_layer.color = "#111111".into();
        mark_layer.mark_options = Some(graphics::MarkOptions {
            preset: Some("aperture".into()),
            width: 64.0,
            height: None,
            primitives: None,
        });
        graphic_doc.layers = vec![shape_line, palette_layer, mark_layer];
        let graphic_item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document: graphic_doc,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut graphic_canvas = RgbaImage::new(600, 400);
        let source_palette = graphics::extract_photo_palette(&source, 3);
        draw_layers_with_palette(
            &mut graphic_canvas,
            &graphic_item,
            &ExifSnapshot::default(),
            &text_geometry,
            1.0,
            &mut HashMap::new(),
            &source_palette,
        )
        .unwrap();
        graphic_canvas
            .save(root.join("phase3_graphics.png"))
            .unwrap();
        if std::env::var_os("YINGKUANG_PARITY_REAL").is_some() {
            let path = "../assets/origin/PANA9432.JPG";
            let source =
                decode_color_managed(Path::new(path), read_exif(Path::new(path)).orientation)
                    .unwrap();
            imageops::resize(&source, 1500, 1000, FilterType::Lanczos3)
                .save(root.join("real_source.png"))
                .unwrap();
            let mut document = test_document();
            document.frame.frame_type = "blur".into();
            document.frame.blur = 32.0;
            document.frame.brightness = 75.0;
            document.frame.radius = 10.0;
            document.frame.shadow = 32.0;
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: path.into(),
                document,
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let settings = ExportSettings {
                directory: root.to_string_lossy().into_owned(),
                format: "png".into(),
                quality: 92,
                target_kb: None,
                min_quality: None,
                size: "long-edge".into(),
                long_edge: 1580,
                width: None,
                height: None,
                no_upscale: false,
                metadata: "none".into(),
                include_gps: false,
                suffix: "-frame".into(),
                collision: "number".into(),
                png_compression: "fast".into(),
            };
            render_item(&item, &settings)
                .unwrap()
                .0
                .save(root.join("real_export.png"))
                .unwrap();
        }
    }

    #[test]
    fn mixed_run_width_does_not_accumulate_rounding() {
        for family in ["Cinzel", "Allura", "Space Mono"] {
            let text = "A1".repeat(20);
            let canvas = render_text_test(family, &text, 32.0, 1.0);
            let mut reference = RgbaImage::new(canvas.width(), canvas.height());
            let font = load_font(family, 400, &mut HashMap::new()).unwrap();
            draw_text_mut(
                &mut reference,
                Rgba([0, 0, 0, 255]),
                20,
                20,
                css_font_scale(&font, 32.0),
                &font,
                &text,
            );
            let ink_width = |image: &RgbaImage| {
                let xs: Vec<_> = image
                    .enumerate_pixels()
                    .filter(|(_, _, p)| p[3] > 32)
                    .map(|(x, _, _)| x)
                    .collect();
                xs.iter().max().unwrap() - xs.iter().min().unwrap() + 1
            };
            assert!(
                ink_width(&canvas).abs_diff(ink_width(&reference)) <= 2,
                "{family}: exported width {}, unsegmented width {}",
                ink_width(&canvas),
                ink_width(&reference)
            );
        }
    }

    #[test]
    fn faint_runs_remain_visible_in_small_exports() {
        for (text, size) in [(".", 8.0), ("i", 3.0)] {
            for scale in [1.0, 0.5] {
                let canvas = render_text_test("Allura", text, size / scale, scale);
                assert!(
                    canvas.pixels().any(|p| p[3] > 0),
                    "{text:?} at {size}px / scale {scale} disappeared"
                );
            }
        }
    }

    fn render_text_test(family: &str, text: &str, size: f32, scale: f32) -> RgbaImage {
        let mut document = test_document();
        document.frame.padding_x = 0.0;
        document.frame.padding_y = 0.0;
        document.regions.bottom.extra = 0.0;
        let mut layer = test_layer("custom");
        layer.custom_value = text.into();
        layer.region = "canvas".into();
        layer.font_family = family.into();
        layer.font_size = size;
        layer.font_weight = 400;
        document.layers.push(layer);
        let geometry = calculate_geometry(1200, 400, &document);
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: String::new(),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut canvas = RgbaImage::new(
            (geometry.width * scale) as u32,
            (geometry.height * scale) as u32,
        );
        draw_layers(
            &mut canvas,
            &item,
            &ExifSnapshot::default(),
            &geometry,
            scale,
            &mut HashMap::new(),
        )
        .unwrap();
        canvas
    }

    #[test]
    fn chinese_fallback_ink_stays_centered_when_the_primary_font_changes() {
        let mut cache = HashMap::new();
        for family in [
            "Allura",
            "Cinzel",
            "Sacramento",
            "Cormorant Garamond",
            "Long Cang",
            "Space Mono",
        ] {
            for rotation in [0, 90, -90] {
                let mut document = test_document();
                document.frame.padding_x = 0.0;
                document.frame.padding_y = 0.0;
                document.regions.bottom.extra = 0.0;
                let mut layer = test_layer("custom");
                layer.custom_value = "名字".into();
                layer.region = "canvas".into();
                layer.font_family = family.into();
                layer.font_size = 80.0;
                layer.font_weight = 400;
                layer.rotation = rotation;
                document.layers.push(layer);
                let geometry = calculate_geometry(600, 400, &document);
                let item = ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: String::new(),
                    document,
                    overrides: HashMap::new(),
                    output_suffix: None,
                    crop: None,
                };
                let mut canvas = RgbaImage::new(geometry.width as u32, geometry.height as u32);
                draw_layers(
                    &mut canvas,
                    &item,
                    &ExifSnapshot::default(),
                    &geometry,
                    1.0,
                    &mut cache,
                )
                .unwrap();
                let (mut low, mut high) = (u32::MAX, 0);
                for (x, y, _) in canvas
                    .enumerate_pixels()
                    .filter(|(_, _, pixel)| pixel[3] > 32)
                {
                    let coordinate = if rotation == 0 { y } else { x };
                    low = low.min(coordinate);
                    high = high.max(coordinate);
                }
                assert_ne!(low, u32::MAX);
                let expected = if rotation == 0 {
                    geometry.height / 2.0
                } else {
                    geometry.width / 2.0
                };
                let center = (low + high + 1) as f32 / 2.0;
                assert!(
                    (center - expected).abs() <= 1.0,
                    "{family} rotation {rotation}: ink center {center}, expected {expected}"
                );
            }
        }
    }

    #[test]
    fn offline_text_fallback_covers_chinese_and_symbols_and_rejects_missing_glyphs() {
        let mut cache = HashMap::new();
        let primary = load_font("Allura", 400, &mut cache).unwrap();
        let (faces, runs) = font_runs("映框　® 50mm", primary, "Allura", 400, &mut cache).unwrap();
        assert!(faces.len() > 1);
        for (text, index) in runs {
            for c in text.chars().filter(|c| !c.is_ascii_whitespace()) {
                assert_ne!(faces[index].glyph_id(c).0, 0, "missing {c}");
            }
        }
        let primary = load_font("Long Cang", 400, &mut cache).unwrap();
        assert!(
            font_runs("體", primary, "Long Cang", 400, &mut cache)
                .unwrap_err()
                .contains("请离线导入")
        );
    }

    #[test]
    fn subset_glyphs_are_checked_before_saving_a_photo() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::new(600, 400).save(&input).unwrap();
        let mut document = test_document();
        document.layers.push(test_layer("custom"));
        let mut request = ExportRequest {
            settings: test_settings(root.path()),
            items: vec![ExportItem {
                source_revision: None,
                path: input.to_string_lossy().into_owned(),
                document,
                overrides: HashMap::new(),
                contact_sheet: None,
                output_suffix: None,
                crop: None,
            }],
            assets: HashMap::new(),
        };
        for family in [
            "Noto Serif SC",
            "Noto Sans SC",
            "Roboto Condensed",
            "Instrument Serif",
        ] {
            let layer = &mut request.items[0].document.layers[0];
            layer.font_family = family.into();
            layer.custom_value = "摄影师 林祎 · 婺源 1/60s".into();
            assert!(preflight_export_sync(&request).ready, "{family}");
            request.items[0].document.layers[0].custom_value = "摄影师 龘".into();
            let report = preflight_export_sync(&request);
            assert!(
                !report.ready && report.errors.iter().any(|s| s.contains('龘')),
                "{family}"
            );
        }
    }

    #[test]
    fn missing_glyph_is_reported_before_export_instead_of_writing_to_fu() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::new(24, 16).save(&input).unwrap();
        let mut document = test_document();
        let mut layer = test_layer("custom");
        layer.custom_value = "體".into();
        layer.font_family = "Long Cang".into();
        document.layers.push(layer);
        let request = ExportRequest {
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document,
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            settings: test_settings(root.path()),
            assets: HashMap::new(),
        };
        let result = preflight_export_sync(&request);
        assert!(!result.ready);
        assert!(result.errors.iter().any(|error| error.contains("字符“體”")));
        assert!(
            render_item(&request.items[0], &request.settings)
                .unwrap_err()
                .contains("字符“體”")
        );
    }

    #[test]
    fn missing_imported_font_is_reported_before_export() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::new(24, 16).save(&input).unwrap();
        let mut document = test_document();
        let mut layer = test_layer("custom");
        layer.custom_value = "映框 50mm".into();
        layer.font_family = format!("YingkuangFont{}, Noto Sans SC, sans-serif", "0".repeat(64));
        document.layers.push(layer);
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let request = ExportRequest {
            items: vec![item.clone()],
            settings: test_settings(root.path()),
            assets: HashMap::new(),
        };
        let preflight = preflight_export_sync(&request);
        assert!(!preflight.ready);
        assert!(preflight.errors.iter().any(|error| error.contains("字体")));
        assert!(
            render_item(&item, &request.settings)
                .unwrap_err()
                .contains("字体")
        );
        assert!(!root.path().join("photo-frame.jpg").exists());
    }

    #[test]
    fn preflight_rechecks_actual_ink_at_output_resolution() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("line.png");
        RgbaImage::new(1920, 1280).save(&path).unwrap();
        let disabled = serde_json::json!({"enabled":false,"extra":0});
        let layer = |id: &str, text: &str, x: f64, y: f64, weight: u16| {
            serde_json::json!({
                "id":id, "name":id, "source":"custom", "customValue":text, "region":"bottom",
                "x":x,"y":y,"fontSize":50,"fontWeight":weight,"fontFamily":"Inter, Noto Sans SC, sans-serif",
                "color":"#202522","opacity":1,"rotation":0,"visible":true
            })
        };
        // A pair that clears WebKit by a fraction of a pixel but shares
        // five native pixels once both baselines are rounded.
        let mut item:ExportItem=serde_json::from_value(serde_json::json!({
            "path":path,"overrides":{},"document":{
                "version":1,"frame":{"type":"solid","color":"#ffffff","blur":42,"brightness":85,
                    "paddingX":3.4,"paddingY":3.4,"radius":0,"shadow":0},
                "regions":{"top":disabled,"bottom":{"enabled":true,"extra":8.6},"left":disabled,"right":disabled},
                "layers":[layer("shutter","1/60s",0.8061479840959821,0.367,600),
                          layer("time","16:38",0.7953712461250169,0.7,400)],
                "inkPairs":[["shutter","time"]]
            }
        })).unwrap();
        let mut settings = test_settings(root.path());
        settings.size = "original".into();
        let check = |item: &ExportItem| {
            preflight_export_sync(&ExportRequest {
                items: vec![item.clone()],
                settings: settings.clone(),
                assets: HashMap::new(),
            })
        };
        let blocked = check(&item);
        assert!(
            !blocked.ready
                && blocked
                    .errors
                    .iter()
                    .any(|e| e.contains("shutter") && e.contains("time") && e.contains("重叠")),
            "{:?}",
            blocked.errors
        );
        assert!(render_item(&item, &settings).is_err());
        item.document.layers[1].visible = false;
        assert!(check(&item).ready);
        item.document.layers[1].visible = true;
        item.document.layers[1].y = 0.8;
        item.document.layers[1].line_height = Some(1.5);
        assert!(check(&item).ready);
        assert!(render_item(&item, &settings).is_ok());
    }

    #[test]
    fn pasted_horizontal_whitespace_prints_like_spaces_at_every_tracking() {
        for spacing in [0., 0.1] {
            let mut layer = test_layer("custom");
            layer.letter_spacing = Some(spacing);
            layer.font_weight = 700;
            let mut fonts = HashMap::new();
            let mut render = |text| {
                let font = load_font(&layer.font_family, 700, &mut fonts).unwrap();
                typography::render(&layer, text, font, 64., Rgba([0, 0, 0, 255]), &mut fonts)
                    .unwrap()
            };
            let expected = render("A B");
            for value in ["A\tB", "A\u{b}B", "A\u{c}B"] {
                assert!(
                    render(value) == expected,
                    "unexpected glyph for {value:?} at {spacing}"
                );
            }
        }
    }

    #[test]
    fn grid_preflight_rejects_ink_intersections_at_the_cell_resolution() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("source.png");
        RgbaImage::new(600, 400).save(&path).unwrap();
        let mut document = test_document();
        document.frame.padding_x = 0.;
        document.frame.padding_y = 0.;
        document.regions.bottom.enabled = false;
        document.ink_pairs.push(["a".into(), "b".into()]);
        for (id, x) in [("a", 0.39), ("b", 0.61)] {
            let mut l = test_layer("custom");
            l.region = "canvas".into();
            l.id = id.into();
            l.name = id.into();
            l.font_family = "Space Mono".into();
            l.font_size = 8.;
            l.font_weight = 700;
            l.custom_value = "W".repeat(32);
            l.x = x;
            document.layers.push(l);
        }
        let child = ExportItem {
            path: path.to_string_lossy().into_owned(),
            document,
            source_revision: None,
            contact_sheet: None,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut settings = test_settings(root.path());
        settings.size = "original".into();
        let check = |item: ExportItem| {
            preflight_export_sync(&ExportRequest {
                items: vec![item],
                settings: settings.clone(),
                assets: HashMap::new(),
            })
        };
        assert!(check(child.clone()).ready);
        let mut page = child.clone();
        page.document = test_document();
        page.contact_sheet=Some(contact_sheet::ContactSheet{
            layout:serde_json::from_value(serde_json::json!({"columns":2,"rows":2,"width":128,"height":128,"margin":0,"gap":0,"useTemplate":true,"caption":false,"background":"#ffffff"})).unwrap(),
            items:vec![child],start_index:0});
        assert!(render_item(&page, &settings).unwrap_err().contains("重叠"));
        let report = check(page);
        assert!(
            !report.ready && report.errors.iter().any(|s| s.contains("重叠")),
            "missed cell conflict: {:?}",
            report.errors
        );
    }

    #[test]
    fn scaled_sheet_preview_does_not_reapply_the_physical_minimum_to_a_checked_cell() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("photo.png");
        RgbaImage::new(100, 100).save(&path).unwrap();
        let mut document = test_document();
        document.frame.padding_x = 0.;
        document.frame.padding_y = 0.;
        document.regions.bottom.enabled = false;
        let empty = ExportItem {
            path: path.to_string_lossy().into_owned(),
            document: document.clone(),
            source_revision: None,
            contact_sheet: None,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut cells = vec![empty.clone(); 12];
        for (id, kind, w, h, x) in [("dot", "dot", 2, 2, 0.5), ("bar", "line", 1, 20, 0.502)] {
            let mut layer = test_layer("shape");
            layer.id = id.into();
            layer.name = id.into();
            layer.region = "canvas".into();
            layer.x = x;
            layer.shape_options = Some(
                serde_json::from_value(serde_json::json!({"kind":kind,"width":w,"height":h}))
                    .unwrap(),
            );
            cells[0].document.layers.push(layer);
        }
        cells[0]
            .document
            .ink_pairs
            .push(["dot".into(), "bar".into()]);
        let slots: Vec<_> = (0..12)
            .map(|i| {
                serde_json::json!({"left":i*1000,"top":0,"width":1000,"height":1000,
            "x":0.5,"y":0.5,"zoom":1,"fit":"contain"})
            })
            .collect();
        let mut page = empty;
        page.contact_sheet = Some(contact_sheet::ContactSheet {
            layout: serde_json::from_value(
                serde_json::json!({"columns":1,"rows":1,"width":12000,"height":1000,
                "margin":0,"gap":0,"caption":false,"background":"#ffffff","useTemplate":true,
                "sourceLayout":"horizontal","cells":slots}),
            )
            .unwrap(),
            items: cells,
            start_index: 0,
        });
        let mut renderer = ExportRenderer::default();
        assert_eq!(
            contact_sheet::preflight(&page, &mut renderer.fonts).unwrap(),
            (12000, 1000)
        );
        let result =
            contact_sheet::preview(&page, &test_settings(root.path()), &mut renderer).unwrap();
        assert_eq!(result.width(), 4096);
        let mut conflict = page.clone();
        conflict.contact_sheet.as_mut().unwrap().items[0]
            .document
            .layers[1]
            .x = 0.5;
        assert!(
            contact_sheet::preflight(&conflict, &mut renderer.fonts)
                .unwrap_err()
                .contains("重叠")
        );
    }

    #[test]
    fn fractional_dot_center_survives_bitmap_placement_and_rotation() {
        let mut document = test_document();
        document.regions.bottom.enabled = false;
        document.frame.padding_x = 0.;
        document.frame.padding_y = 0.;
        let geometry = calculate_geometry(1000, 1000, &document);
        let mut layer = test_layer("shape");
        layer.x = 0.50004;
        layer.y = 0.49996;
        layer.region = "canvas".into();
        layer.shape_options = Some(
            serde_json::from_value(serde_json::json!({"kind":"dot","width":4.5,"height":4.5}))
                .unwrap(),
        );
        document.layers.push(layer);
        let mut item = ExportItem {
            path: String::new(),
            document,
            source_revision: None,
            contact_sheet: None,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        for rotation in [0, 90, -90] {
            item.document.layers[0].rotation = rotation;
            let mut image = RgbaImage::new(1000, 1000);
            draw_layers(
                &mut image,
                &item,
                &ExifSnapshot::default(),
                &geometry,
                1.,
                &mut HashMap::new(),
            )
            .unwrap();
            let (mut x, mut y, mut total) = (0., 0., 0.);
            for (i, j, p) in image.enumerate_pixels() {
                let a = f64::from(p[3]);
                x += (f64::from(i) + 0.5) * a;
                y += (f64::from(j) + 0.5) * a;
                total += a;
            }
            assert!(
                (x / total - 500.04).abs() < 0.1 && (y / total - 499.96).abs() < 0.1,
                "center {},{}",
                x / total,
                y / total
            );
        }
    }

    fn test_document() -> EditorDocument {
        EditorDocument {
            version: 1,
            ink_pairs: Vec::new(),
            frame: FrameSettings {
                frame_type: "solid".to_owned(),
                color: "#ffffff".to_owned(),
                blur: 0.0,
                brightness: 100.0,
                padding_x: 4.0,
                padding_y: 4.0,
                radius: 0.0,
                shadow: 0.0,
                mount_width: 0.0,
                canvas_ratio: None,
                photo_border_width: None,
                photo_border_color: None,
            },
            regions: Regions {
                top: RegionSettings {
                    enabled: false,
                    extra: 0.0,
                },
                bottom: RegionSettings {
                    enabled: true,
                    extra: 13.0,
                },
                left: RegionSettings {
                    enabled: false,
                    extra: 0.0,
                },
                right: RegionSettings {
                    enabled: false,
                    extra: 0.0,
                },
            },
            layers: Vec::new(),
        }
    }

    fn test_layer(source: &str) -> WatermarkLayer {
        WatermarkLayer {
            name: source.to_owned(),
            source: source.to_owned(),
            custom_value: String::new(),
            region: "bottom".to_owned(),
            x: 0.5,
            y: 0.5,
            font_family: "Inter, Noto Sans SC, sans-serif".to_owned(),
            font_size: 24.0,
            font_weight: 500,
            color: "#202522".to_owned(),
            opacity: 1.0,
            rotation: 0,
            visible: true,
            letter_spacing: None,
            line_height: None,
            text_align: None,
            shape_options: None,
            palette_options: None,
            mark_options: None,
            id: String::new(),
            brand_options: None,
        }
    }

    fn test_signature_image() -> RgbaImage {
        RgbaImage::from_fn(80, 32, |x, y| {
            if (8..72).contains(&x) && (8..24).contains(&y) {
                Rgba([40, 80, 160, 200])
            } else {
                Rgba([0, 0, 0, 0])
            }
        })
    }

    fn signature_data_url(image: &RgbaImage) -> String {
        let mut bytes = Vec::new();
        PngEncoder::new(&mut bytes)
            .write_image(
                image.as_raw(),
                image.width(),
                image.height(),
                image::ExtendedColorType::Rgba8,
            )
            .unwrap();
        format!("data:image/png;base64,{}", BASE64_STANDARD.encode(bytes))
    }

    #[test]
    fn device_font_covers_actual_model_text() {
        let mut fonts = HashMap::new();
        let font = load_font("Outfit", 500, &mut fonts).unwrap();
        font_runs("Camera α7S II", font, "Outfit", 500, &mut fonts).unwrap();
    }

    #[test]
    fn svg_and_local_marks_use_export_scale_and_independent_layers() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 1"><rect width="4" height="1" fill="#00ff00"/></svg>"##;
        let source = format!("data:image/svg+xml;base64,{}", BASE64_STANDARD.encode(svg));
        let mut mark = test_layer("brandMark");
        mark.id = "device".into();
        mark.opacity = 0.5;
        let overrides = HashMap::from([
            ("brandMark:device".into(), source.clone()),
            (
                "signatureImage".into(),
                signature_data_url(&test_signature_image()),
            ),
        ]);
        assert_eq!(marks::image_for_layer(&mark, &overrides).unwrap(), source);
        let image = marks::render(&source, &mark, 4.0, Some("#123456")).unwrap();
        assert_eq!(image.dimensions(), (480, 120));
        assert_eq!(image.get_pixel(16, 16).0, [18, 52, 86, 128]);
        mark.brand_options = Some(serde_json::from_str(r#"{"round":true,"width":8.0}"#).unwrap());
        let image = marks::render(&source, &mark, 1.0, None).unwrap();
        assert_eq!(image.dimensions(), (80, 80));
        assert_eq!(image.get_pixel(0, 0)[3], 0);
        let signature = test_layer("signatureImage");
        assert_ne!(
            marks::image_for_layer(&signature, &overrides).unwrap(),
            source
        );
        let wide = marks::render(&source, &signature, 10., None).unwrap();
        assert_eq!(wide.dimensions(), (2400, 600));
        assert_eq!(wide.get_pixel(1300, 300).0, [0, 255, 0, 255]);
    }

    #[test]
    #[ignore = "Local proof of previously frozen template export requests"]
    fn local_watermark_proof() {
        let root = std::path::PathBuf::from(std::env::var_os("YINGKUANG_PROOF_DIR").unwrap());
        let items: Vec<ExportItem> =
            serde_json::from_slice(&fs::read(root.join("requests.json")).unwrap()).unwrap();
        assert!(!items.is_empty());
        let settings = test_settings(&root);
        for (idx, item) in items.iter().enumerate() {
            let (photo, _, _) =
                render_item(item, &settings).unwrap_or_else(|e| panic!("proof {}: {e}", idx + 1));
            photo
                .save(root.join(format!("proof-{:03}.png", idx + 1)))
                .unwrap();
        }
    }

    #[test]
    fn png_signature_preserves_alpha_center_rotation_and_requires_no_font() {
        let mut document = test_document();
        let mut layer = test_layer("signatureImage");
        layer.region = "canvas".into();
        layer.font_size = 20.0;
        layer.opacity = 0.5;
        layer.font_family = "MissingFont".into();
        document.layers.push(layer);
        let geometry = calculate_geometry(600, 400, &document);
        let source = signature_data_url(&test_signature_image());
        for rotation in [-90, 0, 90] {
            document.layers[0].rotation = rotation;
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: String::new(),
                document: document.clone(),
                overrides: HashMap::from([("signatureImage".into(), source.clone())]),
                output_suffix: None,
                crop: None,
            };
            let mut canvas = RgbaImage::new(geometry.width as u32, geometry.height as u32);
            let mut fonts = HashMap::new();
            draw_layers(
                &mut canvas,
                &item,
                &ExifSnapshot::default(),
                &geometry,
                1.0,
                &mut fonts,
            )
            .unwrap();
            assert!(fonts.is_empty());
            let center = canvas.get_pixel(
                (geometry.width / 2.0) as u32,
                (geometry.height / 2.0) as u32,
            );
            assert_eq!(center.0, [40, 80, 160, 100]);
            assert_eq!(canvas.get_pixel(0, 0)[3], 0);
            let ink: Vec<_> = canvas
                .enumerate_pixels()
                .filter(|(_, _, pixel)| pixel[3] > 0)
                .map(|(x, y, _)| (x, y))
                .collect();
            let width = ink.iter().map(|point| point.0).max().unwrap()
                - ink.iter().map(|point| point.0).min().unwrap();
            let height = ink.iter().map(|point| point.1).max().unwrap()
                - ink.iter().map(|point| point.1).min().unwrap();
            assert_eq!(width > height, rotation == 0);
        }
        assert!(decode_signature("data:image/png;base64,AAAA").is_err());
        assert!(decode_signature("https://example.invalid/signature.png").is_err());
        assert!(decode_signature(&signature_data_url(&RgbaImage::new(2049, 1))).is_err());
    }

    #[test]
    fn profile_preflight_rejects_missing_fields_and_accepts_frozen_signature_data() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::new(600, 400).save(&input).unwrap();
        let mut document = test_document();
        document.layers = vec![test_layer("profileName"), test_layer("signatureImage")];
        document.layers[1].font_family = "MissingFont".into();
        let mut request = ExportRequest {
            settings: test_settings(root.path()),
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document,
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            assets: HashMap::new(),
        };
        assert!(!preflight_export_sync(&request).ready);
        request.items[0].overrides = HashMap::from([
            ("profileName".into(), "Ada 123".into()),
            (
                "signatureImage".into(),
                signature_data_url(&test_signature_image()),
            ),
        ]);
        let report = preflight_export_sync(&request);
        assert!(report.ready, "{:?}", report.errors);
        assert!(render_item(&request.items[0], &request.settings).is_ok());
        request.items[0]
            .overrides
            .insert("signatureImage".into(), "data:image/png;base64,AAAA".into());
        assert!(!preflight_export_sync(&request).ready);
        assert!(render_item(&request.items[0], &request.settings).is_err());
    }

    pub(super) fn test_settings(directory: &Path) -> ExportSettings {
        ExportSettings {
            directory: directory.to_string_lossy().into_owned(),
            format: "jpeg".to_owned(),
            quality: 92,
            target_kb: None,
            min_quality: None,
            size: "long-edge".to_owned(),
            long_edge: 1200,
            width: None,
            height: None,
            no_upscale: false,
            metadata: "none".to_owned(),
            include_gps: false,
            suffix: "-frame".to_owned(),
            collision: "number".to_owned(),
            png_compression: "standard".to_owned(),
        }
    }

    #[test]
    fn a_changed_original_stops_preflight_preview_and_retry_but_not_other_queued_photos() {
        let root = tempfile::tempdir().unwrap();
        let path = crate::test_fixtures::jpeg_with_exif(root.path());
        let unchanged = root.path().join("other.jpg");
        fs::copy(&path, &unchanged).unwrap();
        let before = fs::metadata(&path).unwrap().modified().unwrap();
        let source = crate::inspect_image_uncached(path.clone()).unwrap();
        let item = ExportItem {
            path: source.path.clone(),
            source_revision: Some(source.source_revision),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
            contact_sheet: None,
        };
        let settings = test_settings(root.path());
        let mut request = ExportRequest {
            items: vec![item.clone()],
            settings: settings.clone(),
            assets: HashMap::new(),
        };
        request.check_revisions().unwrap();
        request.items[0].source_revision = None;
        assert!(request.check_revisions().is_err());
        request.items[0] = item.clone();
        assert!(preflight_export_sync(&request).ready);
        let mut bytes = fs::read(&path).unwrap();
        let field = b"FixtureCamera";
        let offset = bytes
            .windows(field.len())
            .position(|part| part == field)
            .unwrap();
        bytes[offset..offset + field.len()].copy_from_slice(b"ChangedCamera");
        fs::write(&path, &bytes).unwrap();
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(before)
            .unwrap();
        let check = preflight_export_sync(&request);
        assert!(!check.ready);
        assert_eq!(check.changed_sources, std::slice::from_ref(&source.path));
        assert!(
            compression_preview(request)
                .err()
                .unwrap()
                .contains(original::CHANGED)
        );
        let batch = ExportRequest {
            items: vec![
                item.clone(),
                ExportItem {
                    path: unchanged.to_string_lossy().into_owned(),
                    ..item.clone()
                },
            ],
            settings: settings.clone(),
            assets: HashMap::new(),
        };
        let summary = run_export_with_progress(batch, &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!((summary.failed, summary.succeeded), (1, 1));
        assert_eq!(summary.failures[0].path, source.path);
        assert!(summary.failures[0].reason.contains(original::CHANGED));
        assert!(export_one(&item, &settings).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
        assert!(fs::read_dir(root.path()).unwrap().flatten().all(|entry| {
            !entry
                .file_name()
                .to_string_lossy()
                .starts_with(".yingkuang-part-")
        }));
    }

    #[test]
    fn collage_feature_uses_each_explicit_cell_and_retains_the_grid_limits() {
        let root = tempfile::tempdir().unwrap();
        let mut sources = Vec::new();
        for (i, color) in [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]]
            .into_iter()
            .enumerate()
        {
            let path = root.path().join(format!("feature-{i}.png"));
            RgbaImage::from_pixel(240, 160, Rgba(color))
                .save(&path)
                .unwrap();
            sources.push(ExportItem {
                path: path.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                source_revision: None,
                output_suffix: None,
                crop: None,
                contact_sheet: None,
            });
        }
        // The first photo spans the lead area. The other two fill one narrow
        // column on the right and one short row at the bottom.
        let cell = |left: u32, top: u32, width: u32, height: u32| {
            serde_json::json!({
                "left":left,"top":top,"width":width,"height":height,"x":0.5,"y":0.5,"zoom":1,"fit":"cover"
            })
        };
        let mut layout = serde_json::json!({
            "columns":1,"rows":1,"width":600,"height":400,"margin":0,"gap":0,
            "useTemplate":false,"caption":false,"background":"#ffffff",
            "cells":[cell(0,0,372,248),cell(372,0,228,248),cell(0,248,600,152)]
        });
        let mut sheet = contact_sheet::ContactSheet {
            layout: serde_json::from_value(layout.clone()).unwrap(),
            items: sources.clone(),
            start_index: 0,
        };
        let item = ExportItem {
            contact_sheet: Some(sheet.clone()),
            ..sources[0].clone()
        };
        assert_eq!(
            contact_sheet::preflight(&item, &mut HashMap::new()).unwrap(),
            (600, 400)
        );
        let image = render_item(&item, &test_settings(root.path())).unwrap().0;
        assert_eq!(image.get_pixel(160, 100).0, [255, 0, 0, 255]);
        assert_eq!(image.get_pixel(450, 100).0, [0, 255, 0, 255]);
        assert_eq!(image.get_pixel(300, 300).0, [0, 0, 255, 255]);
        layout["cells"][1]["left"] = 371.into();
        sheet.layout = serde_json::from_value(layout.clone()).unwrap();
        assert!(contact_sheet::validate(&sheet).is_err());
        layout["cells"] = serde_json::json!([]);
        sheet.layout = serde_json::from_value(layout.clone()).unwrap();
        assert!(contact_sheet::validate(&sheet).is_err());
        layout["width"] = 3700.into();
        layout["cells"] = (0..37).map(|i| cell(i * 100, 0, 100, 400)).collect();
        sheet.layout = serde_json::from_value(layout).unwrap();
        sheet.items = vec![sources[0].clone(); 37];
        assert!(contact_sheet::validate(&sheet).is_err());
    }

    #[test]
    fn collage_crops_each_source_before_composing_and_draws_page_marks_once() {
        let root = tempfile::tempdir().unwrap();
        let mut children = Vec::new();
        for index in 0..2 {
            let path = root.path().join(format!("tile-{index}.png"));
            RgbaImage::from_fn(1200, 400, |x, _| {
                Rgba(if x < 400 {
                    [255, 0, 0, 255]
                } else if x < 800 {
                    [0, 255, 0, 255]
                } else {
                    [0, 0, 255, 255]
                })
            })
            .save(&path)
            .unwrap();
            children.push(ExportItem {
                path: path.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                source_revision: None,
                output_suffix: None,
                crop: None,
                contact_sheet: None,
            });
        }
        let settings = ExportSettings {
            format: "png".to_owned(),
            size: "original".to_owned(),
            ..test_settings(root.path())
        };
        let layout = serde_json::json!({
          "width":800,"height":800,"rows":1,"columns":2,"margin":0,"gap":0,"background":"#ffffff",
          "caption":false,"useTemplate":false,"fit":"cover","overlay":true,
          "cells":[
            {"left":0,"top":0,"width":450,"height":800,"x":0,"y":0.5,"zoom":1,"fit":"cover"},
            {"left":450,"top":0,"width":350,"height":800,"x":1,"y":0.5,"zoom":2,"fit":"cover"}
          ]
        });
        let page = ExportItem {
            contact_sheet: Some(contact_sheet::ContactSheet {
                layout: serde_json::from_value(layout.clone()).unwrap(),
                items: children.clone(),
                start_index: 0,
            }),
            ..children[0].clone()
        };
        let before = fs::read(&page.path).unwrap();
        let mut adaptive = page.clone();
        let mut source_layout = layout.clone();
        source_layout["columns"] = 1.into();
        source_layout["sourceLayout"] = "horizontal".into();
        adaptive.contact_sheet.as_mut().unwrap().layout =
            serde_json::from_value(source_layout.clone()).unwrap();
        let pixels = render_item(&adaptive, &settings).unwrap().0;
        assert_eq!(pixels.get_pixel(435, 215).0, [255, 0, 0, 255]);
        assert_eq!(pixels.get_pixel(456, 215).0, [0, 0, 255, 255]);
        let mut wide = source_layout.clone();
        wide["width"] = 6000.into();
        wide["height"] = 1000.into();
        wide["caption"] = true.into();
        for i in 0..2 {
            wide["cells"][i]["left"] = (i * 3000).into();
            wide["cells"][i]["width"] = 3000.into();
            wide["cells"][i]["height"] = 1000.into();
        }
        adaptive.contact_sheet.as_mut().unwrap().layout = serde_json::from_value(wide).unwrap();
        let proof =
            contact_sheet::preview(&adaptive, &settings, &mut ExportRenderer::default()).unwrap();
        assert_eq!(proof.dimensions(), (4096, 683));
        assert_eq!(
            contact_sheet::preflight(&adaptive, &mut HashMap::new()).unwrap(),
            (6000, 1000)
        );
        for change in [
            serde_json::json!({"sourceLayout":"vertical"}),
            serde_json::json!({"gap":10}),
            serde_json::json!({"cells":[]}),
            serde_json::json!({"margin":1}),
            serde_json::json!({"width":30001}),
        ] {
            let mut broken = source_layout.clone();
            for (key, value) in change.as_object().unwrap() {
                broken[key] = value.clone();
            }
            let sheet = adaptive.contact_sheet.as_mut().unwrap();
            sheet.layout = serde_json::from_value(broken).unwrap();
            assert!(contact_sheet::validate(sheet).is_err());
        }
        let mut marked = page.clone();
        let mut label = test_layer("custom");
        label.region = "canvas".into();
        label.custom_value = "STUDIO".into();
        label.font_family = "Space Mono".into();
        label.font_size = 84.;
        label.color = "#ffffff".into();
        marked.document.layers.push(label);
        let output = render_item(&marked, &settings).unwrap().0;
        assert_eq!(output.get_pixel(435, 215).0, [255, 0, 0, 255]);
        assert_eq!(output.get_pixel(456, 215).0, [0, 0, 255, 255]);
        let whites: Vec<_> = output
            .enumerate_pixels()
            .filter(|(_, _, p)| p[1] > 180)
            .collect();
        assert!(whites.len() > 250);
        assert!(
            whites
                .iter()
                .all(|(x, y, _)| (230..570).contains(x) && (330..470).contains(y))
        );
        assert!(whites.iter().any(|(x, _, _)| *x > 450));
        let invalid = |patch: serde_json::Value| {
            let mut item = page.clone();
            let mut data = layout.clone();
            for (key, val) in patch.as_object().unwrap() {
                data["cells"][0][key] = val.clone();
            }
            item.contact_sheet.as_mut().unwrap().layout = serde_json::from_value(data).unwrap();
            render_item(&item, &settings).is_err()
        };
        for patch in [
            serde_json::json!({"width":451}),
            serde_json::json!({"x":-1}),
            serde_json::json!({"left":u32::MAX}),
            serde_json::json!({"zoom":5}),
        ] {
            assert!(invalid(patch));
        }
        let mut contained = page.clone();
        let mut data = layout.clone();
        data["cells"][0] = serde_json::json!({"left":0,"top":0,"width":450,"height":800,"x":0,"y":1,"zoom":0.5,"fit":"contain"});
        contained.contact_sheet.as_mut().unwrap().layout = serde_json::from_value(data).unwrap();
        let small = render_item(&contained, &settings).unwrap().0;
        assert_eq!(small.get_pixel(20, 730).0, [255, 0, 0, 255]);
        assert_eq!(small.get_pixel(20, 690).0, [255, 255, 255, 255]);
        assert_eq!(small.get_pixel(325, 765).0, [255, 255, 255, 255]);
        let mut invalid_mark = marked;
        invalid_mark.document.layers[0].x = 3.;
        assert!(
            !preflight_export_sync(&ExportRequest {
                items: vec![invalid_mark],
                settings,
                assets: HashMap::new(),
            })
            .ready
        );
        assert_eq!(before, fs::read(&page.path).unwrap());
    }

    #[test]
    fn contact_pages_preserve_cell_aspects_frames_order_captions_and_resume_units() {
        let root = tempfile::tempdir().unwrap();
        let mut children = Vec::new();
        for (index, (width, height, color)) in [
            (600, 400, [255, 0, 0, 255]),
            (400, 600, [0, 0, 255, 255]),
            (500, 500, [0, 255, 0, 255]),
        ]
        .into_iter()
        .enumerate()
        {
            let path = root.path().join(format!("名字-photo-{index}.png"));
            RgbaImage::from_pixel(width, height, Rgba(color))
                .save(&path)
                .unwrap();
            let mut document = test_document();
            document.frame.padding_x = 0.0;
            document.frame.padding_y = 0.0;
            for region in [
                &mut document.regions.top,
                &mut document.regions.bottom,
                &mut document.regions.left,
                &mut document.regions.right,
            ] {
                region.enabled = false;
            }
            if index == 0 {
                document.frame.padding_x = 10.0;
                document.frame.padding_y = 10.0;
                document.frame.color = "#000000".into();
            }
            children.push(ExportItem {
                source_revision: Some(
                    crate::inspect_image_uncached(path.clone())
                        .unwrap()
                        .source_revision,
                ),
                contact_sheet: None,
                path: path.to_string_lossy().into_owned(),
                document,
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            });
        }
        let originals: Vec<_> = children
            .iter()
            .map(|item| std::fs::read(&item.path).unwrap())
            .collect();
        let layout=serde_json::from_value(serde_json::json!({"columns":2,"rows":2,"width":800,"height":800,"margin":20,"gap":20,"background":"#ffffff","caption":false})).unwrap();
        let page = ExportItem {
            source_revision: None,
            contact_sheet: Some(contact_sheet::ContactSheet {
                layout,
                items: children.clone(),
                start_index: 0,
            }),
            output_suffix: Some("-contact-001".into()),
            ..children[0].clone()
        };
        let settings = ExportSettings {
            format: "png".into(),
            size: "original".into(),
            metadata: "supported".into(),
            include_gps: true,
            ..test_settings(root.path())
        };
        let report = preflight_export_sync(&ExportRequest {
            items: vec![page.clone()],
            settings: settings.clone(),
            assets: HashMap::new(),
        });
        assert!(report.ready, "{:?}", report.errors);
        assert_eq!(report.estimated_pixels, 640000);
        assert_eq!((report.largest_width, report.largest_height), (800, 800));
        let mut changed = page.clone();
        changed.contact_sheet.as_mut().unwrap().items[1].source_revision = Some("older".into());
        assert!(
            !preflight_export_sync(&ExportRequest {
                items: vec![changed.clone()],
                settings: settings.clone(),
                assets: HashMap::new(),
            })
            .ready
        );
        assert!(
            render_item(&changed, &settings)
                .err()
                .unwrap()
                .contains(original::CHANGED)
        );
        let output = export_one(&page, &settings).unwrap().unwrap().0;
        let image = image::open(&output).unwrap().to_rgba8();
        assert_eq!(image.dimensions(), (800, 800));
        for (x, y, color) in [
            (205, 205, [255, 0, 0, 255]),
            (595, 205, [0, 0, 255, 255]),
            (205, 595, [0, 255, 0, 255]),
            (595, 595, [255, 255, 255, 255]),
            (30, 90, [0, 0, 0, 255]),
        ] {
            assert_eq!(image.get_pixel(x, y).0, color, "{x},{y}");
        }
        let mut bounds = (800_u32, 800_u32, 0_u32, 0_u32);
        for (x, y, pixel) in image.enumerate_pixels() {
            if pixel[0] > 250 && pixel[1] < 5 && pixel[2] < 5 {
                bounds.0 = bounds.0.min(x);
                bounds.1 = bounds.1.min(y);
                bounds.2 = bounds.2.max(x);
                bounds.3 = bounds.3.max(y);
            }
        }
        assert!(
            ((bounds.2 - bounds.0 + 1) as f32 - (bounds.3 - bounds.1 + 1) as f32 * 1.5).abs() < 3.0
        );
        let mut filled = page.clone();
        filled.contact_sheet.as_mut().unwrap().layout = serde_json::from_value(serde_json::json!({"columns":2,"rows":2,"width":800,"height":800,"margin":20,"gap":20,"background":"#ffffff","caption":false,"useTemplate":false,"fit":"cover"})).unwrap();
        let filled_image = render_item(&filled, &settings).unwrap().0;
        for (left, top, color) in [
            (20, 20, [255, 0, 0, 255]),
            (410, 20, [0, 0, 255, 255]),
            (20, 410, [0, 255, 0, 255]),
        ] {
            for (dx, dy) in [(0, 0), (369, 0), (0, 369), (369, 369)] {
                assert_eq!(filled_image.get_pixel(left + dx, top + dy).0, color);
            }
        }
        assert_eq!(filled_image.get_pixel(400, 205).0, [255, 255, 255, 255]);
        let mut contained = filled.clone();
        contained.contact_sheet.as_mut().unwrap().layout = serde_json::from_value(serde_json::json!({"columns":2,"rows":2,"width":800,"height":800,"margin":20,"gap":20,"background":"#ffffff","caption":false,"useTemplate":false,"fit":"contain"})).unwrap();
        let contained_image = render_item(&contained, &settings).unwrap().0;
        assert_eq!(contained_image.get_pixel(20, 20).0, [255, 255, 255, 255]);
        assert_eq!(contained_image.get_pixel(20, 205).0, [255, 0, 0, 255]);
        // A pre-existing rotated crop remains the boundary of the additional center crop.
        let bands = root.path().join("bands.png");
        RgbaImage::from_fn(900, 300, |x, _| {
            Rgba(if x < 300 {
                [255, 0, 0, 255]
            } else if x < 600 {
                [0, 255, 0, 255]
            } else {
                [0, 0, 255, 255]
            })
        })
        .save(&bands)
        .unwrap();
        let child = &mut filled.contact_sheet.as_mut().unwrap().items[0];
        child.path = bands.to_string_lossy().into_owned();
        child.source_revision = Some(
            crate::inspect_image_uncached(bands)
                .unwrap()
                .source_revision,
        );
        child.crop = Some(PhotoCrop {
            x: 0.0,
            y: 0.5,
            width: 1.0,
            height: 0.5,
            rotation: 90.0,
        });
        let cropped_image = render_item(&filled, &settings).unwrap().0;
        assert_eq!(cropped_image.get_pixel(205, 30).0, [0, 255, 0, 255]);
        assert_eq!(cropped_image.get_pixel(205, 205).0, [0, 0, 255, 255]);
        assert_eq!(
            filled.contact_sheet.as_ref().unwrap().items[0]
                .crop
                .as_ref()
                .unwrap()
                .height,
            0.5
        );
        assert!(serde_json::from_value::<contact_sheet::Layout>(serde_json::json!({"columns":2,"rows":2,"width":800,"height":800,"margin":20,"gap":20,"background":"#ffffff","caption":false,"fit":"stretch"})).is_err());
        let mut captioned = page.clone();
        let caption_layout=serde_json::from_value(serde_json::json!({"columns":2,"rows":2,"width":800,"height":800,"margin":20,"gap":20,"background":"#ffffff","caption":true})).unwrap();
        captioned.contact_sheet.as_mut().unwrap().layout = caption_layout;
        let captioned_image = render_item(&captioned, &settings).unwrap().0;
        let caption_pixels = captioned_image
            .enumerate_pixels()
            .filter(|(_, y, pixel)| {
                *y >= 365 && *y < 390 && pixel[0] < 180 && pixel[1] < 180 && pixel[2] < 180
            })
            .count();
        assert!(caption_pixels > 20);
        let mut missing = page.clone();
        missing.contact_sheet.as_mut().unwrap().items[1].path = "missing.png".into();
        assert!(
            !preflight_export_sync(&ExportRequest {
                items: vec![missing],
                settings: settings.clone(),
                assets: HashMap::new(),
            })
            .ready
        );
        let mut second = page.clone();
        second.path = children[2].path.clone();
        second.output_suffix = Some("-contact-002".into());
        second.contact_sheet.as_mut().unwrap().items = vec![children[2].clone()];
        let cancel = AtomicBool::new(false);
        let summary = run_export_with_progress(
            ExportRequest {
                items: vec![page, second],
                settings,
                assets: HashMap::new(),
            },
            &cancel,
            |event| {
                if event.stage == "completed-item" {
                    cancel.store(true, Ordering::SeqCst);
                }
            },
        )
        .unwrap();
        assert_eq!(summary.succeeded, 1);
        assert!(summary.cancelled);
        assert_eq!(summary.total, 2);
        for (index, source) in children.iter().enumerate() {
            assert_eq!(std::fs::read(&source.path).unwrap(), originals[index]);
        }
    }

    #[test]
    fn target_jpeg_includes_metadata_and_profile_and_matches_readonly_preview() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("noise.png");
        let mut seed = 1_u32;
        RgbaImage::from_fn(600, 400, |_, _| {
            let mut channels = [0_u8; 4];
            for value in channels.iter_mut().take(3) {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                *value = (seed >> 24) as u8;
            }
            channels[3] = 255;
            Rgba(channels)
        })
        .save(&input)
        .unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            format: "jpeg".into(),
            size: "original".into(),
            quality: 95,
            target_kb: Some(48),
            min_quality: Some(5),
            ..test_settings(root.path())
        };
        let preview = compression_preview(ExportRequest {
            items: vec![item.clone()],
            settings: settings.clone(),
            assets: HashMap::new(),
        })
        .unwrap();
        assert!(preview.bytes <= 48 * 1024);
        assert!((5..95).contains(&preview.quality));
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
        let output = export_one(&item, &settings).unwrap().unwrap().0;
        assert_eq!(
            std::fs::metadata(&output).unwrap().len() as usize,
            preview.bytes
        );
        let decoded = image::open(&output).unwrap();
        assert_eq!(
            (decoded.width(), decoded.height()),
            (preview.width, preview.height)
        );
        let mut decoder = ImageReader::open(&output).unwrap().into_decoder().unwrap();
        assert!(decoder.icc_profile().unwrap().is_some());
        let mut metadata = Metadata::new();
        metadata.set_tag(ExifTag::Make("TargetCamera".into()));
        let exif = metadata.encode().unwrap();
        let profile = Profile::new_srgb().icc().unwrap();
        let (with_metadata, _) = jpeg_for_settings(&decoded, &settings, &exif, &profile).unwrap();
        assert!(with_metadata.len() <= 48 * 1024);
        let metadata_path = root.path().join("metadata-target.jpg");
        std::fs::write(&metadata_path, with_metadata).unwrap();
        assert_eq!(
            read_exif(&metadata_path).make.as_deref(),
            Some("TargetCamera")
        );
        let bytes = BASE64_STANDARD
            .decode(
                preview
                    .data_url
                    .strip_prefix("data:image/png;base64,")
                    .unwrap(),
            )
            .unwrap();
        let thumbnail = image::load_from_memory(&bytes).unwrap();
        assert!(thumbnail.width() <= 1600 && thumbnail.height() <= 1600);
        let before = std::fs::read_dir(root.path()).unwrap().count();
        let impossible = ExportSettings {
            target_kb: Some(16),
            min_quality: Some(95),
            ..settings.clone()
        };
        assert!(
            export_one(&item, &impossible)
                .unwrap_err()
                .contains("最低质量")
        );
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), before);
        let easy = ExportSettings {
            target_kb: Some(10000),
            ..settings
        };
        let result = compression_preview(ExportRequest {
            items: vec![item],
            settings: easy,
            assets: HashMap::new(),
        })
        .unwrap();
        assert_eq!(result.quality, 95);
    }

    #[test]
    fn shared_fixed_canvas_geometry_preserves_photo_aspect() {
        let cases: serde_json::Value = serde_json::from_str(include_str!(
            "../../scripts/fixtures/fixed-canvas-geometry.json"
        ))
        .unwrap();
        for case in cases.as_array().unwrap() {
            let mut document = test_document();
            document.frame.canvas_ratio = Some(case["ratio"].as_f64().unwrap() as f32);
            let geometry = calculate_geometry(
                case["sourceWidth"].as_u64().unwrap() as u32,
                case["sourceHeight"].as_u64().unwrap() as u32,
                &document,
            );
            for (field, value) in [
                ("width", geometry.width),
                ("height", geometry.height),
                ("photoX", geometry.photo.x),
                ("photoY", geometry.photo.y),
            ] {
                assert!(
                    (value - case[field].as_f64().unwrap() as f32).abs() < 0.01,
                    "{field}: {value}"
                );
            }
        }
    }
    #[test]
    fn exact_output_matches_preflight_and_encoded_pixels_without_stretching() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source.png");
        RgbaImage::from_pixel(600, 400, Rgba([255, 0, 0, 255]))
            .save(&source)
            .unwrap();
        for (width, height) in [(320, 400), (401, 301), (16, 160), (300, 300)] {
            let settings = ExportSettings {
                format: "png".into(),
                size: "exact".into(),
                width: Some(width),
                height: Some(height),
                no_upscale: true,
                ..test_settings(root.path())
            };
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: source.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let report = preflight_export_sync(&ExportRequest {
                items: vec![item.clone()],
                settings: settings.clone(),
                assets: HashMap::new(),
            });
            assert!(report.ready, "{:?}", report.errors);
            assert_eq!(
                (report.largest_width, report.largest_height),
                (width, height)
            );
            let output = export_one(&item, &settings).unwrap().unwrap().0;
            let image = image::open(output).unwrap().to_rgba8();
            assert_eq!(image.dimensions(), (width, height));
            let mut bounds = (width, height, 0, 0);
            for (x, y, pixel) in image.enumerate_pixels() {
                if pixel[0] > 240 && pixel[1] < 20 && pixel[2] < 20 {
                    bounds.0 = bounds.0.min(x);
                    bounds.1 = bounds.1.min(y);
                    bounds.2 = bounds.2.max(x);
                    bounds.3 = bounds.3.max(y);
                }
            }
            let actual_width = bounds.2 - bounds.0 + 1;
            let actual_height = bounds.3 - bounds.1 + 1;
            assert!((actual_width as f32 - actual_height as f32 * 1.5).abs() <= 2.0);
        }
        let mut invalid = test_settings(root.path());
        invalid.size = "exact".into();
        invalid.width = Some(16);
        invalid.height = Some(1000);
        assert!(!validate_export_settings(&invalid).is_empty());
    }

    #[test]
    fn export_validation_rejects_unsafe_suffix_and_invalid_long_edge() {
        let directory = tempfile::tempdir().unwrap();
        let mut settings = test_settings(directory.path());
        settings.long_edge = 0;
        settings.suffix = "../../escape".to_owned();
        let errors = validate_export_settings(&settings);
        assert!(errors.iter().any(|error| error.contains("800–30000")));
        assert!(errors.iter().any(|error| error.contains("系统保留字符")));
    }

    #[test]
    fn empty_suffix_is_preserved_in_output_name() {
        let directory = tempfile::tempdir().unwrap();
        let input = directory.path().join("photo.png");
        File::create(&input).unwrap();
        let mut settings = test_settings(directory.path());
        settings.suffix.clear();
        let output = unique_output_path(&input, &settings).unwrap().unwrap();
        assert_eq!(output.file_name().unwrap(), "photo.jpg");
    }

    #[test]
    fn per_photo_suffixes_match_preflight_export_and_collision_handling() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("photo.png");
        RgbaImage::from_pixel(24, 16, Rgba([120, 80, 40, 255]))
            .save(&input)
            .unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: Some("-旅行白框".into()),
            crop: None,
        };
        let mut request = ExportRequest {
            items: vec![
                item.clone(),
                ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    output_suffix: Some("-黑框".into()),
                    ..item.clone()
                },
                item,
            ],
            settings: ExportSettings {
                format: "png".into(),
                size: "original".into(),
                metadata: "none".into(),
                ..test_settings(root.path())
            },
            assets: HashMap::new(),
        };
        assert!(preflight_export_sync(&request).ready);
        let summary =
            run_export_with_progress(request.clone(), &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!(summary.succeeded, 3);
        for name in [
            "photo-旅行白框.png",
            "photo-黑框.png",
            "photo-旅行白框-2.png",
        ] {
            assert!(root.path().join(name).is_file(), "Missing {name}");
        }
        request.settings.collision = "skip".into();
        assert!(preflight_export_sync(&request).ready);
        let summary =
            run_export_with_progress(request.clone(), &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!(summary.skipped, 3);
        request.items[0].output_suffix = Some("/../escape".into());
        assert!(!preflight_export_sync(&request).ready);
        assert!(run_export_with_progress(request, &AtomicBool::new(false), |_| {}).is_err());
    }

    #[test]
    fn preflight_matches_filesystem_filename_limits() {
        let root = tempfile::tempdir().unwrap();
        for stem in ["a".repeat(249), "图".repeat(83), "📷".repeat(62)] {
            let input = root.path().join(format!("{stem}.png"));
            RgbaImage::from_pixel(8, 8, Rgba([120, 80, 40, 255]))
                .save(&input)
                .unwrap();
            let settings = test_settings(root.path());
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            // APFS/NTFS and common Linux filesystems count Unicode filename
            // lengths differently. Check against the filesystem, not UTF-8 bytes.
            let candidate = root.path().join(format!("{stem}-frame.jpg"));
            let can_create = match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&candidate)
            {
                Ok(file) => {
                    drop(file);
                    fs::remove_file(&candidate).unwrap();
                    true
                }
                Err(_) => false,
            };
            let planned = unique_output_path(&input, &settings);
            if can_create {
                assert_eq!(planned.unwrap(), Some(candidate));
            } else {
                let error = planned.unwrap_err();
                assert!(error.contains("请缩短"), "{error}");
            }
            let preflight = preflight_export_sync(&ExportRequest {
                items: vec![item],
                settings,
                assets: HashMap::new(),
            });
            assert_eq!(preflight.ready, can_create, "{:?}", preflight.errors);
            if !can_create {
                assert!(
                    preflight
                        .errors
                        .iter()
                        .any(|error| error.contains("输出文件"))
                );
            }
        }
    }

    fn same_name_batch(root: &Path, stem: &str, count: usize, format: &str) -> ExportRequest {
        let output = root.join("exports");
        fs::create_dir(&output).unwrap();
        let mut document = test_document();
        document.layers.clear();
        let items = (0..count)
            .map(|index| {
                let directory = root.join(format!("source-{index}"));
                fs::create_dir(&directory).unwrap();
                let input = directory.join(format!("{stem}.png"));
                RgbaImage::from_pixel(8, 8, Rgba([120, 80, 40, 255]))
                    .save(&input)
                    .unwrap();
                ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: input.to_string_lossy().into_owned(),
                    document: document.clone(),
                    overrides: HashMap::new(),
                    output_suffix: None,
                    crop: None,
                }
            })
            .collect();
        ExportRequest {
            items,
            settings: ExportSettings {
                suffix: String::new(),
                size: "original".into(),
                format: format.into(),
                ..test_settings(&output)
            },
            assets: HashMap::new(),
        }
    }
    #[test]
    fn staged_requests_require_complete_ordered_delivery_and_discard_cancelled_data() {
        let root = tempfile::tempdir().unwrap();
        let mut request = same_name_batch(root.path(), "same-photo", 70, "png");
        let mut tail = request.items.split_off(64);
        tail[0].source_revision = Some("changed".into());
        let original = tail[0].path.clone();
        let tasks = tasks::Tasks::new();
        tasks.reserve("upload".into()).unwrap();
        assert!(tasks.stage("upload", 1, tail.clone()).is_err());
        tasks
            .stage("upload", 0, std::mem::take(&mut request.items))
            .unwrap();
        assert!(tasks.stage("upload", 0, tail.clone()).is_err());
        tasks.stage("upload", 64, tail.clone()).unwrap();
        let worker = tasks
            .start_request(Some("upload"), &mut request, Some(70))
            .unwrap();
        assert!(tasks.stage("upload", 70, tail.clone()).is_err());
        assert!(request.check_revisions().is_err());
        let report = preflight_export_sync(&request);
        assert_eq!(
            report.changed_sources.as_slice(),
            std::slice::from_ref(&original)
        );
        assert_eq!(
            report.errors,
            [format!("{original}：{}", original::CHANGED)]
        );
        assert_eq!(report.total, 70);
        assert_eq!(
            fs::read_dir(&request.settings.directory).unwrap().count(),
            0
        );
        drop(worker);
        request.items.clear();
        tasks.reserve("partial".into()).unwrap();
        tasks.stage("partial", 0, tail.clone()).unwrap();
        assert!(
            tasks
                .start_request(Some("partial"), &mut request, Some(70))
                .is_err()
        );
        tasks.reserve("aborted".into()).unwrap();
        tasks.stage("aborted", 0, tail.clone()).unwrap();
        tasks.cancel("aborted");
        assert!(tasks.stage("aborted", 6, tail.clone()).is_err());
        assert!(
            tasks
                .start_request(Some("aborted"), &mut request, Some(6))
                .is_err()
        );
        tasks.reserve("retry".into()).unwrap();
        assert!(tasks.stage("aborted", 0, tail.clone()).is_err());
        tasks.stage("retry", 0, tail).unwrap();
        let _next = tasks
            .start_request(Some("retry"), &mut request, Some(6))
            .unwrap();
        assert_eq!(request.items.len(), 6);
    }

    #[test]
    fn preflight_reports_parallel_checks_in_input_order_and_stops_between_chunks() {
        let root = tempfile::tempdir().unwrap();
        let mut request = same_name_batch(root.path(), "duplicate", 70, "png");
        let changed = [1, 15, 31, 32, 63, 64, 69];
        for (i, item) in request.items.iter_mut().enumerate() {
            let revision = Original::open(Path::new(&item.path), None)
                .unwrap()
                .revision;
            item.source_revision = Some(if changed.contains(&i) {
                "stale".into()
            } else {
                revision
            });
        }
        request.check_revisions().unwrap();
        let cancel = AtomicBool::new(false);
        let mut progress = Vec::new();
        let report = preflight::run(&request, &cancel, |n| progress.push(n));
        assert!(!report.ready);
        assert_eq!(
            report.changed_sources,
            changed.map(|i| request.items[i].path.clone())
        );
        assert_eq!(report.errors.len(), changed.len());
        for (error, i) in report.errors.iter().zip(changed) {
            assert!(error.starts_with(&request.items[i].path));
        }
        assert!(progress.len() > 1 && progress.windows(2).all(|pair| pair[0] < pair[1]));
        assert_eq!(progress.last(), Some(&70));
        let first = progress[0];
        let partial = preflight::run(&request, &cancel, |_| cancel.store(true, Ordering::SeqCst));
        assert!(!partial.ready);
        assert_eq!(partial.errors.last().unwrap(), "已停止预检");
        assert_eq!(
            partial.changed_sources.len(),
            changed.iter().filter(|&&i| i < first).count()
        );
        assert_eq!(
            fs::read_dir(&request.settings.directory).unwrap().count(),
            0
        );
    }

    #[test]
    fn preflight_identifies_each_same_name_original() {
        let root = tempfile::tempdir().unwrap();
        let mut request = same_name_batch(root.path(), "same-photo", 2, "png");
        for item in &request.items {
            fs::write(&item.path, b"corrupt image").unwrap();
        }
        let preflight = preflight_export_sync(&request);
        assert!(!preflight.ready);
        assert_eq!(preflight.errors.len(), 2);
        for item in &request.items {
            assert!(
                preflight
                    .errors
                    .iter()
                    .any(|error| error.contains(&item.path)),
                "The user cannot identify which same-photo.png original failed: {:?}",
                preflight.errors
            );
        }
        request.items.pop();
        let single = preflight_export_sync(&request);
        assert!(single.errors[0].starts_with("same-photo.png："));
    }

    #[test]
    fn preflight_rejects_batch_numbering_that_exceeds_filename_limit() {
        for format in ["png", "jpeg"] {
            let root = tempfile::tempdir().unwrap();
            let request = same_name_batch(root.path(), &"a".repeat(249), 10, format);
            let preflight = preflight_export_sync(&request);
            assert_eq!(
                fs::read_dir(&request.settings.directory).unwrap().count(),
                0
            );
            let summary =
                run_export_with_progress(request, &AtomicBool::new(false), |_| {}).unwrap();
            assert_eq!((summary.succeeded, summary.failed), (9, 1));
            assert!(summary.failures[0].reason.contains("请缩短"));
            assert!(
                !preflight.ready,
                "Preflight accepted a batch that exports nine files then fails at -10"
            );
            assert!(preflight.errors[0].contains("请缩短"));
        }
    }

    #[test]
    fn preflight_matches_numbered_and_skipped_same_name_batches() {
        for collision in ["number", "skip"] {
            let root = tempfile::tempdir().unwrap();
            let mut request = same_name_batch(root.path(), "same-photo", 200, "png");
            request.settings.collision = collision.into();
            let directory = PathBuf::from(&request.settings.directory);
            let originals: Vec<_> = request
                .items
                .iter()
                .map(|item| (item.path.clone(), fs::read(&item.path).unwrap()))
                .collect();
            let preflight = preflight_export_sync(&request);
            assert!(preflight.ready, "{:?}", preflight.errors);
            assert_eq!(preflight.total, 200);
            assert_eq!(fs::read_dir(&directory).unwrap().count(), 0);
            let summary =
                run_export_with_progress(request.clone(), &AtomicBool::new(false), |_| {}).unwrap();
            assert_eq!(summary.failed, 0);
            let expected = if collision == "number" {
                (200, 0)
            } else {
                (1, 199)
            };
            assert_eq!((summary.succeeded, summary.skipped), expected);
            assert_eq!(fs::read_dir(&directory).unwrap().count(), expected.0);
            for (path, bytes) in originals {
                assert_eq!(fs::read(path).unwrap(), bytes);
            }
            for entry in fs::read_dir(&directory).unwrap() {
                assert!(image::image_dimensions(entry.unwrap().path()).is_ok());
            }
            if collision == "number" {
                assert!(directory.join("same-photo-200.png").is_file());
            } else {
                assert!(preflight_export_sync(&request).ready);
                let existing = fs::read(directory.join("same-photo.png")).unwrap();
                let repeated =
                    run_export_with_progress(request, &AtomicBool::new(false), |_| {}).unwrap();
                assert_eq!(
                    (repeated.succeeded, repeated.skipped, repeated.failed),
                    (0, 200, 0)
                );
                assert_eq!(
                    fs::read(directory.join("same-photo.png")).unwrap(),
                    existing
                );
            }
        }
    }

    #[test]
    fn preflight_accepts_shortened_batch_names_and_long_name_skip() {
        for format in ["png", "jpeg"] {
            for collision in ["number", "skip"] {
                let root = tempfile::tempdir().unwrap();
                let stem = "a".repeat(if collision == "number" { 248 } else { 249 });
                let mut request = same_name_batch(root.path(), &stem, 10, format);
                request.settings.collision = collision.into();
                let preflight = preflight_export_sync(&request);
                assert!(preflight.ready, "{:?}", preflight.errors);
                let summary =
                    run_export_with_progress(request, &AtomicBool::new(false), |_| {}).unwrap();
                let expected = if collision == "number" {
                    (10, 0)
                } else {
                    (1, 9)
                };
                assert_eq!((summary.succeeded, summary.skipped), expected);
                assert_eq!(summary.failed, 0);
            }
        }
    }

    #[test]
    fn preflight_bounds_errors_when_every_original_is_missing() {
        let root = tempfile::tempdir().unwrap();
        let request = ExportRequest {
            items: (0..200)
                .map(|index| ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: root
                        .path()
                        .join(format!("missing-{index}.png"))
                        .to_string_lossy()
                        .into_owned(),
                    document: test_document(),
                    overrides: HashMap::new(),
                    output_suffix: None,
                    crop: None,
                })
                .collect(),
            settings: test_settings(root.path()),
            assets: HashMap::new(),
        };
        let preflight = preflight_export_sync(&request);
        assert!(!preflight.ready);
        assert_eq!(preflight.errors.len(), 21);
        assert!(preflight.errors.last().unwrap().contains("省略"));
    }

    #[test]
    fn preflight_checks_collision_number_length_and_preserves_skip() {
        let root = tempfile::tempdir().unwrap();
        let stem = "a".repeat(245);
        let input = root.path().join(format!("{stem}.png"));
        RgbaImage::from_pixel(8, 8, Rgba([120, 80, 40, 255]))
            .save(&input)
            .unwrap();
        let settings = test_settings(root.path());
        let candidate = unique_output_path(&input, &settings).unwrap().unwrap();
        fs::write(&candidate, b"existing export").unwrap();
        let mut request = ExportRequest {
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            settings,
            assets: HashMap::new(),
        };
        let preflight = preflight_export_sync(&request);
        assert!(!preflight.ready);
        assert!(preflight.errors[0].contains("请缩短"));
        request.settings.collision = "skip".into();
        assert!(preflight_export_sync(&request).ready);
        assert!(
            export_one(&request.items[0], &request.settings)
                .unwrap()
                .is_none()
        );
        assert_eq!(fs::read(candidate).unwrap(), b"existing export");
        request.settings.collision = "number".into();
        request.settings.suffix.clear();
        assert!(preflight_export_sync(&request).ready);
        request.settings.format = "png".into();
        let (output, _) = export_one(&request.items[0], &request.settings)
            .unwrap()
            .unwrap();
        assert_ne!(output, input);
        assert!(
            output
                .file_name()
                .unwrap()
                .to_string_lossy()
                .ends_with("-2.png")
        );
        assert!(image::image_dimensions(output).is_ok());
        assert_eq!(image::image_dimensions(input).unwrap(), (8, 8));
    }

    #[test]
    fn no_upscale_matches_preflight_and_encoded_dimensions() {
        let root = tempfile::tempdir().unwrap();
        for (width, height, expected) in [
            (600, 400, (632, 484)),
            (400, 600, (432, 684)),
            (400, 400, (432, 484)),
            (2400, 1600, (1200, 919)),
        ] {
            let input = root.path().join(format!("{width}-{height}.png"));
            RgbaImage::from_pixel(width, height, Rgba([120, 80, 40, 255]))
                .save(&input)
                .unwrap();
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let settings = ExportSettings {
                no_upscale: true,
                format: "png".into(),
                ..test_settings(root.path())
            };
            let preflight = preflight_export_sync(&ExportRequest {
                items: vec![item.clone()],
                settings: settings.clone(),
                assets: HashMap::new(),
            });
            assert!(preflight.ready, "{:?}", preflight.errors);
            assert_eq!(
                (preflight.largest_width, preflight.largest_height),
                expected
            );
            assert_eq!(
                preflight.estimated_pixels,
                u64::from(expected.0) * u64::from(expected.1)
            );
            let (output, _) = export_one(&item, &settings).unwrap().unwrap();
            assert_eq!(image::image_dimensions(output).unwrap(), expected);
            let fixed = ExportSettings {
                no_upscale: false,
                ..settings.clone()
            };
            let dimensions = output_dimensions(width, height, &item.document, &fixed);
            assert_eq!(dimensions.0.max(dimensions.1), 1200);
            let original = ExportSettings {
                size: "original".into(),
                ..settings
            };
            let original_fixed = ExportSettings {
                no_upscale: false,
                ..original.clone()
            };
            assert_eq!(
                output_dimensions(width, height, &item.document, &original),
                output_dimensions(width, height, &item.document, &original_fixed)
            );
        }
        let legacy: ExportSettings = serde_json::from_value(serde_json::json!({
            "directory": "/tmp", "format": "jpeg", "quality": 92, "size": "long-edge", "longEdge": 1200,
            "metadata": "none", "includeGps": false, "suffix": "", "collision": "number"
        })).unwrap();
        assert!(!legacy.no_upscale);
    }

    #[test]
    fn preflight_reads_real_dimensions_before_export() {
        let directory = tempfile::tempdir().unwrap();
        let input = directory.path().join("photo.png");
        RgbaImage::from_pixel(120, 80, Rgba([120, 80, 40, 255]))
            .save(&input)
            .unwrap();
        let request = ExportRequest {
            items: vec![ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: test_document(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            }],
            settings: ExportSettings {
                long_edge: 800,
                ..test_settings(directory.path())
            },
            assets: HashMap::new(),
        };
        let preflight = preflight_export_sync(&request);
        assert!(preflight.ready, "{:?}", preflight.errors);
        assert_eq!(preflight.total, 1);
        assert_eq!(preflight.largest_width.max(preflight.largest_height), 800);
        assert!(preflight.estimated_pixels > 0);
    }

    #[test]
    fn resolves_full_timestamp_and_dynamic_exif_without_corrupting_time() {
        let mut exif = ExifSnapshot {
            captured_at: Some("2026:07:24 17:30:23".to_owned()),
            ..ExifSnapshot::default()
        };
        exif.extra
            .insert("exif:BodySerialNumber".to_owned(), "ABC123".to_owned());
        assert_eq!(
            resolve_text(&test_layer("capturedAt"), &exif, &HashMap::new()).as_deref(),
            Some("2026-07-24 17:30:23")
        );
        assert_eq!(
            resolve_text(&test_layer("exif:BodySerialNumber"), &exif, &HashMap::new()).as_deref(),
            Some("ABC123")
        );
    }

    #[test]
    fn geometry_keeps_photo_ratio_and_independent_padding() {
        let geometry = calculate_geometry(6000, 4000, &test_document());
        assert_eq!(geometry.photo.width, 1500.0);
        assert_eq!(geometry.photo.height, 1000.0);
        assert_eq!(geometry.photo.x, 40.0);
        assert_eq!(geometry.photo.y, 40.0);
        assert_eq!(geometry.width, 1580.0);
        assert_eq!(geometry.height, 1210.0);
    }

    #[test]
    fn blurred_background_uses_safe_overscan_and_preview_tone() {
        assert_eq!(background_overscan(1580, 1210, 32.0), 97);
        assert_eq!(background_overscan(1580, 1210, 70.0), 210);

        let source = RgbaImage::from_pixel(32, 24, Rgba([200, 100, 50, 255]));
        let background =
            make_blurred_background(&source, 120, 90, 10.0, 75.0, Rgba([255, 255, 255, 255]));
        assert_eq!(background.dimensions(), (120, 90));
        for point in [(0, 0), (119, 0), (0, 89), (119, 89), (60, 45)] {
            assert_eq!(
                *background.get_pixel(point.0, point.1),
                Rgba([163, 82, 41, 255])
            );
        }
    }

    #[test]
    fn transparent_blur_composites_over_the_frame_color() {
        let source = RgbaImage::from_pixel(8, 8, Rgba([255, 0, 0, 0]));
        let output =
            make_blurred_background(&source, 20, 20, 2.0, 75.0, Rgba([200, 200, 200, 255]));
        assert_eq!(*output.get_pixel(10, 10), Rgba([185, 186, 185, 255]));
    }

    #[test]
    fn renders_small_png_with_real_frame_dimensions() {
        let root =
            std::env::temp_dir().join(format!("yingkuang-export-test-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test directory");
        let input = root.join("input.png");
        RgbaImage::from_pixel(120, 80, Rgba([120, 80, 40, 255]))
            .save(&input)
            .expect("save input");
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document: test_document(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            directory: root.to_string_lossy().into_owned(),
            format: "png".to_owned(),
            quality: 92,
            target_kb: None,
            min_quality: None,
            size: "long-edge".to_owned(),
            long_edge: 240,
            width: None,
            height: None,
            no_upscale: false,
            metadata: "none".to_owned(),
            include_gps: false,
            suffix: "-frame".to_owned(),
            collision: "number".to_owned(),
            png_compression: "fast".to_owned(),
        };
        let (image, width, height) = render_item(&item, &settings).expect("render image");
        assert_eq!(width, 240);
        assert!(height > 80);
        assert_eq!(image.dimensions(), (width, height));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    #[ignore = "200 real-photo exports; run alone in release mode"]
    fn batch_200_real_photo_exports() {
        let root = tempfile::tempdir().unwrap();
        let output = root.path().join("output");
        fs::create_dir(&output).unwrap();
        let portrait = root.path().join("portrait.jpg");
        image::open("../assets/origin/PANA9432.JPG")
            .unwrap()
            .rotate90()
            .save(&portrait)
            .unwrap();
        let catalog: serde_json::Value =
            serde_json::from_str(include_str!("../../src/data/builtin-templates.json")).unwrap();
        let template = catalog["templates"]
            .as_array()
            .unwrap()
            .iter()
            .find(|template| template["id"] == "wide-float")
            .unwrap();
        let inputs = [
            PathBuf::from("../assets/origin/PANA9432.JPG"),
            PathBuf::from("../assets/origin/PANA9448.JPG"),
            portrait,
        ];
        let started = std::time::Instant::now();
        for format in ["jpeg", "png"] {
            let items = (0..100)
                .map(|index| ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: inputs[index % inputs.len()].to_string_lossy().into_owned(),
                    document: serde_json::from_value(
                        template["layouts"][if index % 3 == 2 {
                            "portrait"
                        } else {
                            "landscape"
                        }]
                        .clone(),
                    )
                    .unwrap(),
                    overrides: HashMap::new(),
                    output_suffix: None,
                    crop: None,
                })
                .collect();
            let request = ExportRequest {
                items,
                settings: ExportSettings {
                    format: format.into(),
                    metadata: "basic".into(),
                    ..test_settings(&output)
                },
                assets: HashMap::new(),
            };
            let preflight = preflight_export_sync(&request);
            assert!(preflight.ready, "{:?}", preflight.errors);
            let summary = run_export_with_progress(request, &AtomicBool::new(false), |event| {
                if event.stage == "completed-item" && event.completed % 25 == 0 {
                    let rss = fs::read_to_string("/proc/self/status")
                        .unwrap_or_default()
                        .lines()
                        .find(|line| line.starts_with("VmRSS:"))
                        .unwrap_or("RSS unavailable")
                        .to_owned();
                    eprintln!(
                        "batch {format} {} / 100 elapsed={:.3}s {rss}",
                        event.completed,
                        started.elapsed().as_secs_f64()
                    );
                }
            })
            .unwrap();
            assert_eq!(
                (summary.succeeded, summary.failed, summary.skipped),
                (100, 0, 0),
                "{:?}",
                summary.failures
            );
            assert!(!summary.cancelled);
        }
        let entries = fs::read_dir(&output)
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        assert_eq!(entries.len(), 200);
        for entry in entries {
            let (width, height) = image::image_dimensions(entry.path()).unwrap();
            assert_eq!(width.max(height), 1200);
        }
        eprintln!(
            "batch 200 complete: {:.3}s",
            started.elapsed().as_secs_f64()
        );
    }

    #[test]
    fn rotation_bounds_match_shared_frontend_fixtures() {
        let fixtures: serde_json::Value =
            serde_json::from_str(include_str!("../../scripts/fixtures/photo-rotation.json"))
                .unwrap();
        for f in fixtures.as_array().unwrap() {
            assert_eq!(
                rotation_dimensions(
                    f["width"].as_u64().unwrap() as u32,
                    f["height"].as_u64().unwrap() as u32,
                    f["angle"].as_f64().unwrap()
                )
                .unwrap(),
                (
                    f["outputWidth"].as_u64().unwrap() as u32,
                    f["outputHeight"].as_u64().unwrap() as u32
                ),
                "{f}"
            );
        }
        let legacy: PhotoCrop =
            serde_json::from_str(r#"{"x":0,"y":0,"width":1,"height":1}"#).unwrap();
        assert_eq!(legacy.rotation, 0.0);
        for angle in [f64::NAN, f64::INFINITY, -180.1, 180.1] {
            assert!(
                crop_rectangle(
                    10,
                    20,
                    Some(&PhotoCrop {
                        rotation: angle,
                        ..legacy.clone()
                    })
                )
                .is_err()
            );
        }
    }

    #[test]
    fn rotation_preserves_quarter_turn_pixels_and_interpolates_transparency_without_dark_halos() {
        let source = RgbaImage::from_fn(47, 31, |x, y| {
            Rgba([(x * 5) as u8, (y * 7) as u8, 80, (x * 5) as u8])
        });
        let mut crop = PhotoCrop {
            x: 0.2,
            y: 0.1,
            width: 0.5,
            height: 0.7,
            rotation: 0.0,
        };
        for (angle, turned) in [
            (0.0, source.clone()),
            (90.0, imageops::rotate90(&source)),
            (-90.0, imageops::rotate270(&source)),
            (180.0, imageops::rotate180(&source)),
        ] {
            crop.rotation = angle;
            let (x, y, w, h) =
                crop_rectangle(source.width(), source.height(), Some(&crop)).unwrap();
            assert_eq!(
                transform_photo(source.clone(), Some(&crop)).unwrap(),
                imageops::crop_imm(&turned, x, y, w, h).to_image()
            );
        }
        crop.x = 0.0;
        crop.y = 0.0;
        crop.width = 1.0;
        crop.height = 1.0;
        for angle in [
            -179.9, -135.0, -90.1, -45.0, -17.3, -0.1, 0.1, 17.3, 45.0, 89.9, 135.0, 179.9,
        ] {
            crop.rotation = angle;
            let opaque = RgbaImage::from_pixel(47, 31, Rgba([240, 80, 20, 255]));
            let rotated = transform_photo(opaque, Some(&crop)).unwrap();
            assert!(
                rotated.pixels().all(|p| p.0 == [240, 80, 20, 255]),
                "empty or discolored corner at {angle}"
            );
            let transparent = RgbaImage::from_fn(47, 31, |x, _| {
                if x < 23 {
                    Rgba([240, 80, 20, 180])
                } else {
                    Rgba([0, 0, 0, 0])
                }
            });
            let rotated = transform_photo(transparent, Some(&crop)).unwrap();
            assert!(
                rotated
                    .pixels()
                    .all(|p| p.0[3] == 0 || p.0[..3] == [240, 80, 20]),
                "dark fringe at {angle}"
            );
        }
    }

    #[test]
    fn rotated_export_applies_after_exif_and_matches_preflight_and_encoded_dimensions() {
        let root = tempfile::tempdir().unwrap();
        let source =
            RgbaImage::from_fn(48, 32, |x, y| Rgba([(x * 4) as u8, (y * 7) as u8, 80, 255]));
        let mut document = test_document();
        document.frame.padding_x = 0.0;
        document.frame.padding_y = 0.0;
        document.regions.bottom.enabled = false;
        for orientation in 1..=8 {
            let input = root.path().join(format!("rotation-{orientation}.png"));
            source.save(&input).unwrap();
            let mut metadata = Metadata::new();
            metadata.set_tag(ExifTag::Orientation(vec![orientation]));
            metadata.write_to_file(&input).unwrap();
            for rotation in [90.0, -17.3, 135.0] {
                let crop = PhotoCrop {
                    x: 0.1,
                    y: 0.2,
                    width: 0.8,
                    height: 0.7,
                    rotation,
                };
                let item = ExportItem {
                    source_revision: None,
                    contact_sheet: None,
                    path: input.to_string_lossy().into_owned(),
                    document: document.clone(),
                    overrides: HashMap::new(),
                    output_suffix: None,
                    crop: Some(crop.clone()),
                };
                let expected = transform_photo(
                    decode_color_managed(&input, orientation.into()).unwrap(),
                    Some(&crop),
                )
                .unwrap();
                for format in ["png", "jpeg"] {
                    let settings = ExportSettings {
                        size: "original".into(),
                        format: format.into(),
                        metadata: "basic".into(),
                        ..test_settings(root.path())
                    };
                    let preflight = preflight_export_sync(&ExportRequest {
                        items: vec![item.clone()],
                        settings: settings.clone(),
                        assets: HashMap::new(),
                    });
                    assert!(preflight.ready, "{:?}", preflight.errors);
                    assert_eq!(
                        (preflight.largest_width, preflight.largest_height),
                        expected.dimensions()
                    );
                    assert_eq!(render_item(&item, &settings).unwrap().0, expected);
                    let (output, _) = export_one(&item, &settings).unwrap().unwrap();
                    let encoded = image::open(&output).unwrap().into_rgba8();
                    assert_eq!(encoded.dimensions(), expected.dimensions());
                    assert_eq!(read_exif(&output).orientation, 1);
                    if format == "png" {
                        assert_eq!(encoded, expected);
                    }
                }
            }
            assert_eq!(
                image::image_dimensions(&input).unwrap(),
                source.dimensions()
            );
        }
    }

    #[test]
    fn crop_coordinates_round_edges_and_reject_invalid_regions() {
        assert_eq!(
            crop_rectangle(6000, 4000, None).unwrap(),
            (0, 0, 6000, 4000)
        );
        let crop = PhotoCrop {
            rotation: 0.0,
            x: 0.5,
            y: 0.5,
            width: 0.5,
            height: 0.5,
        };
        assert_eq!(crop_rectangle(3, 5, Some(&crop)).unwrap(), (2, 3, 1, 2));
        let tiny = PhotoCrop {
            rotation: 0.0,
            x: 0.999999,
            y: 0.999999,
            width: 0.000001,
            height: 0.000001,
        };
        assert_eq!(
            crop_rectangle(6000, 4000, Some(&tiny)).unwrap(),
            (5999, 3999, 1, 1)
        );
        for invalid in [
            PhotoCrop {
                x: -0.1,
                ..crop.clone()
            },
            PhotoCrop {
                width: 0.0,
                ..crop.clone()
            },
            PhotoCrop {
                height: f64::NAN,
                ..crop.clone()
            },
            PhotoCrop {
                width: f64::INFINITY,
                ..crop.clone()
            },
            PhotoCrop {
                y: 0.8,
                ..crop.clone()
            },
        ] {
            assert!(crop_rectangle(6000, 4000, Some(&invalid)).is_err());
        }
    }

    #[test]
    fn cropped_export_matches_selected_original_pixels_after_every_exif_orientation() {
        let root = tempfile::tempdir().unwrap();
        let source =
            RgbaImage::from_fn(48, 32, |x, y| Rgba([(x * 4) as u8, (y * 7) as u8, 80, 255]));
        let mut document = test_document();
        document.frame.padding_x = 0.0;
        document.frame.padding_y = 0.0;
        document.regions.bottom.enabled = false;
        for orientation in 1..=8 {
            let input = root.path().join(format!("orientation-{orientation}.png"));
            source.save(&input).unwrap();
            let mut metadata = Metadata::new();
            metadata.set_tag(ExifTag::Orientation(vec![orientation]));
            metadata.write_to_file(&input).unwrap();
            let crop = PhotoCrop {
                rotation: 0.0,
                x: 0.25,
                y: 0.25,
                width: 0.5,
                height: 0.5,
            };
            let item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: input.to_string_lossy().into_owned(),
                document: document.clone(),
                overrides: HashMap::new(),
                output_suffix: None,
                crop: Some(crop.clone()),
            };
            let corrected = decode_color_managed(&input, orientation.into()).unwrap();
            let (x, y, w, h) =
                crop_rectangle(corrected.width(), corrected.height(), Some(&crop)).unwrap();
            let expected = imageops::crop_imm(&corrected, x, y, w, h).to_image();
            for format in ["png", "jpeg"] {
                let settings = ExportSettings {
                    size: "original".into(),
                    format: format.into(),
                    metadata: "basic".into(),
                    ..test_settings(root.path())
                };
                let preflight = preflight_export_sync(&ExportRequest {
                    items: vec![item.clone()],
                    settings: settings.clone(),
                    assets: HashMap::new(),
                });
                assert!(preflight.ready, "{:?}", preflight.errors);
                assert_eq!((preflight.largest_width, preflight.largest_height), (w, h));
                let (rendered, width, height) = render_item(&item, &settings).unwrap();
                assert_eq!((width, height), (w, h));
                assert_eq!(rendered, expected, "orientation {orientation}");
                let (output, _) = export_one(&item, &settings).unwrap().unwrap();
                let encoded = image::open(&output).unwrap().into_rgba8();
                assert_eq!(encoded.dimensions(), (w, h));
                assert_eq!(read_exif(&output).orientation, 1);
                if format == "png" {
                    assert_eq!(encoded, expected);
                }
            }
            assert_eq!(image::image_dimensions(&input).unwrap(), (48, 32));
        }
    }

    #[test]
    fn cropped_blur_frame_and_watermarks_match_a_physically_cropped_source() {
        let root = tempfile::tempdir().unwrap();
        let source = RgbaImage::from_fn(320, 200, |x, _| {
            if x < 160 {
                Rgba([240, 20, 10, 255])
            } else {
                Rgba([0, 0, 250, 255])
            }
        });
        let input = root.path().join("original.png");
        source.save(&input).unwrap();
        let cropped_input = root.path().join("cropped.png");
        imageops::crop_imm(&source, 0, 0, 160, 200)
            .to_image()
            .save(&cropped_input)
            .unwrap();
        let mut document = test_document();
        document.frame.frame_type = "blur".into();
        document.frame.blur = 20.0;
        let mut layer = test_layer("custom");
        layer.custom_value = "CROP".into();
        document.layers.push(layer);
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: input.to_string_lossy().into_owned(),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: Some(PhotoCrop {
                rotation: 0.0,
                x: 0.0,
                y: 0.0,
                width: 0.5,
                height: 1.0,
            }),
        };
        let reference = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: cropped_input.to_string_lossy().into_owned(),
            crop: None,
            ..item.clone()
        };
        for (size, no_upscale) in [
            ("original", false),
            ("long-edge", true),
            ("long-edge", false),
        ] {
            let settings = ExportSettings {
                size: size.into(),
                no_upscale,
                format: "png".into(),
                ..test_settings(root.path())
            };
            let (rendered, w, h) = render_item(&item, &settings).unwrap();
            assert_eq!(rendered, render_item(&reference, &settings).unwrap().0);
            let preflight = preflight_export_sync(&ExportRequest {
                items: vec![item.clone()],
                settings: settings.clone(),
                assets: HashMap::new(),
            });
            assert!(preflight.ready, "{:?}", preflight.errors);
            assert_eq!((preflight.largest_width, preflight.largest_height), (w, h));
            let (output, _) = export_one(&item, &settings).unwrap().unwrap();
            assert_eq!(image::image_dimensions(output).unwrap(), (w, h));
        }
        let invalid = ExportItem {
            source_revision: None,
            contact_sheet: None,
            crop: Some(PhotoCrop {
                rotation: 0.0,
                x: 0.9,
                y: 0.0,
                width: 0.5,
                height: 1.0,
            }),
            ..item
        };
        let settings = test_settings(root.path());
        let preflight = preflight_export_sync(&ExportRequest {
            items: vec![invalid.clone()],
            settings: settings.clone(),
            assets: HashMap::new(),
        });
        assert!(!preflight.ready);
        assert!(preflight.errors.iter().any(|error| error.contains("裁切")));
        assert!(render_item(&invalid, &settings).is_err());
    }

    #[test]
    fn imports_legacy_png_text_chunk_metadata() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("legacy.png");
        RgbaImage::new(32, 24).save(&path).unwrap();
        let mut metadata = Metadata::new();
        metadata.set_tag(ExifTag::Make("LegacyCamera".into()));
        metadata.set_tag(ExifTag::Orientation(vec![6]));
        // Versions through 0.1.1 used little_exif's legacy zTXt representation.
        metadata.write_to_file(&path).unwrap();
        let snapshot = read_exif(&path);
        assert_eq!(snapshot.make.as_deref(), Some("LegacyCamera"));
        assert_eq!(snapshot.orientation, 6);
    }

    #[test]
    fn metadata_policy_controls_gps_and_normalizes_orientation() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("input.jpg");
        DynamicImage::new_rgb8(32, 24).save(&input).unwrap();
        let mut metadata = Metadata::new();
        metadata.set_tag(ExifTag::Make("TestCamera".into()));
        metadata.set_tag(ExifTag::Orientation(vec![6]));
        metadata.set_tag(ExifTag::GPSLatitudeRef("N".into()));
        metadata.set_tag(ExifTag::GPSLongitudeRef("E".into()));
        metadata.set_tag(ExifTag::Artist("Test Artist".into()));
        metadata.write_to_file(&input).unwrap();
        for format in ["jpeg", "png"] {
            for policy in ["none", "basic", "supported"] {
                for gps in [false, true] {
                    let output = root.path().join(format!(
                        "{format}-{policy}-{gps}.{}",
                        if format == "png" { "png" } else { "jpg" }
                    ));
                    let settings = ExportSettings {
                        format: format.into(),
                        metadata: policy.into(),
                        include_gps: gps,
                        ..test_settings(root.path())
                    };
                    let (exif, _) = prepare_metadata(&input, &settings, 48, 64).unwrap();
                    encode_image(
                        RgbaImage::from_pixel(48, 64, Rgba([10, 20, 30, 255])),
                        &output,
                        &settings,
                        exif,
                    )
                    .unwrap();
                    let output_metadata = match Metadata::new_from_path(&output) {
                        Ok(metadata) => metadata,
                        Err(_) if policy == "none" => Metadata::new(),
                        Err(error) => panic!("missing {policy} metadata: {error}"),
                    };
                    assert_eq!(
                        output_metadata
                            .get_tag_by_hex(0x0001, Some(ExifTagGroup::GPS))
                            .count()
                            > 0,
                        gps && policy != "none"
                    );
                    assert_eq!(
                        output_metadata.get_tag_by_hex(0x013b, None).count() > 0,
                        policy == "supported"
                    );
                    if policy != "none" {
                        assert_eq!(
                            read_exif(&output).orientation,
                            1,
                            "{format} {policy} gps={gps}"
                        );
                        assert_eq!(read_exif(&output).make.as_deref(), Some("TestCamera"));
                        assert_eq!(image::image_dimensions(&output).unwrap(), (48, 64));
                    }
                    let mut decoder = ImageReader::open(output).unwrap().into_decoder().unwrap();
                    assert!(
                        decoder.icc_profile().unwrap().is_some(),
                        "metadata writing must preserve sRGB profile"
                    );
                }
            }
        }
    }

    #[test]
    #[ignore = "local PNG encoding tradeoff measurement"]
    fn png_encoding_comparison() {
        use std::io::Write;
        let root = tempfile::tempdir().unwrap();
        let source = decode_color_managed(Path::new("../assets/origin/PANA9432.JPG"), 1).unwrap();
        let rgb = DynamicImage::ImageRgba8(source.clone()).into_rgb8();
        for (name, compression) in [
            ("fast", CompressionType::Fast),
            ("level1", CompressionType::Level(1)),
            ("level3", CompressionType::Level(3)),
            ("level6", CompressionType::Default),
        ] {
            for color in ["rgba", "rgb"] {
                let path = root.path().join(format!("{name}-{color}.png"));
                let started = std::time::Instant::now();
                let mut writer = BufWriter::new(File::create(&path).unwrap());
                let mut encoder =
                    PngEncoder::new_with_quality(&mut writer, compression, PngFilterType::Adaptive);
                encoder
                    .set_icc_profile(Profile::new_srgb().icc().unwrap())
                    .unwrap();
                let (bytes, color_type) = if color == "rgb" {
                    (rgb.as_raw(), image::ExtendedColorType::Rgb8)
                } else {
                    (source.as_raw(), image::ExtendedColorType::Rgba8)
                };
                encoder
                    .write_image(bytes, source.width(), source.height(), color_type)
                    .unwrap();
                writer.flush().unwrap();
                let elapsed = started.elapsed();
                eprintln!(
                    "PNG {name} {color}: {elapsed:?}, {} bytes",
                    fs::metadata(&path).unwrap().len()
                );
                assert_eq!(image::open(path).unwrap().into_rgba8(), source);
            }
        }
    }

    #[test]
    #[ignore = "local real-photo performance budget; run without other CPU-heavy tests"]
    fn export_latency_budget() {
        let root = tempfile::tempdir().unwrap();
        let mut document = test_document();
        document.frame.frame_type = "blur".into();
        document.frame.blur = 32.0;
        document.frame.brightness = 75.0;
        document.layers.push(test_layer("focalLength"));
        if let Ok(template_id) = std::env::var("YINGKUANG_BENCH_TEMPLATE") {
            let catalog: serde_json::Value =
                serde_json::from_str(include_str!("../../src/data/builtin-templates.json"))
                    .unwrap();
            let template = catalog["templates"]
                .as_array()
                .unwrap()
                .iter()
                .find(|template| template["id"] == template_id)
                .expect("known template");
            document = serde_json::from_value(template["layouts"]["landscape"].clone()).unwrap();
        }
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: std::env::var("YINGKUANG_BENCH_INPUT")
                .unwrap_or_else(|_| "../assets/origin/PANA9432.JPG".into()),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let mut settings = test_settings(root.path());
        settings.metadata = "basic".into();
        if let Ok(format) = std::env::var("YINGKUANG_BENCH_FORMAT") {
            settings.format = format;
        }
        if std::env::var_os("YINGKUANG_BENCH_ORIGINAL").is_some() {
            settings.size = "original".into();
        }
        let started = std::time::Instant::now();
        let mut last_stage = "preparing";
        let mut last_time = started;
        let result =
            export_one_with_renderer(&item, &settings, &mut ExportRenderer::default(), |stage| {
                let now = std::time::Instant::now();
                eprintln!("export benchmark {last_stage}: {:?}", now - last_time);
                last_stage = stage;
                last_time = now;
            })
            .unwrap()
            .unwrap();
        let elapsed = started.elapsed();
        eprintln!(
            "export benchmark {last_stage}: {:?}; total: {elapsed:?}",
            last_time.elapsed()
        );
        let dimensions = image::image_dimensions(&result.0).unwrap();
        eprintln!(
            "export benchmark output: {}x{}; bytes: {}",
            dimensions.0,
            dimensions.1,
            fs::metadata(&result.0).unwrap().len()
        );
        if settings.size == "long-edge" {
            assert_eq!(dimensions.0.max(dimensions.1), 1200);
            assert!(
                elapsed.as_secs_f64() < 2.0,
                "1200px single-image export exceeded 2s budget: {elapsed:?}"
            );
        } else {
            assert!(dimensions.0 >= 6000 && dimensions.1 >= 4000);
            assert!(
                elapsed.as_secs_f64() < 10.0,
                "original-size single-image export exceeded 10s budget: {elapsed:?}"
            );
        }
    }

    #[test]
    fn exports_jpeg_with_text_and_basic_metadata() {
        let root =
            std::env::temp_dir().join(format!("yingkuang-real-export-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("create test directory");
        let fixture = crate::test_fixtures::jpeg_with_exif(&root);
        let mut document = test_document();
        document.frame.frame_type = "blur".to_owned();
        document.frame.blur = 32.0;
        document.frame.brightness = 75.0;
        document.layers.push(WatermarkLayer {
            name: "焦距".to_owned(),
            source: "focalLength".to_owned(),
            custom_value: String::new(),
            region: "bottom".to_owned(),
            x: 0.5,
            y: 0.5,
            font_family: "Inter, Noto Sans SC, sans-serif".to_owned(),
            font_size: 24.0,
            font_weight: 500,
            color: "#202522".to_owned(),
            opacity: 1.0,
            rotation: 0,
            visible: true,
            letter_spacing: None,
            line_height: None,
            text_align: None,
            shape_options: None,
            palette_options: None,
            mark_options: None,
            id: String::new(),
            brand_options: None,
        });
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: fixture.to_string_lossy().into_owned(),
            document,
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let settings = ExportSettings {
            directory: root.to_string_lossy().into_owned(),
            format: "jpeg".to_owned(),
            quality: 90,
            target_kb: None,
            min_quality: None,
            size: "long-edge".to_owned(),
            long_edge: 1200,
            width: None,
            height: None,
            no_upscale: false,
            metadata: "basic".to_owned(),
            include_gps: false,
            suffix: "-frame".to_owned(),
            collision: "number".to_owned(),
            png_compression: "standard".to_owned(),
        };
        let (output, warnings) = export_one(&item, &settings)
            .expect("export should succeed")
            .expect("output should not be skipped");
        assert!(warnings.is_empty());
        let (width, height) = image::image_dimensions(&output).expect("read output dimensions");
        assert_eq!(width.max(height), 1200);
        let reader = ImageReader::open(&output)
            .expect("open output")
            .with_guessed_format()
            .expect("guess output format");
        let mut decoder = reader.into_decoder().expect("create output decoder");
        assert!(decoder.icc_profile().expect("read output ICC").is_some());
        let metadata = read_exif(&output);
        assert_eq!(metadata.orientation, 1);
        assert_eq!(metadata.focal_length.as_deref(), Some("60mm"));
        if std::env::var_os("YINGKUANG_KEEP_TEST_OUTPUT").is_some() {
            eprintln!("kept blurred export at {}", output.display());
        } else {
            let _ = fs::remove_dir_all(root);
        }
    }

    #[test]
    fn phase3_primitives_render_and_validate_cleanly() {
        let root = tempfile::tempdir().unwrap();
        let photo_path = root.path().join("scene.png");
        let source = RgbaImage::from_fn(300, 200, |x, y| {
            if x < 100 {
                Rgba([20, 40, 80, 255])
            } else if y < 100 {
                Rgba([220, 170, 80, 255])
            } else {
                Rgba([70, 140, 90, 255])
            }
        });
        source.save(&photo_path).unwrap();

        let mut document = test_document();
        document.frame.color = "#141618".into();
        document.frame.photo_border_width = Some(5.0);
        document.frame.photo_border_color = Some("#FFFFFF".into());

        let mut title = test_layer("custom");
        title.font_family = "Outfit, Long Cang, sans-serif".into();
        title.font_weight = 600;
        title.custom_value = "FRAME\nSERIES 01".into();
        title.color = "#FFFFFF".into();
        title.letter_spacing = Some(0.2);
        title.line_height = Some(1.4);
        title.text_align = Some("center".into());
        title.y = 0.25;

        let mut divider = test_layer("shape");
        divider.color = "#FFFFFF".into();
        divider.y = 0.5;
        divider.shape_options = Some(graphics::ShapeOptions {
            full_width: false,
            kind: "line".into(),
            width: 300.0,
            height: 3.0,
            stroke_width: None,
            corner_radius: Some(1.5),
        });

        let mut palette = test_layer("paletteStrip");
        palette.color = "#FFFFFF".into();
        palette.y = 0.72;
        palette.palette_options = Some(graphics::PaletteOptions {
            count: 3,
            swatch_width: 40.0,
            swatch_height: 16.0,
            gap: 8.0,
            corner_radius: Some(2.0),
            border_width: Some(1.0),
            colors: None,
        });

        let mut mark = test_layer("vectorMark");
        mark.color = "#FFFFFF".into();
        mark.x = 0.15;
        mark.y = 0.5;
        mark.mark_options = Some(graphics::MarkOptions {
            preset: Some("aperture".into()),
            width: 44.0,
            height: None,
            primitives: None,
        });

        document.layers = vec![title, divider, palette, mark];
        validate_document(&document).unwrap();
        let item = ExportItem {
            source_revision: None,
            contact_sheet: None,
            path: photo_path.to_string_lossy().into_owned(),
            document: document.clone(),
            overrides: HashMap::new(),
            output_suffix: None,
            crop: None,
        };
        let (rendered, w, h) = render_item(&item, &test_settings(root.path())).unwrap();
        assert!(w > 300 && h > 200);
        // Inner border paints white pixels along photo top edge
        let geometry = calculate_geometry(300, 200, &document);
        let scale = output_scale(300, &geometry, &test_settings(root.path()));
        let bx = ((geometry.photo.x + geometry.photo.width * 0.5) * scale).round() as u32;
        let by = (geometry.photo.y * scale + 1.0).round() as u32;
        assert!(rendered.get_pixel(bx, by)[0] > 230);

        // Invalid shape/palette/mark options must be rejected
        let mut bad = document.clone();
        bad.layers[1].shape_options.as_mut().unwrap().width = 5000.0;
        assert!(validate_document(&bad).is_err());

        let mut bad_mark = document.clone();
        bad_mark.layers[3].mark_options.as_mut().unwrap().preset = Some("unknown-logo".into());
        assert!(validate_document(&bad_mark).is_err());
    }

    #[test]
    fn all_official_templates_validate_and_render_in_native_export() {
        let raw = include_str!("../../src/data/builtin-templates.json");
        let parsed: serde_json::Value = serde_json::from_str(raw).unwrap();
        let templates = parsed["templates"].as_array().unwrap();
        assert!(!templates.is_empty());

        let root = tempfile::tempdir().unwrap();
        let photo_path = root.path().join("demo.png");
        let source = RgbaImage::from_fn(240, 160, |x, y| {
            if x < 120 {
                Rgba([28, 56, 104, 255])
            } else if y < 80 {
                Rgba([220, 185, 130, 255])
            } else {
                Rgba([62, 128, 92, 255])
            }
        });
        source.save(&photo_path).unwrap();

        let overrides = HashMap::from([
            ("make".to_owned(), "FUJIFILM".to_owned()),
            ("model".to_owned(), "GFX100 II".to_owned()),
            ("camera".to_owned(), "FUJIFILM GFX100 II".to_owned()),
            ("lens".to_owned(), "GF55mmF1.7 R WR".to_owned()),
            ("focalLength".to_owned(), "55mm".to_owned()),
            ("aperture".to_owned(), "f/1.7".to_owned()),
            ("shutter".to_owned(), "1/500s".to_owned()),
            ("iso".to_owned(), "ISO100".to_owned()),
            ("capturedAt".to_owned(), "2026:08:22 18:42:10".to_owned()),
        ]);
        let settings = ExportSettings {
            size: "long-edge".into(),
            long_edge: 800,
            ..test_settings(root.path())
        };

        let render_ids = [
            "curated-minimal-classic-bar",
            "curated-film-35mm-contact",
            "curated-editorial-jp-vertical",
            "curated-editorial-pantone-card",
            "curated-blur-cinema-palette",
            "curated-dark-studio-spec",
            "curated-social-4x5-palette",
            "curated-lab-shot-on",
            "curated-minimal-rag",
            "curated-editorial-ink",
        ];

        for entry in templates {
            crate::templates::validate_optional_metadata(entry).unwrap();
            let id = entry["id"].as_str().unwrap();
            for orient in ["landscape", "portrait"] {
                let doc: EditorDocument =
                    serde_json::from_value(entry["layouts"][orient].clone()).unwrap();
                validate_document(&doc)
                    .unwrap_or_else(|e| panic!("Official template {id}/{orient} failed: {e}"));
                if orient == "landscape" && render_ids.contains(&id) {
                    let item = ExportItem {
                        source_revision: None,
                        contact_sheet: None,
                        path: photo_path.to_string_lossy().into_owned(),
                        document: doc,
                        overrides: overrides.clone(),
                        output_suffix: None,
                        crop: None,
                    };
                    let (_, w, h) = render_item(&item, &settings)
                        .unwrap_or_else(|e| panic!("Render failed for {id}: {e}"));
                    assert!(w > 200 && h > 200);
                }
            }
        }
    }
}
