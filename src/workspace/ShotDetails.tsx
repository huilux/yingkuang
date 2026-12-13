import { dimensions, pixelCount, pixelDetail, pixelLabel } from "../pixels";
import { useEffect, useMemo, useState } from "react";
import { Camera, CaretRight, Check, Copy, ImageSquare, MagnifyingGlass } from "@phosphor-icons/react";
import { cropPixels } from "../photo-crop";
import { formatCapturedAt, metadataOptions } from "../editor-model";
import type { PhotoAsset, PhotoMetadata } from "../types";

// Formatting here is display-only. Preserve original text and EXIF overrides
// exactly for the template renderer, clipboard and project serializer.
function exposure(value?: string) {
  if (!value) return;
  const number = Number(value.replace(/\s*EV$/i, "").trim());
  if (!Number.isFinite(number)) return value;
  const ev = Number(number.toFixed(2));
  return `${ev > 0 ? "+" : ""}${ev} EV`;
}

const cameraValues = new Map(
  Object.entries({
    "auto white balance": "自动",
    "manual white balance": "手动",
    manual: "手动曝光",
    "normal program": "程序自动",
    "aperture priority": "光圈优先",
    "shutter priority": "快门优先",
    "aperture-priority ae": "光圈优先",
    "shutter speed priority ae": "快门优先",
    pattern: "多区测光",
    average: "平均测光",
    "center-weighted average": "中央重点平均",
    spot: "点测光",
    "multi-spot": "多点测光",
    partial: "局部测光",
  }),
);
function localize(value?: string) {
  return value ? (cameraValues.get(value.toLowerCase()) ?? value) : undefined;
}

function essentials(meta: PhotoMetadata) {
  return [
    ["焦距", meta.focalLength],
    ["光圈", meta.aperture],
    ["快门", meta.shutter],
    ["ISO", meta.iso?.replace(/^ISO\s*/i, "")],
    ["曝光补偿", exposure(meta.exposureBias)],
    ["等效焦距", meta.focalLength35mm],
  ] as const;
}

export function ShotSummary({ photo, onShow }: { photo: PhotoAsset; onShow: () => void }) {
  const meta = photo.metadata;
  const camera = meta.camera || meta.model || meta.make;
  const fields = essentials(meta)
    .slice(0, 4)
    .filter(([, value]) => value);
  return (
    <button
      type="button"
      className="shot-summary"
      onClick={onShow}
      aria-label="查看照片信息"
      title="查看原片信息和 EXIF (I)"
    >
      <span>
        {camera ? <Camera /> : <ImageSquare />}
        <strong title={camera || photo.fileName}>{camera || photo.fileName}</strong>
        {meta.exposureBias && (
          <span className="summary-ev" title={`曝光补偿 ${exposure(meta.exposureBias)}`}>
            {exposure(meta.exposureBias)}
          </span>
        )}
        <CaretRight />
      </span>
      <span className="exposure-line">
        {fields.length ? (
          fields.map(([label, value]) => (
            <span key={label} title={`${label} ${value}`}>
              {label === "ISO" ? `ISO ${value}` : value}
            </span>
          ))
        ) : (
          <>
            <span title={pixelDetail(photo)}>
              {dimensions(photo, false)} · {pixelCount(photo)}
            </span>
            {!meta.exposureBias && <span>无拍摄参数</span>}
          </>
        )}
      </span>
    </button>
  );
}

const tagNames = new Map<string, string>(
  metadataOptions
    .filter((option) => option.sourceLabel.startsWith("EXIF "))
    .map((option) => [option.sourceLabel.slice(5).split(" ")[0], option.label]),
);
tagNames.set("DateTimeOriginal", "拍摄时间");
tagNames.set("LensModel", "镜头");
tagNames.set("Model", "机身型号");
tagNames.set("Make", "相机厂商");
tagNames.set("Orientation", "方向");
tagNames.set("Flash", "闪光灯");
tagNames.set("FocalLengthIn35mmFilm", "等效焦距");
tagNames.set("ExposureBiasValue", "曝光补偿");
tagNames.set("ExposureTime", "快门");
tagNames.set("DateTimeDigitized", "数字化时间");
tagNames.set("DateTime", "修改时间");
tagNames.set("ExifVersion", "EXIF 版本");
tagNames.set("Software", "软件");
tagNames.set("ColorSpace", "色彩空间");
tagNames.set("ISOSpeedRatings", "ISO");

