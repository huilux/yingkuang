// Local artwork is provided only in the in-memory export request. Never load
// a URL, user path, embedded raster, font or stylesheet from SVG.
use super::*;
use resvg::{tiny_skia, usvg};

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct BrandOptions {
    width: Option<f32>,
    max_height: Option<f32>,
    #[serde(default)]
    round: bool,
}
impl BrandOptions {
    pub(super) fn valid(&self) -> bool {
        [self.width, self.max_height]
            .into_iter()
            .flatten()
            .all(|n| (1.0..=100.0).contains(&n))
    }
}

const SVG: &str = "data:image/svg+xml;base64,";

pub(super) fn image_for_layer<'a>(
    layer: &WatermarkLayer,
    values: &'a HashMap<String, String>,
) -> Result<&'a str, String> {
    let key = if layer.source == "brandMark" {
        format!("brandMark:{}", layer.id)
    } else {
        "signatureImage".to_owned()
    };
    values
        .get(&key)
        .map(String::as_str)
        .ok_or_else(|| format!("未设置{}", layer.name))
}

fn parse_svg(source: &str) -> Result<usvg::Tree, String> {
    if source.len() > 350_000 {
        return Err("SVG 超过大小限制".into());
    }
    let data = BASE64_STANDARD
        .decode(source.strip_prefix(SVG).ok_or("无效的 SVG")?)
        .map_err(|_| "SVG 编码无效")?;
    let xml = std::str::from_utf8(&data).map_err(|_| "SVG 文本无效")?;
    let doc = usvg::roxmltree::Document::parse_with_options(
        xml,
        usvg::roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: 8192,
            ..Default::default()
        },
    )
    .map_err(|_| "SVG 无法解析")?;
    if doc.root_element().tag_name().name() != "svg" {
        return Err("缺少 SVG 根元素".into());
    }
    for node in doc.descendants().filter(|n| n.is_element()) {
        if node.ancestors().count() > 34
            || node.tag_name().namespace() != Some("http://www.w3.org/2000/svg")
            || !matches!(
                node.tag_name().name(),
                "svg"
                    | "g"
                    | "defs"
                    | "rect"
                    | "circle"
                    | "ellipse"
                    | "path"
                    | "polygon"
                    | "polyline"
                    | "line"
                    | "linearGradient"
                    | "radialGradient"
                    | "stop"
                    | "clipPath"
            )
        {
            return Err("标识仅支持静态 SVG 路径与图形".into());
        }
        for a in node.attributes() {
            let raw = a.value();
            if a.namespace().is_some()
                || a.name().starts_with("on")
                || matches!(a.name(), "href" | "style")
                || raw.contains([':', ';', '\\'])
                || (raw.to_ascii_lowercase().contains("url")
                    && !(raw.starts_with("url(#")
                        && raw.ends_with(')')
                        && raw[5..raw.len() - 1]
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))))
            {
                return Err("SVG 不能引用外部文件或执行脚本".into());
            }
        }
    }
    let tree =
        usvg::Tree::from_xmltree(&doc, &usvg::Options::default()).map_err(|_| "SVG 图形无效")?;
    if tree.root().children().is_empty() {
        return Err("SVG 不包含可见图形".into());
    }
    Ok(tree)
}

pub(super) fn validate(source: &str) -> Result<(), String> {
    if source.starts_with(SVG) {
        parse_svg(source).map(drop)
    } else {
        decode_signature(source).map(drop)
    }
}

pub(super) fn render(
    source: &str,
    layer: &WatermarkLayer,
    scale: f32,
    tint: Option<&str>,
) -> Result<RgbaImage, String> {
    let tree = source
        .starts_with(SVG)
        .then(|| parse_svg(source))
        .transpose()?;
    let png = tree
        .is_none()
        .then(|| decode_signature(source))
        .transpose()?;
    let ratio = if let Some(tree) = &tree {
        f64::from(tree.size().width()) / f64::from(tree.size().height())
    } else {
        let image = png.as_ref().unwrap();
        f64::from(image.width()) / f64::from(image.height())
    };
    let default_options = BrandOptions::default();
    let options = if layer.source == "brandMark" {
        Some(layer.brand_options.as_ref().unwrap_or(&default_options))
    } else {
        None
    };
    let round = options.is_some_and(|o| o.round);
    let width = if let Some(opts) = options {
        let w = opts.width.unwrap_or(12.0);
        let h = opts.max_height.unwrap_or(100.0);
        if !opts.valid() {
            return Err("标识尺寸无效".into());
        }
        w.min(if round { h } else { h * ratio as f32 })
    } else {
        layer.font_size
    };
    let edge = (width * 10.0 * scale).round().max(1.0) as u32;
    let width = if round && ratio > 1.0 {
        (f64::from(edge) * ratio).round() as u32
    } else {
        edge
    };
    let height = if round && ratio >= 1.0 {
        edge
    } else {
        (f64::from(edge) / ratio).round().max(1.0) as u32
    };
    if width > 30000 || height > 30000 || u64::from(width) * u64::from(height) > MAX_TEXT_PIXELS {
        return Err("标识过大，请减小显示宽度".into());
    }
    let mut image = if let Some(tree) = tree {
        let mut pixmap = tiny_skia::Pixmap::new(width, height).ok_or("SVG 尺寸无效")?;
        let transform = tiny_skia::Transform::from_scale(
            width as f32 / tree.size().width(),
            height as f32 / tree.size().height(),
        );
        resvg::render(&tree, transform, &mut pixmap.as_mut());
        let mut data = pixmap.take();
        for c in data.chunks_exact_mut(4) {
            let a = f32::from(c[3]);
            if a > 0.0 {
                for value in &mut c[..3] {
                    *value = (f32::from(*value) * 255.0 / a).round() as u8;
                }
                c[3] = (a * layer.opacity).round() as u8;
            }
        }
        RgbaImage::from_raw(width, height, data).ok_or("SVG 绘制失败")?
    } else {
        sample_signature(png.as_ref().unwrap(), width, height, layer.opacity)
    };
    if round {
        image = imageops::crop_imm(&image, (width - edge) / 2, (height - edge) / 2, edge, edge)
            .to_image();
        let radius = edge as f32 / 2.0;
        for (x, y, pixel) in image.enumerate_pixels_mut() {
            let dist = (x as f32 + 0.5 - radius).hypot(y as f32 + 0.5 - radius);
            pixel[3] = (f32::from(pixel[3]) * (radius + 0.5 - dist).clamp(0., 1.)).round() as u8;
        }
    }
    if let Some(hex) = tint {
        let color = parse_color(hex, 255);
        for pixel in image.pixels_mut() {
            pixel.0[..3].copy_from_slice(&color.0[..3]);
        }
    }
    Ok(image)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn svg(content: &str) -> String {
        format!(
            "{}{}",
            SVG,
            BASE64_STANDARD.encode(format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">{content}</svg>"#
            ))
        )
    }
    #[test]
    fn static_only() {
        for content in [
            r#"<script/>"#,
            r#"<image href="file:///a"/>"#,
            r#"<path onclick="x"/>"#,
            r#"<foreignObject/>"#,
            r#"<text>A</text>"#,
            r#"<style/>"#,
        ] {
            assert!(validate(&svg(&format!(r#"<circle r="4"/>{content}"#))).is_err());
        }
    }
    #[test]
    fn scalable_vector() {
        let tree=parse_svg(&svg(r##"<defs><linearGradient id="a"><stop stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><path d="M0 0H20V10H0Z" fill="url(#a)"/>"##)).unwrap();
        assert_eq!(tree.size().width(), 20.);
    }
}
