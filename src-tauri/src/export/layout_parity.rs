//! Compare editor pixels with the separately resolved export request. Each
//! layer is rendered in isolation so another layer cannot conceal a collision.
use super::{
    ExifSnapshot, ExportItem, RgbaImage, calculate_geometry, draw_layers, validate_document,
};
use serde::Deserialize;
use std::{collections::HashMap, fs, path::PathBuf};

#[derive(Clone, Copy, Deserialize)]
struct Raster {
    width: u32,
    height: u32,
    quality: u8,
}

#[derive(Deserialize)]
struct Sample {
    key: String,
    width: u32,
    height: u32,
    request: ExportItem,
    boxes: HashMap<String, [i32; 4]>,
    scaled: bool,
    encoded: bool,
    raster: Option<Raster>,
}

#[test]
#[ignore = "requires WebKit ink measurements from scripts/render-parity.py"]
fn compare_template_ink() {
    let folder = PathBuf::from(std::env::var("YINGKUANG_PARITY_DIR").unwrap());
    let input = fs::File::open(folder.join("template-ink.json")).unwrap();
    let samples: Vec<Sample> = serde_json::from_reader(std::io::BufReader::new(input)).unwrap();
    assert!(!samples.is_empty());
    let mut fonts = HashMap::new();
    let (mut text_count, mut scaled_count, mut dot_count, mut encoded_count) = (0, 0, 0, 0);
    let mut renderer = super::ExportRenderer::default();
    let mut worst = (0.0_f32, 0.0_f32, 0.0_f32);
    for sample in samples {
        let mut item = sample.request;
        let key = sample.key;
        validate_document(&item.document).unwrap_or_else(|msg| panic!("{key}: {msg}"));
        let geometry = calculate_geometry(sample.width, sample.height, &item.document);
        if sample.encoded {
            encoded_count += check_encoded_dots(
                &key,
                &folder,
                item.clone(),
                &mut renderer,
                sample.height,
                sample.raster.unwrap_or(Raster {
                    width: 480,
                    height: 203,
                    quality: 80,
                }),
            );
            item.document.layers.retain(|l| {
                l.visible
                    && super::region_enabled(&l.region, &item.document.regions)
                    && !(l.source == "custom" && l.custom_value.trim().is_empty())
                    && !l
                        .shape_options
                        .as_ref()
                        .is_some_and(|s| s.full_width && s.kind == "rect")
            });
        }
        let layers = std::mem::take(&mut item.document.layers);
        assert_eq!(layers.len(), sample.boxes.len(), "{key}");
        let targets: &[u32] = if let Some(size) = sample.raster {
            &[0, size.width]
        } else if sample.scaled {
            &[0, 480, 1080, 3840]
        } else {
            &[0]
        };
        for &target in targets {
            let scale = if target == 0 {
                1.0
            } else {
                scaled_count += 1;
                target as f32 / geometry.width.max(geometry.height)
            };
            let mut occupied = HashMap::new();
            for layer in &layers {
                let id = &layer.id;
                let [left, top, right, bottom] = sample.boxes[id].map(|value| value as f32);
                // Keep an integer pixel translation even at non-integer scales.
                let guard = (16.0 * scale.max(1.0)).ceil() as i32;
                let (x0, y0) = (
                    (left * scale).floor() as i32 - guard,
                    (top * scale).floor() as i32 - guard,
                );
                let mut local = geometry.clone();
                let area = local.regions.get_mut(layer.region.as_str()).unwrap();
                area.x -= x0 as f32 / scale;
                area.y -= y0 as f32 / scale;
                let w = ((right - left + 1.0) * scale).ceil() as u32 + 2 * guard as u32;
                let h = ((bottom - top + 1.0) * scale).ceil() as u32 + 2 * guard as u32;
                let mut image = RgbaImage::new(w, h);
                item.document.layers = vec![layer.clone()];
                draw_layers(
                    &mut image,
                    &item,
                    &ExifSnapshot::default(),
                    &local,
                    scale,
                    &mut fonts,
                )
                .unwrap_or_else(|msg| panic!("{key}/{id}: {msg}"));

                let threshold = (42.0 * layer.opacity).ceil().max(1.0) as u8;
                let dot = is_dot(layer);
                if dot {
                    let peak = image.pixels().map(|p| p[3]).max().unwrap();
                    let mass: u32 = image.pixels().map(|p| u32::from(p[3])).sum();
                    assert!(
                        f32::from(peak) >= 160. * layer.opacity
                            && mass as f32 >= 600. * layer.opacity,
                        "{key}/{id}@{target}: faint separator, peak={peak} coverage={mass}"
                    );
                    if target == 0 {
                        dot_count += 1;
                    }
                }
                let (mut l, mut t, mut r, mut b) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
                for (x, y, pixel) in image.enumerate_pixels() {
                    if pixel[3] < threshold {
                        continue;
                    }
                    let (x, y) = (x0 + x as i32, y0 + y as i32);
                    l = l.min(x);
                    t = t.min(y);
                    r = r.max(x);
                    b = b.max(y);
                    if let Some(other) = occupied.insert((x, y), id.as_str()) {
                        panic!("{key}@{target}: {id} overlaps {other} at {x},{y}");
                    }
                }
                assert!(l <= r && t <= b, "{key}/{id}@{target}: missing native ink");
                let full_rule = layer
                    .shape_options
                    .as_ref()
                    .is_some_and(|s| s.kind == "line" && s.full_width);
                assert!(
                    t >= -1
                        && b as f32 <= geometry.height * scale + 1.0
                        && (full_rule || (l >= -1 && r as f32 <= geometry.width * scale + 1.0)),
                    "{key}/{id}@{target}: outside canvas"
                );
                if layer.source == "custom" || dot {
                    // Compare pixel edges, allowing for raster rounding in the
                    // lower-resolution of the two images. At 1x this is exact.
                    let unit = scale.max(1.0);
                    let dw = ((r - l + 1) as f32 - (right - left + 1.0) * scale).abs() / unit;
                    let dh = ((b - t + 1) as f32 - (bottom - top + 1.0) * scale).abs() / unit;
                    let dx = (l + r + 1) as f32 - (left + right + 1.0) * scale;
                    let dy = (t + b + 1) as f32 - (top + bottom + 1.0) * scale;
                    let dc = dx.hypot(dy) / (2.0 * unit);
                    if target == 0 {
                        if !dot {
                            text_count += 1;
                        }
                        worst = (worst.0.max(dw), worst.1.max(dh), worst.2.max(dc));
                    }
                    assert!(
                        dw <= 4.0 && dh <= 4.0 && dc <= 3.0,
                        "{key}/{id}@{target}: preview {left},{top},{right},{bottom}, native {l},{t},{r},{b}, errors {dw}/{dh}/{dc}"
                    );
                }
            }
        }
    }
    assert!(scaled_count > 0 && dot_count > 0 && encoded_count >= 76);
    println!(
        "Compared {text_count} text layers and {scaled_count} scaled layouts. Largest 1x width, height and center errors: {worst:?}. {dot_count} vector dots, {encoded_count} individually toggled in PNG or JPEG 1/80/92"
    );
}

