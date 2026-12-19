//! Shape before measuring. Keep the same run boundaries, ink clearance and
//! line alignment as watermark-text.ts, at the requested export resolution.
use super::{
    FontRuns, MAX_TEXT_PIXELS, WatermarkLayer, css_font_scale, font_runs, text_ink_middle,
};
use ab_glyph::{Font, FontArc, Glyph, GlyphId, point};
use image::{Pixel, Rgba, RgbaImage, imageops};
use rustybuzz::{Face, UnicodeBuffer, Variation};
use std::collections::HashMap;

struct Run {
    font: FontArc,
    glyphs: Vec<Glyph>,
    // Glyph positions and ink bounds are relative to the run's baseline.
    x: f32,
    left: f32,
    right: f32,
    top: f32,
    bottom: f32,
}

pub(super) struct Line {
    runs: Vec<Run>,
    pub width: f32,
}

fn surface(width: f32, height: f32) -> Result<RgbaImage, String> {
    let (w, h) = (width.ceil() as u32, height.ceil() as u32);
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > MAX_TEXT_PIXELS {
        return Err("尺寸过大，请缩小字号或缩短内容".into());
    }
    Ok(RgbaImage::new(w, h))
}

impl Run {
    fn draw(&self, color: Rgba<u8>) -> Result<RgbaImage, String> {
        let mut image = surface(self.right - self.left + 4.0, self.bottom - self.top + 4.0)?;
        let origin = point(2.0 - self.left, 2.0 - self.top);
        for glyph in &self.glyphs {
            let mut positioned = glyph.clone();
            positioned.position += origin;
            let Some(outline) = self.font.outline_glyph(positioned) else {
                continue;
            };
            let bounds = outline.px_bounds();
            if bounds.width() * bounds.height() > MAX_TEXT_PIXELS as f32 {
                return Err("字形尺寸过大".into());
            }
            outline.draw(|x, y, coverage| {
                let x = (bounds.min.x as i64 + i64::from(x)) as u32;
                let y = (bounds.min.y as i64 + i64::from(y)) as u32;
                if let Some(pixel) = image.get_pixel_mut_checked(x, y) {
                    let mut ink = color;
                    ink[3] = (coverage.clamp(0.0, 1.0) * f32::from(color[3])).round() as u8;
                    pixel.blend(&ink);
                }
            });
        }
        Ok(image)
    }
}

