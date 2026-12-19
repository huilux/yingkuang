//! Preflight keeps the full job's naming, validation and reporting order.
//! Only reading and verifying the source bytes runs concurrently. A single
//! font cache handles the serial layout checks, including contact sheets.
use super::*;

fn verify_source(item: &ExportItem) -> Result<(), String> {
    validate_document(&item.document)?;
    let path = Path::new(&item.path);
    if !path.is_file() {
        return Err("原图不存在或不可读取".into());
    }
    original::verify(path, item.source_revision.as_deref())
}

pub(super) fn inspect_export_source(
    item: &ExportItem,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(u32, u32), String> {
    verify_source(item)?;
    inspect_verified(item, fonts)
}

fn inspect_verified(
    item: &ExportItem,
    fonts: &mut HashMap<String, FontArc>,
) -> Result<(u32, u32), String> {
    let path = Path::new(&item.path);
    let exif = read_exif(path);
    check_layer_sources(item, &exif, fonts)?;
    let (mut width, mut height) =
        image::image_dimensions(path).map_err(|e| format!("无法读取图片尺寸（{e}）"))?;
    if matches!(exif.orientation, 5..=8) {
        std::mem::swap(&mut width, &mut height);
    }
    let (_, _, width, height) = crop_rectangle(width, height, item.crop.as_ref())?;
    Ok((width, height))
}

const WAVE: usize = 32;

// Each worker streams one original at a time. No decoded image buffers and
// no outstanding reads after cancellation or an early return.
fn verify_wave(
    items: &[ExportItem],
    cancel: &AtomicBool,
    workers: usize,
) -> Vec<Result<(), String>> {
    let mut results = vec![Ok(()); items.len()];
    let check = |chunk: &[ExportItem], output: &mut [Result<(), String>]| {
        for (item, slot) in chunk.iter().zip(output) {
            if cancel.load(Ordering::SeqCst) {
                break;
            }
            if item.contact_sheet.is_none() {
                *slot = verify_source(item);
            }
        }
    };
    if workers == 1 || items.len() < 4 || items.iter().all(|item| item.source_revision.is_none()) {
        check(items, &mut results);
    } else {
        let size = items.len().div_ceil(workers);
        std::thread::scope(|scope| {
            let mut lanes = items.chunks(size).zip(results.chunks_mut(size));
            let (first, output) = lanes.next().unwrap();
            for (chunk, slots) in lanes {
                scope.spawn(move || check(chunk, slots));
            }
            check(first, output);
        });
    }
    results
}

fn stop(errors: &mut Vec<String>, cancel: &AtomicBool) {
    if cancel.load(Ordering::SeqCst) {
        errors.push("已停止预检".into());
    } else {
        errors.truncate(20);
        errors.push("其余预检错误已省略，请先处理以上项目".into());
    }
}

pub(super) fn run(
    request: &ExportRequest,
    cancel: &AtomicBool,
    mut progress: impl FnMut(usize),
) -> ExportPreflight {
    let mut errors = validate_export_request(request);
    let mut changed_sources = Vec::new();
    let mut estimated_pixels = 0_u64;
    let mut largest_width = 0;
    let mut largest_height = 0;
    let mut largest_file_name = String::new();
    let mut reserved_outputs = HashSet::new();
    let mut checked_fonts = HashMap::new();
    let mut file_name_counts = HashMap::new();
    for item in &request.items {
        let name = Path::new(&item.path)
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("未命名照片");
        *file_name_counts.entry(name).or_insert(0_usize) += 1;
    }
    let workers = std::thread::available_parallelism().map_or(1, |count| count.get().min(4));
    let mut completed = 0;
    'batch: for wave in request.items.chunks(WAVE) {
        if cancel.load(Ordering::SeqCst) || errors.len() >= 20 {
            stop(&mut errors, cancel);
            break;
        }
        let checks = verify_wave(wave, cancel, workers);
        for (item, verified) in wave.iter().zip(checks) {
            if cancel.load(Ordering::SeqCst) || errors.len() >= 20 {
                stop(&mut errors, cancel);
                break 'batch;
            }
            let path = Path::new(&item.path);
            let file_name = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("未命名照片");
            let error_name = if file_name_counts[file_name] > 1 {
                item.path.as_str()
            } else {
                file_name
            };
            let dimensions = if item.contact_sheet.is_some() {
                contact_sheet::preflight(item, &mut checked_fonts)
            } else {
                verified.and_then(|()| inspect_verified(item, &mut checked_fonts))
            };
            let (width, height) = match dimensions {
                Ok(dimensions) => dimensions,
                Err(error) => {
                    if item.contact_sheet.is_none() && error == original::CHANGED {
                        changed_sources.push(item.path.clone());
                    }
                    errors.push(format!("{error_name}：{error}"));
                    continue;
                }
            };
            let mut item_settings = request.settings.clone();
            if let Some(suffix) = &item.output_suffix {
                item_settings.suffix.clone_from(suffix);
            }
            match unique_output_path_with_reserved(path, &item_settings, &reserved_outputs) {
                Ok(Some(output)) => {
                    reserved_outputs.insert(output);
                }
                Ok(None) => {}
                Err(error) => {
                    errors.push(format!("{error_name}：{error}"));
                    continue;
                }
            }
            let (output_width, output_height) = if item.contact_sheet.is_some() {
                (width, height)
            } else {
                output_dimensions(width, height, &item.document, &request.settings)
            };
            if let Err(error) = validate_output_dimensions(output_width, output_height) {
                errors.push(format!("{error_name}：{error}"));
            } else if item.contact_sheet.is_none() && !item.document.ink_pairs.is_empty() {
                let geometry = output_geometry(width, height, &item.document, &request.settings);
                let scale = output_scale(width, &geometry, &request.settings);
                // The editor has already frozen the evaluated strings and marks.
                if let Err(error) = compose_layers(
                    None,
                    item,
                    &ExifSnapshot::default(),
                    &geometry,
                    scale,
                    &mut checked_fonts,
                    &[],
                ) {
                    errors.push(format!("{error_name}：{error}"));
                }
            }
            let pixels = output_width as u64 * output_height as u64;
            estimated_pixels = estimated_pixels.saturating_add(pixels);
            if pixels > largest_width as u64 * largest_height as u64 {
                largest_width = output_width;
                largest_height = output_height;
                largest_file_name = file_name.to_owned();
            }
        }
        completed += wave.len();
        progress(completed);
    }
    let mut warnings = Vec::new();
    let largest_pixels = largest_width as u64 * largest_height as u64;
    if largest_pixels > 80_000_000 {
        warnings.push(format!(
            "最大成品 {largest_width} × {largest_height} px（{largest_pixels} 像素），导出时会占用较多内存"
        ));
    }
    ExportPreflight {
        ready: errors.is_empty(),
        changed_sources,
        total: request.items.len(),
        estimated_pixels,
        largest_width,
        largest_height,
        largest_file_name,
        errors,
        warnings,
    }
}
