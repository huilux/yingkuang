//! Check printed pairs against actual raster bounds. Retain one bit per pixel only
//! until the last candidate sharing that layer has been processed.
use super::{EditorDocument, RgbaImage, WatermarkLayer};
use std::collections::HashMap;

struct Mask<'a> {
    name: &'a str,
    x: i64,
    y: i64,
    w: i64,
    h: i64,
    bits: Vec<u64>,
}

fn threshold(layer: &WatermarkLayer) -> u8 {
    (42.0 * layer.opacity).ceil().max(1.0) as u8
}

impl<'a> Mask<'a> {
    fn new(layer: &'a WatermarkLayer, image: &RgbaImage, x: i64, y: i64) -> Self {
        let cutoff = threshold(layer);
        let mut bits = vec![0; (image.as_raw().len() / 4).div_ceil(64)];
        for (i, p) in image.pixels().enumerate() {
            if p[3] >= cutoff {
                bits[i / 64] |= 1 << (i % 64);
            }
        }
        Self {
            name: &layer.name,
            x,
            y,
            w: image.width() as i64,
            h: image.height() as i64,
            bits,
        }
    }

    fn touches(&self, image: &RgbaImage, x: i64, y: i64, cutoff: u8, canvas: (i64, i64)) -> bool {
        let x0 = x.max(self.x).max(0);
        let x1 = x
            .saturating_add(image.width() as i64)
            .min(self.x.saturating_add(self.w))
            .min(canvas.0);
        let y0 = y.max(self.y).max(0);
        let y1 = y
            .saturating_add(image.height() as i64)
            .min(self.y.saturating_add(self.h))
            .min(canvas.1);
        if x0 >= x1 || y0 >= y1 {
            return false;
        }
        for j in y0..y1 {
            for i in x0..x1 {
                let k = ((j - self.y) * self.w + (i - self.x)) as usize;
                if self.bits[k / 64] & (1 << (k % 64)) != 0
                    && image.get_pixel((i - x) as u32, (j - y) as u32)[3] >= cutoff
                {
                    return true;
                }
            }
        }
        false
    }
}

pub(super) struct InkCheck<'a> {
    canvas: (i64, i64),
    neighbors: HashMap<&'a str, Vec<&'a str>>,
    active: HashMap<&'a str, (Mask<'a>, usize)>,
}

impl<'a> InkCheck<'a> {
    pub(super) fn new(document: &'a EditorDocument, canvas: (i64, i64)) -> Self {
        let mut neighbors = HashMap::<&str, Vec<&str>>::new();
        for [a, b] in &document.ink_pairs {
            if a != b {
                neighbors.entry(a).or_default().push(b);
                neighbors.entry(b).or_default().push(a);
            }
        }
        Self {
            canvas,
            neighbors,
            active: HashMap::new(),
        }
    }
    pub(super) fn contains(&self, layer: &WatermarkLayer) -> bool {
        self.neighbors.contains_key(layer.id.as_str())
    }
    pub(super) fn check(
        &mut self,
        layer: &'a WatermarkLayer,
        image: &RgbaImage,
        x: i64,
        y: i64,
    ) -> Result<(), String> {
        let key = layer.id.as_str();
        let Some(others) = self.neighbors.remove(key) else {
            return Ok(());
        };
        let mut pending = 0;
        for id in others {
            if let Some((mask, remaining)) = self.active.get_mut(id) {
                if mask.touches(image, x, y, threshold(layer), self.canvas) {
                    return Err(format!(
                        "「{}」与「{}」在成品中重叠，请调整位置、占用范围或字号",
                        mask.name, layer.name
                    ));
                }
                *remaining -= 1;
                if *remaining == 0 {
                    self.active.remove(id);
                }
            } else if self.neighbors.contains_key(id) {
                pending += 1
            }
        }
        if pending > 0 {
            self.active
                .insert(key, (Mask::new(layer, image, x, y), pending));
        }
        Ok(())
    }
}
