use super::*;
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ContactSheet {
    pub(super) layout: Layout,
    pub(super) items: Vec<ExportItem>,
    pub(super) start_index: usize,
}
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Layout {
    pub(super) columns: u32,
    pub(super) rows: u32,
    pub(super) width: u32,
    pub(super) height: u32,
    margin: u32,
    gap: u32,
    background: String,
    caption: bool,
    #[serde(default = "default_use_template")]
    use_template: bool,
    #[serde(default)]
    fit: Fit,
    #[serde(default)]
    source_layout: Option<SourceLayout>,
    #[serde(default)]
    cells: Vec<Cell>,
    #[serde(default)]
    overlay: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "lowercase")]
enum SourceLayout {
    Rows,
    Horizontal,
    Vertical,
}

// Explicit pixel rectangles let the editor and encoder share a layout. The
// focus in each cell is a fraction of the available crop or empty space.
#[derive(Debug, Clone, Deserialize)]
struct Cell {
    left: u32,
    top: u32,
    width: u32,
    height: u32,
    x: f64,
    y: f64,
    zoom: f64,
    fit: Fit,
}

impl Layout {
    fn cell(&self, index: usize) -> Cell {
        if let Some(cell) = self.cells.get(index) {
            return cell.clone();
        }
        let (width, height, _) = cell_size(self);
        Cell {
            left: self.margin + (index as u32 % self.columns) * (width + self.gap),
            top: self.margin + (index as u32 / self.columns) * (height + self.gap),
            width,
            height,
            x: 0.5,
            y: 0.5,
            zoom: 1.0,
            fit: self.fit.clone(),
        }
    }
}
#[derive(Debug, Clone, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Fit {
    #[default]
    Contain,
    Cover,
}
fn default_use_template() -> bool {
    true
}
fn source_item(item: &ExportItem, layout: &Layout) -> ExportItem {
    let mut item = item.clone();
    if !layout.use_template {
        item.document.layers.clear();
        let frame = &mut item.document.frame;
        frame.frame_type = "solid".into();
        frame.canvas_ratio = None;
        frame.padding_x = 0.0;
        frame.padding_y = 0.0;
        frame.radius = 0.0;
        frame.shadow = 0.0;
        frame.photo_border_width = None;
        frame.photo_border_color = None;
        for region in [
            &mut item.document.regions.top,
            &mut item.document.regions.bottom,
            &mut item.document.regions.left,
            &mut item.document.regions.right,
        ] {
            region.enabled = false;
        }
    }
    item
}
fn cell_size(layout: &Layout) -> (u32, u32, u32) {
    let caption = if layout.caption {
        (layout.width.min(layout.height) / 80).clamp(12, 32) + 12
    } else {
        0
    };
    (
        (layout
            .width
            .saturating_sub(layout.margin * 2 + (layout.columns - 1) * layout.gap))
            / layout.columns,
        (layout
            .height
            .saturating_sub(layout.margin * 2 + (layout.rows - 1) * layout.gap))
            / layout.rows,
        caption,
    )
}
pub(super) fn validate(sheet: &ContactSheet) -> Result<(), String> {
    let l = &sheet.layout;
    let from_sources = l.source_layout.is_some();
    // Source-sized compositions have one explicit placement per photo.
    // Their allocation is bounded by the same checks as a full size photo.
    validate_output_dimensions(l.width, l.height)?;
    if !(1..=6).contains(&l.columns)
        || !(1..=6).contains(&l.rows)
        || l.width < 64
        || l.height < 64
        || (!from_sources
            && (l.width > 12000
                || l.height > 12000
                || l.width as u64 * l.height as u64 > 64_000_000))
        || l.margin > 500
        || l.gap > 200
        || l.background.len() != 7
        || !l.background.starts_with('#')
        || !l.background.as_bytes()[1..]
            .iter()
            .all(u8::is_ascii_hexdigit)
    {
        return Err("拼图参数超出支持范围".into());
    }
    let (width, height, caption) = cell_size(l);
    if width < 64 || height.saturating_sub(caption) < 64 {
        return Err("拼图边距和间隔过大，照片单元至少须为 64 × 64 像素".into());
    }
    // A lead photo plus two strips is not a rectangular grid. Explicit
    // placements have their own per-cell bounds and overlap checks below.
    // Keep the 6 × 6 upper bound for fixed sheets and the exact legacy
    // capacity when placement is inferred from rows and columns.
    let capacity = if from_sources {
        10000
    } else if l.cells.is_empty() {
        (l.columns * l.rows) as usize
    } else {
        36
    };
    if sheet.items.is_empty()
        || sheet.items.len() > capacity
        || (from_sources && (l.cells.is_empty() || l.rows != 1 || l.columns != 1))
        || sheet.start_index > 10000
        || sheet.start_index + sheet.items.len() > 10000
        || sheet.items.iter().any(|item| item.contact_sheet.is_some())
    {
        return Err("拼图照片清单无效，不能嵌套拼图".into());
    }
    if !l.cells.is_empty() {
        if l.cells.len() != sheet.items.len() {
            return Err("拼图位置与照片数不一致".into());
        }
        for (index, cell) in l.cells.iter().enumerate() {
            let zoom = if !l.use_template && cell.fit == Fit::Cover {
                1.0..=4.0
            } else {
                0.2..=1.0
            };
            if cell.width < 64
                || cell.height < 64 + caption
                || cell.width > l.width
                || cell.height > l.height
                || cell.left > l.width - cell.width
                || cell.top > l.height - cell.height
                || !(0.0..=1.0).contains(&cell.x)
                || !(0.0..=1.0).contains(&cell.y)
                || !zoom.contains(&cell.zoom)
            {
                return Err("拼图位置或缩放超出有效范围".into());
            }
            // Adaptive strips may have hundreds of cells. Require ordered rows
            // with uniform heights so non-overlap is provable in linear time.
            if from_sources {
                let x_limit = l.width - l.margin;
                let y_limit = l.height - l.margin;
                if cell.left < l.margin
                    || cell.top < l.margin
                    || cell.left + cell.width > x_limit
                    || cell.top + cell.height > y_limit
                {
                    return Err("原片拼图的位置超出页边距".into());
                }
                let prev = index.checked_sub(1).and_then(|i| l.cells.get(i));
                let last = index + 1 == l.cells.len();
                let ordered = match prev {
                    None => cell.left == l.margin && cell.top == l.margin,
                    Some(old) if old.top == cell.top => {
                        !matches!(l.source_layout, Some(SourceLayout::Vertical))
                            && old.height == cell.height
                            && old.left + old.width + l.gap == cell.left
                    }
                    Some(old) => {
                        !matches!(l.source_layout, Some(SourceLayout::Horizontal))
                            && old.left + old.width == x_limit
                            && cell.left == l.margin
                            && old.top + old.height + l.gap == cell.top
                    }
                };
                if !ordered
                    || (last
                        && (cell.left + cell.width != x_limit || cell.top + cell.height != y_limit))
                {
                    return Err("原片拼图的排列或间隔无效".into());
                }
            } else if l.cells[..index].iter().any(|other| {
                cell.left < other.left + other.width
                    && other.left < cell.left + cell.width
                    && cell.top < other.top + other.height
                    && other.top < cell.top + cell.height
            }) {
                return Err("拼图格子不能相互覆盖".into());
            }
        }
    }
    for item in &sheet.items {
        validate_document(&item.document)?;
    }
    Ok(())
}
fn caption(
    item: &ExportItem,
    index: usize,
    width: u32,
    base_size: f32,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(String, f32), String> {
    let name = Path::new(&item.path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy();
    let name: String = name
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(60)
        .collect();
    let mut text = format!("{:03} {name}", index + 1);
    let font = load_font("Space Mono", 400, fonts)?;
    let measure = |text: &str, fonts: &mut HashMap<String, FontArc>| -> Result<f32, String> {
        let runs = font_runs(text, font.clone(), "Space Mono", 400, fonts)?;
        Ok(typography::shape_line(runs, base_size, 400, 0.0)?.width)
    };
    let mut measured = measure(&text, fonts)?;
    let mut size = base_size.min(base_size * width as f32 / measured.max(1.0));
    if size < 6.0 {
        while text.chars().count() > 4 && measured * 6.0 / base_size > width as f32 {
            text.pop();
            measured = measure(&format!("{text}..."), fonts)?;
        }
        text.push_str("...");
        size = 6.0;
    }
    Ok((text, size))
}
fn check_overlay(page: &ExportItem, fonts: &mut HashMap<String, FontArc>) -> Result<(), String> {
    validate_document(&page.document)?;
    if page.document.layers.iter().any(|layer| {
        layer.region != "canvas"
            || !matches!(layer.source.as_str(), "custom" | "signatureImage")
            || !(0.0..=1.0).contains(&layer.x)
            || !(0.0..=1.0).contains(&layer.y)
            || layer.font_size > 120.0
    }) {
        return Err("整图水印的内容或位置无效".into());
    }
    check_layer_sources(page, &ExifSnapshot::default(), fonts)
}

// Both the preflight masks and the encoder must round the same long
// edge. The filename strip is outside the image's available height.
fn cell_long_edge(geometry: &Geometry, width: u32, height: u32, zoom: f64) -> u32 {
    // Preserve the f64 placement value until after rounding the long edge.
    // Cancel the limiting dimension, as in collage/geometry.ts.
    let (gw, gh) = (f64::from(geometry.width), f64::from(geometry.height));
    let (w, h) = (f64::from(width), f64::from(height));
    let edge = if gw >= gh {
        w.min(h * gw / gh)
    } else {
        h.min(w * gh / gw)
    };
    (edge * zoom).round().max(1.) as u32
}

pub(super) fn preflight(
    page: &ExportItem,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(u32, u32), String> {
    let sheet = page.contact_sheet.as_ref().ok_or("缺少拼图内容")?;
    validate(sheet)?;
    if sheet.layout.overlay {
        check_overlay(page, fonts)?;
    }
    let (_, _, caption_height) = cell_size(&sheet.layout);
    for (index, item) in sheet.items.iter().enumerate() {
        let source = source_item(item, &sheet.layout);
        let (width, height) = inspect_export_source(&source, fonts)
            .map_err(|error| format!("{}：{error}", item.path))?;
        if sheet.layout.use_template && !source.document.ink_pairs.is_empty() {
            let cell = sheet.layout.cell(index);
            let geometry = calculate_geometry(width, height, &source.document);
            let edge = cell_long_edge(
                &geometry,
                cell.width,
                cell.height - caption_height,
                cell.zoom,
            );
            let scale = edge as f32 / geometry.width.max(geometry.height);
            compose_layers(
                None,
                &source,
                &ExifSnapshot::default(),
                &geometry,
                scale,
                fonts,
                &[],
            )
            .map_err(|error| {
                format!(
                    "拼图第 {} 格（{}）：{error}",
                    sheet.start_index + index + 1,
                    item.path
                )
            })?;
        }
        if sheet.layout.caption {
            caption(
                item,
                sheet.start_index + index,
                sheet.layout.cell(index).width,
                (caption_height - 12) as f32,
                fonts,
            )?;
        }
    }
    Ok((sheet.layout.width, sheet.layout.height))
}
pub(super) fn render(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
) -> Result<(RgbaImage, u32, u32), String> {
    render_page(item, settings, renderer, false)
}

pub(super) fn preview(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
) -> Result<RgbaImage, String> {
    validate_document(&item.document)?;
    // Resolve all conflicts at delivery scale, before reducing any cell.
    preflight(item, &mut renderer.fonts)?;
    render_page(item, settings, renderer, true).map(|result| result.0)
}

fn render_page(
    item: &ExportItem,
    settings: &ExportSettings,
    renderer: &mut ExportRenderer,
    preview: bool,
) -> Result<(RgbaImage, u32, u32), String> {
    let sheet = item.contact_sheet.as_ref().ok_or("缺少拼图内容")?;
    validate(sheet)?;
    let l = &sheet.layout;
    let (_, _, caption_pixels) = cell_size(l);
    // The WebView proof is at most 1600 px. Do not allocate a 256 MP
    // working bitmap for it. A 4096 px intermediate retains sampling detail.
    let shrink = if preview && l.source_layout.is_some() {
        (4096.0 / f64::from(l.width.max(l.height))).min(1.0)
    } else {
        1.0
    };
    let scaled = |n: u32| (f64::from(n) * shrink).round() as u32;
    let paper_width = scaled(l.width);
    let paper_height = scaled(l.height);
    if l.overlay {
        check_overlay(item, &mut renderer.fonts)?;
    }
    let mut canvas =
        RgbaImage::from_pixel(paper_width, paper_height, parse_color(&l.background, 255));
    let mut cell_settings = ExportSettings {
        size: "long-edge".into(),
        long_edge: paper_width.max(paper_height),
        no_upscale: false,
        target_kb: None,
        metadata: "none".into(),
        ..settings.clone()
    };
    for (index, source) in sheet.items.iter().enumerate() {
        let cell = l.cell(index);
        // Round shared edges once in the proof. The real crop is computed in
        // original output coordinates so a reduced proof cannot change it.
        let left = scaled(cell.left);
        let top = scaled(cell.top);
        let cell_width = scaled(cell.left + cell.width) - left;
        let photo_bottom = scaled(cell.top + cell.height - caption_pixels);
        let image_height = photo_bottom - top;
        let caption_height = scaled(cell.top + cell.height) - photo_bottom;
        let mut source = source_item(source, l);
        let (mut source_width, mut source_height) =
            inspect_export_source(&source, &mut renderer.fonts)?;
        let cover = !l.use_template && cell.fit == Fit::Cover;
        if cover {
            // Crop before rendering so panoramic sources never allocate an oversized intermediate.
            let ratio = cell.width as f64 / (cell.height - caption_pixels) as f64;
            let fx = (source_height as f64 * ratio / source_width as f64).min(1.0) / cell.zoom;
            let fy = (source_width as f64 / ratio / source_height as f64).min(1.0) / cell.zoom;
            let crop = source.crop.get_or_insert(PhotoCrop {
                x: 0.0,
                y: 0.0,
                width: 1.0,
                height: 1.0,
                rotation: 0.0,
            });
            crop.x += crop.width * (1.0 - fx) * cell.x;
            crop.y += crop.height * (1.0 - fy) * cell.y;
            crop.width *= fx;
            crop.height *= fy;
            source_width = (source_width as f64 * fx).round().max(1.0) as u32;
            source_height = (source_height as f64 * fy).round().max(1.0) as u32;
        }
        let geometry = calculate_geometry(source_width, source_height, &source.document);
        let zoom = if cover { 1.0 } else { cell.zoom };
        let preview_edge = cell_long_edge(&geometry, cell_width, image_height, zoom);
        let decorated_proof = shrink < 1.0 && l.use_template && !source.document.layers.is_empty();
        cell_settings.long_edge = if decorated_proof {
            // Compose small decorated cells at their original output scale, then
            // reduce photo and watermark together. Keep the intermediate bounded
            // for a single very large source. Its final masks were checked above.
            let full = cell_long_edge(&geometry, cell.width, cell.height - caption_pixels, zoom);
            if full > 4096 {
                source.document.ink_pairs.clear();
            }
            full.min(4096)
        } else {
            preview_edge
        };
        let (image, _, _) = render_item_with_renderer(&source, &cell_settings, renderer)?;
        let factor = (cell_width as f64 / image.width() as f64)
            .min(image_height as f64 / image.height() as f64)
            .min(f64::from(preview_edge) / f64::from(cell_settings.long_edge))
            .min(1.0);
        let width = if cover {
            cell_width
        } else {
            (image.width() as f64 * factor).round().max(1.0) as u32
        };
        let height = if cover {
            image_height
        } else {
            (image.height() as f64 * factor).round().max(1.0) as u32
        };
        let image = resize_photo(image, width, height);
        imageops::overlay(
            &mut canvas,
            &image,
            i64::from(left) + (f64::from(cell_width - width) * cell.x).floor() as i64,
            i64::from(top) + (f64::from(image_height - height) * cell.y).floor() as i64,
        );
        if l.caption {
            let (text, font_size) = caption(
                &source,
                sheet.start_index + index,
                cell.width,
                (caption_pixels - 12) as f32,
                &mut renderer.fonts,
            )?;
            let background = parse_color(&l.background, 255);
            let dark_background = u32::from(background[0]) * 299
                + u32::from(background[1]) * 587
                + u32::from(background[2]) * 114
                < 128000;
            let layer = WatermarkLayer {
                name: "照片文件名".into(),
                source: "custom".into(),
                custom_value: text,
                region: "canvas".into(),
                x: (left as f32 + cell_width as f32 / 2.0) / paper_width as f32,
                y: (top as f32 + image_height as f32 + caption_height as f32 / 2.0)
                    / paper_height as f32,
                font_family: "Space Mono".into(),
                font_size: font_size * shrink as f32,
                font_weight: 400,
                color: if dark_background {
                    "#f5f5f5"
                } else {
                    "#202522"
                }
                .into(),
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
            };
            let caption_item = ExportItem {
                source_revision: None,
                contact_sheet: None,
                path: String::new(),
                document: EditorDocument {
                    layers: vec![layer],
                    ..item.document.clone()
                },
                overrides: HashMap::new(),
                output_suffix: None,
                crop: None,
            };
            let bounds = Rect {
                x: 0.0,
                y: 0.0,
                width: paper_width as f32,
                height: paper_height as f32,
            };
            let geometry = Geometry {
                width: paper_width as f32,
                height: paper_height as f32,
                photo: bounds,
                regions: HashMap::from([("canvas", bounds)]),
            };
            draw_layers(
                &mut canvas,
                &caption_item,
                &ExifSnapshot::default(),
                &geometry,
                1.0,
                &mut renderer.fonts,
            )?;
        }
    }
    if l.overlay {
        // Page marks are expressed in the same 1000-unit short edge as
        // ordinary documents. Draw them once, after all photo cells.
        let scale = paper_width.min(paper_height) as f32 / 1000.0;
        let bounds = Rect {
            x: 0.0,
            y: 0.0,
            width: paper_width as f32 / scale,
            height: paper_height as f32 / scale,
        };
        let geometry = Geometry {
            width: bounds.width,
            height: bounds.height,
            photo: bounds,
            regions: HashMap::from([("canvas", bounds)]),
        };
        draw_layers(
            &mut canvas,
            item,
            &ExifSnapshot::default(),
            &geometry,
            scale,
            &mut renderer.fonts,
        )?;
    }
    Ok((canvas, paper_width, paper_height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractional_zoom_rounds_half_pixels_like_the_layout_preview() {
        let area = Rect {
            x: 0.,
            y: 0.,
            width: 1000.,
            height: 1000.,
        };
        let g = Geometry {
            width: 1000.,
            height: 1000.,
            photo: area,
            regions: HashMap::new(),
        };
        assert_eq!(cell_long_edge(&g, 150, 150, 0.21), 32);
        assert_eq!(cell_long_edge(&g, 150, 150, 0.53), 80);
    }
}