fn is_dot(layer: &super::WatermarkLayer) -> bool {
    layer
        .shape_options
        .as_ref()
        .is_some_and(|s| s.kind == "dot")
}

// A nonzero alpha mask alone does not guarantee that the JPEG encoder
// keeps the mark. Toggle exactly one layer without reflowing its neighbours.
fn check_encoded_dots(
    key: &str,
    folder: &std::path::Path,
    mut item: ExportItem,
    renderer: &mut super::ExportRenderer,
    source_height: u32,
    raster: Raster,
) -> usize {
    let mut settings = super::tests::test_settings(folder);
    settings.size = "exact".into();
    settings.width = Some(raster.width);
    settings.height = Some(raster.height);
    item.path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../public/demo.jpg")
        .to_string_lossy()
        .into_owned();
    item.crop = Some(super::PhotoCrop {
        x: 0.,
        y: (1280. - f64::from(source_height)) / 2560.,
        width: 1.,
        height: f64::from(source_height) / 1280.,
        rotation: 0.,
    });
    let geometry = super::output_geometry(1920, source_height, &item.document, &settings);
    let scale = super::output_scale(1920, &geometry, &settings);
    let formats = if raster.quality == 1 {
        vec![("jpeg", 1)]
    } else {
        vec![("png", 92), ("jpeg", 80), ("jpeg", 92)]
    };
    let render = |job: &ExportItem, renderer: &mut super::ExportRenderer| {
        let (image, w, h) = super::render_item_with_renderer(job, &settings, renderer).unwrap();
        assert_eq!((w, h), (raster.width, raster.height));
        formats
            .iter()
            .map(|&(format, quality)| {
                let path = folder.join(format!("dot-{quality}.{format}"));
                let mut options = super::tests::test_settings(folder);
                options.format = format.into();
                options.quality = quality;
                super::encode_image(image.clone(), &path, &options, vec![]).unwrap();
                image::open(&path).unwrap().to_rgb8()
            })
            .collect::<Vec<_>>()
    };
    let expected = render(&item, renderer);
    let mut count = 0;
    for (i, layer) in item.document.layers.iter().enumerate() {
        if !layer.visible || !is_dot(layer) {
            continue;
        }
        let mut off = item.clone();
        off.document.layers[i].visible = false;
        let control = render(&off, renderer);
        let area = &geometry.regions[layer.region.as_str()];
        let x = ((area.x + area.width * layer.x) * scale).round() as u32;
        let y = ((area.y + area.height * layer.y) * scale).round() as u32;
        for ((on, off), (format, quality)) in expected.iter().zip(control).zip(&formats) {
            let mut peak = 0;
            for v in y.saturating_sub(1)..(y + 1).min(on.height()) {
                for u in x.saturating_sub(1)..(x + 1).min(on.width()) {
                    let a = on.get_pixel(u, v);
                    let b = off.get_pixel(u, v);
                    for c in 0..3 {
                        peak = peak.max(a[c].abs_diff(b[c]));
                    }
                }
            }
            assert!(
                peak >= if *quality == 1 { 16 } else { 48 },
                "{key}/{} {format} {quality}: separator at {x},{y} too faint, peak={peak}",
                layer.id
            );
        }
        count += 1;
    }
    count
}