pub(super) fn shape_line(
    (fonts, parts): FontRuns,
    size: f32,
    weight: u16,
    tracking: f32,
) -> Result<Line, String> {
    let faces = fonts
        .iter()
        .map(|font| {
            let mut face = Face::from_slice(font.font_data(), 0).ok_or("无法读取字体排版信息")?;
            face.set_variations(&[Variation {
                tag: ttf_parser::Tag::from_bytes(b"wght"),
                value: f32::from(weight),
            }]);
            Ok::<_, String>(face)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut runs = Vec::new();
    let mut cursor = 0.0_f32;
    let mut left = 0.0_f32;
    let mut right = 0.0_f32;
    let mut previous_face = None;
    let spacing = if tracking.abs() < 1e-6 {
        0.0
    } else {
        tracking * size
    };
    for (text, index) in parts {
        let font = &fonts[index];
        let face = &faces[index];
        let unit = size / face.units_per_em() as f32;
        let scale = css_font_scale(font, size);
        let mut run = Run {
            font: font.clone(),
            glyphs: Vec::new(),
            x: cursor,
            left: f32::INFINITY,
            right: f32::NEG_INFINITY,
            top: f32::INFINITY,
            bottom: f32::NEG_INFINITY,
        };
        let mut advance = 0.0;
        let mut place = |id: u16, dx: f32, dy: f32, width: f32| {
            let x = advance + dx;
            if let Some(b) = face.glyph_bounding_box(ttf_parser::GlyphId(id)) {
                run.left = run.left.min(x + f32::from(b.x_min) * unit);
                run.right = run.right.max(x + f32::from(b.x_max) * unit);
                run.top = run.top.min(dy - f32::from(b.y_max) * unit);
                run.bottom = run.bottom.max(dy - f32::from(b.y_min) * unit);
                run.glyphs
                    .push(GlyphId(id).with_scale_and_position(scale, point(x, dy)));
            }
            advance += width + spacing;
        };
        // Match the editor's shaping boundaries, including repeated spaces.
        // Each word shares the line's baseline and the same advance cursor.
        let individual =
            spacing != 0. || text.chars().any(|c| matches!(c, '\u{0300}'..='\u{036f}'));
        if !individual {
            for (i, word) in text.split(' ').enumerate() {
                if i != 0 {
                    let space = font.glyph_id(' ');
                    place(space.0, 0., 0., font.h_advance_unscaled(space) * unit);
                }
                if word.is_empty() {
                    continue;
                }
                let mut buffer = UnicodeBuffer::new();
                buffer.push_str(word);
                let shaped = rustybuzz::shape(face, &[], buffer);
                let glyphs = shaped.glyph_infos();
                for (i, (glyph, pos)) in glyphs.iter().zip(shaped.glyph_positions()).enumerate() {
                    let delta = glyphs
                        .get(i + 1)
                        .and_then(|next| {
                            super::variable_kerning::missing_advance(
                                face,
                                glyph.glyph_id as u16,
                                next.glyph_id as u16,
                                pos.x_advance,
                            )
                        })
                        .unwrap_or_default();
                    place(
                        glyph.glyph_id as u16,
                        pos.x_offset as f32 * unit,
                        -(pos.y_offset as f32) * unit,
                        (pos.x_advance as f32 + delta as f32) * unit,
                    );
                }
            }
        } else {
            // The editor explicitly positions individual characters for tracking.
            for ch in text.chars() {
                let id = font.glyph_id(ch);
                place(id.0, 0.0, 0.0, font.h_advance_unscaled(id) * unit);
            }
        }
        if !run.glyphs.is_empty() {
            if previous_face.is_some_and(|last| last != index) {
                cursor = cursor.max(right + size * 0.06 - run.left);
            }
            run.x = cursor;
            left = left.min(cursor + run.left);
            right = right.max(cursor + run.right);
            previous_face = Some(index);
            runs.push(run);
        }
        cursor += advance;
    }
    for run in &mut runs {
        run.x -= left;
    }
    Ok(Line {
        runs,
        width: (cursor - spacing).max(right) - left,
    })
}

pub(super) fn render(
    layer: &WatermarkLayer,
    text: &str,
    font: FontArc,
    size: f32,
    color: Rgba<u8>,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<RgbaImage, String> {
    let normalized = text
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace(['\t', '\u{b}', '\u{c}'], " ");
    if normalized.split('\n').count() > 40 {
        return Err("最多支持 40 行".into());
    }
    let step = size * layer.line_height.unwrap_or(1.0);
    let mut lines = Vec::new();
    let mut width = 0.0_f32;
    let mut tallest = step;
    for text in normalized.split('\n') {
        let parts = font_runs(
            text,
            font.clone(),
            &layer.font_family,
            layer.font_weight,
            fonts,
        )?;
        let line = shape_line(
            parts,
            size,
            layer.font_weight,
            layer.letter_spacing.unwrap_or(0.0),
        )?;
        width = width.max(line.width);
        for run in &line.runs {
            tallest = tallest.max(run.bottom - run.top);
        }
        lines.push(line);
    }
    let pad = 3.0 + (tallest - step) / 2.0;
    let mut image = surface(width + 6.0, step * lines.len() as f32 + 2.0 * pad)?;
    for (i, line) in lines.into_iter().enumerate() {
        let shift = match layer.text_align.as_deref() {
            Some("center") => (width - line.width) * 0.5,
            Some("right") => width - line.width,
            _ => 0.0,
        };
        for run in line.runs {
            let ink = run.draw(color)?;
            if let Some(middle) = text_ink_middle(&ink) {
                let x = 3.0 + shift + run.x + run.left - 2.0;
                let y = pad + (i as f32 + 0.5) * step - middle;
                imageops::overlay(&mut image, &ink, x.round() as i64, y.round() as i64);
            }
        }
    }
    if layer.opacity < 1.0 {
        for pixel in image.pixels_mut() {
            pixel[3] = (f32::from(pixel[3]) * layer.opacity).round() as u8;
        }
    }
    Ok(image)
}