function ExifFields({ metadata }: { metadata: PhotoMetadata }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const rows = useMemo(
    () =>
      Object.entries(metadata)
        .filter(([key, value]) => key.startsWith("exif:") && !!value)
        .map(([key, value]) => ({ key: key.slice(5), label: tagNames.get(key.slice(5)), value }))
        .sort((a, b) => a.key.localeCompare(b.key)),
    [metadata],
  );
  if (!rows.length && !open) return null;
  const needle = query.toLowerCase().trim();
  const shown = open
    ? rows.filter((row) =>
        [row.key, row.label, row.value].some((text) => text?.toLowerCase().includes(needle)),
      )
    : [];
  return (
    <details className="raw-exif" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        EXIF 元数据 <span>{rows.length}</span>
      </summary>
      {open && (
        <>
          <label className="exif-search">
            <MagnifyingGlass aria-hidden />
            <input
              type="search"
              aria-label="查找 EXIF 字段"
              placeholder="查找标签或值"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (query) setQuery("");
                  else e.currentTarget.closest("details")?.querySelector("summary")?.focus();
                }
              }}
            />
          </label>
          {shown.length ? (
            <dl>
              {shown.map(({ key, label, value }) => (
                <div key={key}>
                  <dt>
                    {label && <span>{label} · </span>}
                    {key}
                  </dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p role="status">{rows.length ? "没有匹配的字段" : "当前照片没有可用的 EXIF 字段"}</p>
          )}
        </>
      )}
    </details>
  );
}

export function ShotDetails({
  photo,
  template,
  onReview,
}: {
  photo: PhotoAsset;
  template?: string;
  onReview?: () => void;
}) {
  const [copied, setCopied] = useState<"done" | "error">();
  useEffect(() => setCopied(undefined), [photo.id]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(undefined), 1900);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const meta = photo.metadata;
  const crop = cropPixels(photo);
  const main = essentials(meta);
  const hasDetails = main.some(([, value]) => value);
  const equipment = [
    ["相机", meta.camera || meta.model || meta.make],
    ["镜头", meta.lens],
    [
      "拍摄时间",
      meta.capturedAt
        ? formatCapturedAt(meta.capturedAt)
        : [meta.capturedDate, meta.capturedTime].filter(Boolean).join(" "),
    ],
    ["曝光模式", localize(meta.exposureProgram)],
    ["白平衡", localize(meta.whiteBalance)],
    ["测光模式", localize(meta.meteringMode)],
    ["作者", meta.artist],
    ["版权", meta.copyright],
  ];
  const file = [
    ["原始尺寸", dimensions(photo)],
    ["原片像素", pixelCount(photo, true)],
    ["裁切后", photo.crop && pixelLabel(crop)],
    ["裁切像素", photo.crop && pixelCount(crop, true)],
    ["当前模板", template],
    ["预览色彩", "sRGB"],
  ];
  function values(fields: (string | undefined)[][]) {
    return (
      <dl>
        {fields.map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
    );
  }
  async function copy() {
    try {
      const text = main
        .filter(([, v]) => v)
        .map(([label, v]) => (label === "ISO" ? `ISO ${v}` : v))
        .join("  ·  ");
      await navigator.clipboard.writeText(text);
      setCopied("done");
    } catch {
      setCopied("error");
    }
  }
  return (
    <section className="shot-details" aria-label="原片信息">
      <div className="shot-file" key={photo.id}>
        <img src={photo.thumbnailDataUrl} alt="" draggable={false} />
        <div>
          <strong title={photo.fileName}>{photo.fileName}</strong>
          <span className="shot-pixels" title={pixelDetail(photo)}>
            <span>{dimensions(photo)}</span>
            <span>{pixelCount(photo)}</span>
          </span>
        </div>
      </div>
      <section className="shot-primary">
        <div>
          <h3>拍摄参数</h3>
          {hasDetails && (
            <button type="button" title="复制拍摄参数" aria-label="复制拍摄参数" onClick={copy}>
              {copied === "done" ? <Check /> : <Copy />}
              {copied === "done" ? "已复制" : "复制"}
            </button>
          )}
        </div>
        {hasDetails ? (
          <dl>
            {main.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd data-missing={!value}>{value || "—"}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>原片没有可用的曝光参数。</p>
        )}
        {copied === "error" && <p role="alert">无法访问剪贴板，可选中参数手动复制。</p>}
      </section>
      {equipment.some(([, v]) => v) && (
        <section>
          <h3>设备与拍摄</h3>
          {values(equipment)}
        </section>
      )}
      <ExifFields metadata={meta} />
      <section>
        <h3>图片与排版</h3>
        {values(file)}
      </section>
      {photo.path && (
        <details className="source-location">
          <summary>文件位置</summary>
          <p>{photo.path}</p>
        </details>
      )}
      {onReview && (
        <button type="button" className="button secondary" onClick={onReview}>
          核对磁盘原片
        </button>
      )}
    </section>
  );
}