#[test]
#[ignore = "requires frozen grid requests from scripts/render-parity.py"]
fn compare_sheet_separators() {
    let folder = PathBuf::from(std::env::var("YINGKUANG_PARITY_DIR").unwrap());
    let file = fs::File::open(folder.join("sheets.json")).unwrap();
    let cases: Vec<(String, ExportItem)> = serde_json::from_reader(file).unwrap();
    assert_eq!(cases.len(), 3);
    let mut settings = super::tests::test_settings(&folder);
    settings.size = "original".into();
    settings.quality = 1;
    let mut renderer = super::ExportRenderer::default();
    let mut checked = 0;
    for (id, mut page) in cases {
        page.path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../public/demo.jpg")
            .to_string_lossy()
            .into_owned();
        page.contact_sheet.as_mut().unwrap().items[0]
            .path
            .clone_from(&page.path);
        super::contact_sheet::preflight(&page, &mut renderer.fonts).unwrap();
        let encode = |renderer: &mut super::ExportRenderer, item: &ExportItem| {
            let (image, _, _) =
                super::render_item_with_renderer(item, &settings, renderer).unwrap();
            let path = folder.join("one-cell.jpg");
            super::encode_image(image, &path, &settings, vec![]).unwrap();
            image::open(path).unwrap().into_rgb8()
        };
        let full = encode(&mut renderer, &page);
        for (i, layer) in page.contact_sheet.as_ref().unwrap().items[0]
            .document
            .layers
            .iter()
            .enumerate()
        {
            if !is_dot(layer) || !layer.visible {
                continue;
            }
            let mut off = page.clone();
            off.contact_sheet.as_mut().unwrap().items[0].document.layers[i].visible = false;
            let blank = encode(&mut renderer, &off);
            let peak = full
                .as_raw()
                .iter()
                .zip(blank.as_raw())
                .map(|(a, b)| a.abs_diff(*b))
                .max()
                .unwrap();
            assert!(peak >= 16, "{id}/{} lost to JPEG, peak={peak}", layer.id);
            checked += 1;
        }
    }
    assert_eq!(checked, 9);
}
