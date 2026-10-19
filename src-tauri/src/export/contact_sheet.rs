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
    if !(1..=6).contains(&l.columns)
        || !(1..=6).contains(&l.rows)
        || !(800..=12000).contains(&l.width)
        || !(800..=12000).contains(&l.height)
        || l.margin > 500
        || l.gap > 200
        || l.width as u64 * l.height as u64 > 64_000_000
        || l.background.len() != 7
        || !l.background.starts_with('#')
        || !l.background.as_bytes()[1..]
            .iter()
            .all(u8::is_ascii_hexdigit)
    {
        return Err("拼版参数超出支持范围".into());
    }
    let (width, height, caption) = cell_size(l);
    if width < 64 || height.saturating_sub(caption) < 64 {
        return Err("拼版边距和间隔过大，照片单元至少须为 64 × 64 像素".into());
    }
    if sheet.items.is_empty()
        || sheet.items.len() > (l.columns * l.rows) as usize
        || sheet.start_index > 10000
        || sheet.start_index + sheet.items.len() > 10000
        || sheet.items.iter().any(|item| item.contact_sheet.is_some())
    {
        return Err("拼版照片清单无效，不能嵌套拼版".into());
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
        let (faces, runs) = font_runs(text, font.clone(), 400, fonts)?;
        Ok(runs
            .iter()
            .map(|(text, index)| {
                text_advance(
                    &faces[*index],
                    css_font_scale(&faces[*index], base_size),
                    text,
                )
            })
            .sum())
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
pub(super) fn preflight(
    sheet: &ContactSheet,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(u32, u32), String> {
    validate(sheet)?;
    let (width, _, caption_height) = cell_size(&sheet.layout);
    for (index, item) in sheet.items.iter().enumerate() {
        inspect_export_source(item, fonts).map_err(|error| format!("{}：{error}", item.path))?;
        if sheet.layout.caption {
            caption(
                item,
                sheet.start_index + index,
                width,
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
    let sheet = item.contact_sheet.as_ref().ok_or("缺少拼版内容")?;
    validate(sheet)?;
    let l = &sheet.layout;
    let (cell_width, cell_height, caption_height) = cell_size(l);
    let image_height = cell_height - caption_height;
    let mut canvas = RgbaImage::from_pixel(l.width, l.height, parse_color(&l.background, 255));
    let mut cell_settings = ExportSettings {
        size: "long-edge".into(),
        long_edge: cell_width.max(image_height),
        no_upscale: false,
        target_kb: None,
        metadata: "none".into(),
        ..settings.clone()
    };
    for (index, source) in sheet.items.iter().enumerate() {
        let (source_width, source_height) = inspect_export_source(source, &mut renderer.fonts)?;
        let geometry = calculate_geometry(source_width, source_height, &source.document);
        let fit = (cell_width as f32 / geometry.width).min(image_height as f32 / geometry.height);
        cell_settings.long_edge =
            (geometry.width.max(geometry.height) * fit).round().max(1.0) as u32;
        let (image, _, _) = render_item_with_renderer(source, &cell_settings, renderer)?;
        let factor = (cell_width as f64 / image.width() as f64)
            .min(image_height as f64 / image.height() as f64)
            .min(1.0);
        let width = (image.width() as f64 * factor).round().max(1.0) as u32;
        let height = (image.height() as f64 * factor).round().max(1.0) as u32;
        let image = resize_photo(image, width, height);
        let left = l.margin + (index as u32 % l.columns) * (cell_width + l.gap);
        let top = l.margin + (index as u32 / l.columns) * (cell_height + l.gap);
        imageops::overlay(
            &mut canvas,
            &image,
            (left + (cell_width - width) / 2) as i64,
            (top + (image_height - height) / 2) as i64,
        );
        if l.caption {
            let (text, font_size) = caption(
                source,
                sheet.start_index + index,
                cell_width,
                (caption_height - 12) as f32,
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
                x: (left as f32 + cell_width as f32 / 2.0) / l.width as f32,
                y: (top as f32 + image_height as f32 + caption_height as f32 / 2.0)
                    / l.height as f32,
                font_family: "Space Mono".into(),
                font_size,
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
            };
            let caption_item = ExportItem {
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
                width: l.width as f32,
                height: l.height as f32,
            };
            let geometry = Geometry {
                width: l.width as f32,
                height: l.height as f32,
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
    Ok((canvas, l.width, l.height))
}
