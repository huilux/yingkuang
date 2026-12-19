use super::{MAX_TEXT_PIXELS, parse_color};
use image::{
    Rgba, RgbaImage,
    imageops::{self, FilterType},
};
use serde::Deserialize;
use std::{collections::HashMap, sync::OnceLock};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ShapeOptions {
    pub kind: String,
    #[serde(default)]
    pub full_width: bool,
    pub width: f32,
    pub height: f32,
    #[serde(default)]
    pub stroke_width: Option<f32>,
    #[serde(default)]
    pub corner_radius: Option<f32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct PaletteOptions {
    pub count: usize,
    pub swatch_width: f32,
    pub swatch_height: f32,
    pub gap: f32,
    #[serde(default)]
    pub corner_radius: Option<f32>,
    #[serde(default)]
    pub border_width: Option<f32>,
    #[serde(default)]
    pub colors: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub(super) enum VectorPrimitive {
    Rect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        #[serde(default)]
        rx: Option<f32>,
        #[serde(default, rename = "strokeWidth")]
        stroke_width: Option<f32>,
    },
    Circle {
        cx: f32,
        cy: f32,
        r: f32,
        #[serde(default, rename = "strokeWidth")]
        stroke_width: Option<f32>,
    },
    Line {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
    },
    Polygon {
        points: Vec<[f32; 2]>,
        #[serde(default, rename = "strokeWidth")]
        stroke_width: Option<f32>,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MarkOptions {
    #[serde(default)]
    pub preset: Option<String>,
    pub width: f32,
    #[serde(default)]
    pub height: Option<f32>,
    #[serde(default)]
    pub primitives: Option<Vec<VectorPrimitive>>,
}

#[derive(Deserialize)]
struct VectorMarkDef {
    primitives: Vec<VectorPrimitive>,
}

fn preset_marks() -> &'static HashMap<String, VectorMarkDef> {
    static MARKS: OnceLock<HashMap<String, VectorMarkDef>> = OnceLock::new();
    MARKS.get_or_init(|| {
        serde_json::from_str(include_str!("../../../src/data/vector-marks.json"))
            .expect("valid built-in vector marks")
    })
}

pub(super) fn is_graphic_source(source: &str) -> bool {
    matches!(source, "shape" | "paletteStrip" | "vectorMark")
}

fn bounded(value: f32, min: f32, max: f32) -> bool {
    value.is_finite() && (min..=max).contains(&value)
}

fn valid_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}

pub(super) fn validate_shape_options(options: &ShapeOptions) -> bool {
    matches!(options.kind.as_str(), "line" | "rect" | "frame" | "dot")
        && (options.kind != "dot" || (!options.full_width && options.width == options.height))
        && bounded(
            options.width,
            1.0,
            if options.full_width { 30000.0 } else { 2000.0 },
        )
        && bounded(options.height, 1.0, 2000.0)
        && options.stroke_width.is_none_or(|v| bounded(v, 0.5, 40.0))
        && options.corner_radius.is_none_or(|v| bounded(v, 0.0, 200.0))
}

pub(super) fn validate_palette_options(options: &PaletteOptions) -> bool {
    (3..=8).contains(&options.count)
        && bounded(options.swatch_width, 8.0, 200.0)
        && bounded(options.swatch_height, 4.0, 120.0)
        && bounded(options.gap, 0.0, 60.0)
        && options.corner_radius.is_none_or(|v| bounded(v, 0.0, 60.0))
        && options.border_width.is_none_or(|v| bounded(v, 0.0, 6.0))
        && options.colors.as_ref().is_none_or(|colors| {
            (3..=8).contains(&colors.len()) && colors.iter().all(|c| valid_hex_color(c))
        })
}

fn validate_primitive(primitive: &VectorPrimitive) -> bool {
    match primitive {
        VectorPrimitive::Rect {
            x,
            y,
            width,
            height,
            rx,
            stroke_width,
        } => {
            bounded(*x, 0.0, 100.0)
                && bounded(*y, 0.0, 100.0)
                && bounded(*width, 0.5, 100.0)
                && bounded(*height, 0.5, 100.0)
                && rx.is_none_or(|v| bounded(v, 0.0, 50.0))
                && stroke_width.is_none_or(|v| bounded(v, 0.5, 24.0))
        }
        VectorPrimitive::Circle {
            cx,
            cy,
            r,
            stroke_width,
        } => {
            bounded(*cx, 0.0, 100.0)
                && bounded(*cy, 0.0, 100.0)
                && bounded(*r, 0.5, 50.0)
                && stroke_width.is_none_or(|v| bounded(v, 0.5, 24.0))
        }
        VectorPrimitive::Line {
            x1,
            y1,
            x2,
            y2,
            stroke_width,
        } => {
            bounded(*x1, 0.0, 100.0)
                && bounded(*y1, 0.0, 100.0)
                && bounded(*x2, 0.0, 100.0)
                && bounded(*y2, 0.0, 100.0)
                && bounded(*stroke_width, 0.5, 24.0)
        }
        VectorPrimitive::Polygon {
            points,
            stroke_width,
        } => {
            (3..=16).contains(&points.len())
                && points
                    .iter()
                    .all(|pt| bounded(pt[0], 0.0, 100.0) && bounded(pt[1], 0.0, 100.0))
                && stroke_width.is_none_or(|v| bounded(v, 0.5, 24.0))
        }
    }
}

pub(super) fn validate_mark_options(options: &MarkOptions) -> bool {
    bounded(options.width, 8.0, 600.0)
        && options.height.is_none_or(|v| bounded(v, 8.0, 600.0))
        && options
            .preset
            .as_deref()
            .is_none_or(|name| preset_marks().contains_key(name))
        && options.primitives.as_ref().is_none_or(|prims| {
            !prims.is_empty() && prims.len() <= 24 && prims.iter().all(validate_primitive)
        })
}

#[inline]
fn blend_pixel(image: &mut RgbaImage, x: u32, y: u32, color: Rgba<u8>, coverage: f32) {
    if coverage <= 0.0 {
        return;
    }
    let src_a = (color[3] as f32 / 255.0) * coverage.clamp(0.0, 1.0);
    if src_a <= 0.0 {
        return;
    }
    let dst = image.get_pixel_mut(x, y);
    let dst_a = dst[3] as f32 / 255.0;
    let out_a = src_a + dst_a * (1.0 - src_a);
    if out_a <= 0.0 {
        return;
    }
    for c in 0..3 {
        let premul = color[c] as f32 * src_a + dst[c] as f32 * dst_a * (1.0 - src_a);
        dst[c] = (premul / out_a).round().clamp(0.0, 255.0) as u8;
    }
    dst[3] = (out_a * 255.0).round().clamp(0.0, 255.0) as u8;
}

#[inline]
fn sdf_round_rect(px: f32, py: f32, x: f32, y: f32, w: f32, h: f32, r: f32) -> f32 {
    let hw = w * 0.5;
    let hh = h * 0.5;
    let cx = x + hw;
    let cy = y + hh;
    let r = r.clamp(0.0, hw.min(hh));
    let qx = (px - cx).abs() - (hw - r);
    let qy = (py - cy).abs() - (hh - r);
    qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r
}

pub(super) fn draw_photo_inner_border(
    photo: &mut RgbaImage,
    border_px: f32,
    radius_px: f32,
    color: Rgba<u8>,
) {
    if border_px <= 0.0 {
        return;
    }
    let (width, height) = photo.dimensions();
    if width == 0 || height == 0 {
        return;
    }
    let w = width as f32;
    let h = height as f32;
    let bw = border_px.min(w * 0.5).min(h * 0.5);
    let outer_r = radius_px.clamp(0.0, w * 0.5).min(h * 0.5);
    let inner_r = (outer_r - bw).max(0.0);
    let inner_w = (w - 2.0 * bw).max(0.0);
    let inner_h = (h - 2.0 * bw).max(0.0);
    let skip_margin = (bw + outer_r + 2.0).ceil() as u32;

    for y in 0..height {
        let py = y as f32 + 0.5;
        let in_y_core = y >= skip_margin && y + skip_margin < height;
        for x in 0..width {
            if in_y_core && x >= skip_margin && x + skip_margin < width {
                continue;
            }
            let px = x as f32 + 0.5;
            let sd_outer = sdf_round_rect(px, py, 0.0, 0.0, w, h, outer_r);
            let outer_cov = (0.5 - sd_outer).clamp(0.0, 1.0);
            if outer_cov <= 0.0 {
                continue;
            }
            let sd_inner = sdf_round_rect(px, py, bw, bw, inner_w, inner_h, inner_r);
            let inner_outside = (0.5 + sd_inner).clamp(0.0, 1.0);
            let cov = outer_cov * inner_outside;
            if cov > 0.0 {
                blend_pixel(photo, x, y, color, cov);
            }
        }
    }
}

#[derive(Clone, Copy)]
struct RoundRect {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
}

fn draw_round_rect_fill(img: &mut RgbaImage, rect: RoundRect, color: Rgba<u8>) {
    let RoundRect { x, y, w, h, r } = rect;
    let min_x = (x - 1.0).floor().max(0.0) as u32;
    let min_y = (y - 1.0).floor().max(0.0) as u32;
    let max_x = (x + w + 1.0).ceil().min(img.width() as f32) as u32;
    let max_y = (y + h + 1.0).ceil().min(img.height() as f32) as u32;
    for py_i in min_y..max_y {
        let py = py_i as f32 + 0.5;
        for px_i in min_x..max_x {
            let px = px_i as f32 + 0.5;
            let sd = sdf_round_rect(px, py, x, y, w, h, r);
            let cov = (0.5 - sd).clamp(0.0, 1.0);
            if cov > 0.0 {
                blend_pixel(img, px_i, py_i, color, cov);
            }
        }
    }
}

fn draw_round_rect_stroke(
    img: &mut RgbaImage,
    rect: RoundRect,
    stroke_width: f32,
    color: Rgba<u8>,
) {
    let RoundRect { x, y, w, h, r } = rect;
    let half = stroke_width * 0.5;
    let min_x = (x - half - 1.5).floor().max(0.0) as u32;
    let min_y = (y - half - 1.5).floor().max(0.0) as u32;
    let max_x = (x + w + half + 1.5).ceil().min(img.width() as f32) as u32;
    let max_y = (y + h + half + 1.5).ceil().min(img.height() as f32) as u32;
    for py_i in min_y..max_y {
        let py = py_i as f32 + 0.5;
        for px_i in min_x..max_x {
            let px = px_i as f32 + 0.5;
            let sd = sdf_round_rect(px, py, x, y, w, h, r);
            let d = sd.abs() - half;
            let cov = (0.5 - d).clamp(0.0, 1.0);
            if cov > 0.0 {
                blend_pixel(img, px_i, py_i, color, cov);
            }
        }
    }
}

fn draw_circle_aa(
    img: &mut RgbaImage,
    cx: f32,
    cy: f32,
    r: f32,
    stroke_width: Option<f32>,
    color: Rgba<u8>,
) {
    let pad = stroke_width.map_or(1.5, |sw| sw * 0.5 + 1.5);
    let min_x = (cx - r - pad).floor().max(0.0) as u32;
    let min_y = (cy - r - pad).floor().max(0.0) as u32;
    let max_x = (cx + r + pad).ceil().min(img.width() as f32) as u32;
    let max_y = (cy + r + pad).ceil().min(img.height() as f32) as u32;
    for py_i in min_y..max_y {
        let py = py_i as f32 + 0.5;
        for px_i in min_x..max_x {
            let px = px_i as f32 + 0.5;
            let dist = (px - cx).hypot(py - cy) - r;
            let d = match stroke_width {
                Some(sw) => dist.abs() - sw * 0.5,
                None => dist,
            };
            let cov = (0.5 - d).clamp(0.0, 1.0);
            if cov > 0.0 {
                blend_pixel(img, px_i, py_i, color, cov);
            }
        }
    }
}

#[inline]
fn segment_distance(px: f32, py: f32, x1: f32, y1: f32, x2: f32, y2: f32) -> f32 {
    let dx = x2 - x1;
    let dy = y2 - y1;
    let len2 = dx * dx + dy * dy;
    let t = if len2 > 1e-8 {
        (((px - x1) * dx + (py - y1) * dy) / len2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (px - (x1 + t * dx)).hypot(py - (y1 + t * dy))
}

fn draw_line_aa(
    img: &mut RgbaImage,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    stroke_width: f32,
    color: Rgba<u8>,
) {
    let half = stroke_width * 0.5;
    let pad = half + 1.5;
    let min_x = (x1.min(x2) - pad).floor().max(0.0) as u32;
    let min_y = (y1.min(y2) - pad).floor().max(0.0) as u32;
    let max_x = (x1.max(x2) + pad).ceil().min(img.width() as f32) as u32;
    let max_y = (y1.max(y2) + pad).ceil().min(img.height() as f32) as u32;
    for py_i in min_y..max_y {
        let py = py_i as f32 + 0.5;
        for px_i in min_x..max_x {
            let px = px_i as f32 + 0.5;
            let dist = segment_distance(px, py, x1, y1, x2, y2) - half;
            let cov = (0.5 - dist).clamp(0.0, 1.0);
            if cov > 0.0 {
                blend_pixel(img, px_i, py_i, color, cov);
            }
        }
    }
}

fn draw_polygon_aa(
    img: &mut RgbaImage,
    pts: &[(f32, f32)],
    stroke_width: Option<f32>,
    color: Rgba<u8>,
) {
    if pts.len() < 3 {
        return;
    }
    let pad = stroke_width.map_or(1.5, |sw| sw * 0.5 + 1.5);
    let min_x = pts
        .iter()
        .map(|p| p.0)
        .fold(f32::INFINITY, f32::min)
        .sub_floor_clamped(pad);
    let min_y = pts
        .iter()
        .map(|p| p.1)
        .fold(f32::INFINITY, f32::min)
        .sub_floor_clamped(pad);
    let max_x = (pts.iter().map(|p| p.0).fold(f32::NEG_INFINITY, f32::max) + pad)
        .ceil()
        .min(img.width() as f32) as u32;
    let max_y = (pts.iter().map(|p| p.1).fold(f32::NEG_INFINITY, f32::max) + pad)
        .ceil()
        .min(img.height() as f32) as u32;

    for py_i in min_y..max_y {
        let py = py_i as f32 + 0.5;
        for px_i in min_x..max_x {
            let px = px_i as f32 + 0.5;
            let mut min_dist = f32::INFINITY;
            let mut inside = false;
            let mut j = pts.len() - 1;
            for i in 0..pts.len() {
                let (xi, yi) = pts[i];
                let (xj, yj) = pts[j];
                min_dist = min_dist.min(segment_distance(px, py, xi, yi, xj, yj));
                if ((yi > py) != (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
                    inside = !inside;
                }
                j = i;
            }
            let d = match stroke_width {
                Some(sw) => min_dist - sw * 0.5,
                None => {
                    if inside {
                        -min_dist
                    } else {
                        min_dist
                    }
                }
            };
            let cov = (0.5 - d).clamp(0.0, 1.0);
            if cov > 0.0 {
                blend_pixel(img, px_i, py_i, color, cov);
            }
        }
    }
}

trait FloorClamped {
    fn sub_floor_clamped(self, pad: f32) -> u32;
}
impl FloorClamped for f32 {
    fn sub_floor_clamped(self, pad: f32) -> u32 {
        (self - pad).floor().max(0.0) as u32
    }
}

/// Extract dominant photo palette matching `photoPalette` in `src/photo-colors.ts`.
pub(super) fn extract_photo_palette(photo: &RgbaImage, count: usize) -> Vec<Rgba<u8>> {
    let target = count.clamp(1, 8);
    let sampled = imageops::resize(photo, 64, 64, FilterType::Triangle);
    let mut buckets: HashMap<u16, (u64, u64, u64, u64)> = HashMap::new();
    for pixel in sampled.pixels() {
        if pixel[3] < 128 {
            continue;
        }
        let r = pixel[0] as u64;
        let g = pixel[1] as u64;
        let b = pixel[2] as u64;
        let key =
            ((pixel[0] as u16 >> 5) * 64) + ((pixel[1] as u16 >> 5) * 8) + (pixel[2] as u16 >> 5);
        let entry = buckets.entry(key).or_insert((0, 0, 0, 0));
        entry.0 += 1;
        entry.1 += r;
        entry.2 += g;
        entry.3 += b;
    }
    let mut sorted: Vec<_> = buckets.into_iter().collect();
    sorted.sort_by(|a, b| b.1.0.cmp(&a.1.0).then_with(|| a.0.cmp(&b.0)));

    let mut colors: Vec<[i32; 3]> = Vec::with_capacity(target);
    for min_dist in [48_i32, 24, 0] {
        let threshold = min_dist * min_dist;
        for &(_, (cnt, r, g, b)) in &sorted {
            let color = [
                (r as f64 / cnt as f64).round() as i32,
                (g as f64 / cnt as f64).round() as i32,
                (b as f64 / cnt as f64).round() as i32,
            ];
            let far_enough = colors.iter().all(|other| {
                let dr = color[0] - other[0];
                let dg = color[1] - other[1];
                let db = color[2] - other[2];
                dr * dr + dg * dg + db * db >= threshold
            });
            if far_enough {
                if min_dist == 0 && colors.contains(&color) {
                    continue;
                }
                colors.push(color);
            }
            if colors.len() == target {
                break;
            }
        }
        if colors.len() == target {
            break;
        }
    }
    colors
        .into_iter()
        .map(|c| Rgba([c[0] as u8, c[1] as u8, c[2] as u8, 255]))
        .collect()
}

const FALLBACK_PALETTE: &[[u8; 3]] = &[
    [0x2A, 0x36, 0x3B],
    [0x56, 0x6E, 0x7A],
    [0x8F, 0xA3, 0xAD],
    [0xC4, 0xB4, 0x9A],
    [0xE6, 0xDE, 0xC8],
    [0x3B, 0x4A, 0x52],
    [0x9D, 0x84, 0x68],
    [0xD9, 0xD2, 0xC5],
];

fn resolve_mark_primitives(layer: &super::WatermarkLayer) -> &[VectorPrimitive] {
    let custom_prims = layer
        .mark_options
        .as_ref()
        .and_then(|m| m.primitives.as_deref());
    let preset_name = layer
        .mark_options
        .as_ref()
        .and_then(|m| m.preset.as_deref())
        .unwrap_or("aperture");
    match custom_prims {
        Some(list) if !list.is_empty() => list,
        _ => preset_marks()
            .get(preset_name)
            .or_else(|| preset_marks().get("aperture"))
            .map(|d| d.primitives.as_slice())
            .unwrap_or(&[]),
    }
}

pub(super) fn render_graphic_layer(
    layer: &super::WatermarkLayer,
    scale: f32,
    photo_palette: &[Rgba<u8>],
    center: (f32, f32),
) -> Result<RgbaImage, String> {
    let opacity = layer.opacity.clamp(0.0, 1.0);
    let alpha = (opacity * 255.0).round() as u8;
    let color = parse_color(&layer.color, 255);

    let (width_f, height_f) = match layer.source.as_str() {
        "shape" => {
            let (w, h) = layer
                .shape_options
                .as_ref()
                .map_or((240.0, 2.0), |s| (s.width, s.height));
            if layer
                .shape_options
                .as_ref()
                .is_some_and(|s| s.kind == "dot")
            {
                let diameter = (w * scale).max(2.0);
                (diameter, diameter)
            } else {
                (w * scale, h * scale)
            }
        }
        "paletteStrip" => {
            let (count, sw, sh, gap) = layer
                .palette_options
                .as_ref()
                .map_or((5, 44.0, 16.0, 8.0), |p| {
                    (p.count, p.swatch_width, p.swatch_height, p.gap)
                });
            let total_w = count as f32 * sw + count.saturating_sub(1) as f32 * gap;
            (total_w * scale, sh * scale)
        }
        "vectorMark" => {
            let (w, h) = layer
                .mark_options
                .as_ref()
                .map_or((48.0, 48.0), |m| (m.width, m.height.unwrap_or(m.width)));
            (w * scale, h * scale)
        }
        _ => return Err("不支持的图形图层类型".into()),
    };

    let pad = if layer.source == "vectorMark" {
        let avg = ((width_f / 100.0) + (height_f / 100.0)) * 0.5;
        let max_sw = resolve_mark_primitives(layer)
            .iter()
            .filter_map(|p| match p {
                VectorPrimitive::Rect { stroke_width, .. }
                | VectorPrimitive::Circle { stroke_width, .. }
                | VectorPrimitive::Polygon { stroke_width, .. } => *stroke_width,
                VectorPrimitive::Line { stroke_width, .. } => Some(*stroke_width),
            })
            .fold(0.0_f32, f32::max);
        ((max_sw * avg * 0.5).ceil() as u32).saturating_add(2)
    } else {
        2_u32
    };
    let base_w = width_f.ceil().max(1.0) as u32;
    let base_h = height_f.ceil().max(1.0) as u32;
    let img_w = base_w.saturating_add(pad * 2);
    let img_h = base_h.saturating_add(pad * 2);
    if img_w > 30_000 || img_h > 30_000 || u64::from(img_w) * u64::from(img_h) > MAX_TEXT_PIXELS {
        return Err(format!("图形图层“{}”尺寸过大", layer.name));
    }
    let mut img = RgbaImage::new(img_w, img_h);
    let ox = pad as f32;
    let oy = pad as f32;

    match layer.source.as_str() {
        "shape" => {
            let kind = layer
                .shape_options
                .as_ref()
                .map_or("line", |s| s.kind.as_str());
            let radius = layer
                .shape_options
                .as_ref()
                .and_then(|s| s.corner_radius)
                .unwrap_or(0.0)
                * scale;
            let r = radius.min(width_f * 0.5).min(height_f * 0.5);
            if kind == "dot" {
                // Preserve Canvas's subpixel circle center. Compensate for
                // the integer overlay origin before rotating the square tile.
                let side = img_w as f32;
                let x = center.0 - (center.0 - side / 2.).round();
                let y = center.1 - (center.1 - side / 2.).round();
                let (cx, cy) = match layer.rotation {
                    // If an already frozen layout is downsampled below the
                    // physical floor, keep the new two-pixel footprint tight.
                    _ if layer
                        .shape_options
                        .as_ref()
                        .is_some_and(|s| s.width * scale < 2.) =>
                    {
                        (side / 2., side / 2.)
                    }
                    90 => (y, side - x),
                    -90 => (side - y, x),
                    _ => (x, y),
                };
                draw_circle_aa(&mut img, cx, cy, width_f * 0.5, None, color);
            } else if kind == "frame" {
                let sw = (layer
                    .shape_options
                    .as_ref()
                    .and_then(|s| s.stroke_width)
                    .unwrap_or(2.0)
                    * scale)
                    .min(width_f * 0.5)
                    .min(height_f * 0.5);
                draw_round_rect_stroke(
                    &mut img,
                    RoundRect {
                        x: ox + sw * 0.5,
                        y: oy + sw * 0.5,
                        w: (width_f - sw).max(0.0),
                        h: (height_f - sw).max(0.0),
                        r: (r - sw * 0.5).max(0.0),
                    },
                    sw,
                    color,
                );
            } else {
                draw_round_rect_fill(
                    &mut img,
                    RoundRect {
                        x: ox,
                        y: oy,
                        w: width_f,
                        h: height_f,
                        r,
                    },
                    color,
                );
            }
        }
        "paletteStrip" => {
            let count = layer.palette_options.as_ref().map_or(5, |p| p.count);
            let sw = layer
                .palette_options
                .as_ref()
                .map_or(44.0, |p| p.swatch_width)
                * scale;
            let sh = layer
                .palette_options
                .as_ref()
                .map_or(16.0, |p| p.swatch_height)
                * scale;
            let gap = layer.palette_options.as_ref().map_or(8.0, |p| p.gap) * scale;
            let r = (layer
                .palette_options
                .as_ref()
                .and_then(|p| p.corner_radius)
                .unwrap_or(2.0)
                * scale)
                .min(sw * 0.5)
                .min(sh * 0.5);
            let bw = layer
                .palette_options
                .as_ref()
                .and_then(|p| p.border_width)
                .unwrap_or(0.0)
                * scale;

            let explicit: Vec<Rgba<u8>> = layer
                .palette_options
                .as_ref()
                .and_then(|p| p.colors.as_ref())
                .map(|list| list.iter().map(|c| parse_color(c, 255)).collect())
                .unwrap_or_default();
            let source_colors: Vec<Rgba<u8>> = if !explicit.is_empty() {
                explicit
            } else if !photo_palette.is_empty() {
                photo_palette.to_vec()
            } else {
                FALLBACK_PALETTE
                    .iter()
                    .map(|c| Rgba([c[0], c[1], c[2], 255]))
                    .collect()
            };

            for i in 0..count {
                let swatch_color = source_colors[i % source_colors.len()];
                let sx = ox + i as f32 * (sw + gap);
                draw_round_rect_fill(
                    &mut img,
                    RoundRect {
                        x: sx,
                        y: oy,
                        w: sw,
                        h: sh,
                        r,
                    },
                    swatch_color,
                );
                if bw > 0.0 {
                    let cbw = bw.min(sw * 0.5).min(sh * 0.5);
                    draw_round_rect_stroke(
                        &mut img,
                        RoundRect {
                            x: sx + cbw * 0.5,
                            y: oy + cbw * 0.5,
                            w: (sw - cbw).max(0.0),
                            h: (sh - cbw).max(0.0),
                            r: (r - cbw * 0.5).max(0.0),
                        },
                        cbw,
                        color,
                    );
                }
            }
        }
        "vectorMark" => {
            let sx = width_f / 100.0;
            let sy = height_f / 100.0;
            let avg = (sx + sy) * 0.5;
            let prims = resolve_mark_primitives(layer);

            for prim in prims {
                match prim {
                    VectorPrimitive::Rect {
                        x,
                        y,
                        width,
                        height,
                        rx,
                        stroke_width,
                    } => {
                        let px = ox + x * sx;
                        let py = oy + y * sy;
                        let pw = width * sx;
                        let ph = height * sy;
                        let pr = (rx.unwrap_or(0.0) * avg).min(pw * 0.5).min(ph * 0.5);
                        let rect = RoundRect {
                            x: px,
                            y: py,
                            w: pw,
                            h: ph,
                            r: pr,
                        };
                        if let Some(sw) = stroke_width {
                            draw_round_rect_stroke(&mut img, rect, sw * avg, color);
                        } else {
                            draw_round_rect_fill(&mut img, rect, color);
                        }
                    }
                    VectorPrimitive::Circle {
                        cx,
                        cy,
                        r,
                        stroke_width,
                    } => {
                        draw_circle_aa(
                            &mut img,
                            ox + cx * sx,
                            oy + cy * sy,
                            r * avg,
                            stroke_width.map(|sw| sw * avg),
                            color,
                        );
                    }
                    VectorPrimitive::Line {
                        x1,
                        y1,
                        x2,
                        y2,
                        stroke_width,
                    } => {
                        draw_line_aa(
                            &mut img,
                            ox + x1 * sx,
                            oy + y1 * sy,
                            ox + x2 * sx,
                            oy + y2 * sy,
                            stroke_width * avg,
                            color,
                        );
                    }
                    VectorPrimitive::Polygon {
                        points,
                        stroke_width,
                    } => {
                        let mapped: Vec<(f32, f32)> = points
                            .iter()
                            .map(|pt| (ox + pt[0] * sx, oy + pt[1] * sy))
                            .collect();
                        draw_polygon_aa(&mut img, &mapped, stroke_width.map(|sw| sw * avg), color);
                    }
                }
            }
        }
        _ => {}
    }

    if alpha < 255 {
        for pixel in img.pixels_mut() {
            pixel[3] = ((pixel[3] as f32 * opacity).round()).clamp(0.0, 255.0) as u8;
        }
    }
    Ok(img)
}
