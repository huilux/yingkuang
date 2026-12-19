import { useRef } from "react";
import { UploadSimple, Star, Trash } from "@phosphor-icons/react";
import { SelectControl } from "./SelectControl";
import { ColorControl } from "./ColorControl";
import { SliderRow } from "./EditorControls";
import { importSignatureImage } from "./signature-image";
import {
  isBrandImage,
  resolveBrand,
  suggestMark,
  variants,
  type BrandAsset,
  type BrandOptions,
  type MarkVariant,
} from "./brand-marks";
import type { PhotoAsset, WatermarkLayer } from "./types";

export function BrandLibrary({
  marks,
  onChange,
  busy,
  setBusy,
  setIssue,
}: {
  marks: BrandAsset[];
  onChange: (marks: BrandAsset[]) => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
  setIssue: (issue: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  async function add(files: File[]) {
    if (!files.length || busy) return;
    const next = marks.slice();
    setBusy(true);
    setIssue("");
    const errors: string[] = [];
    try {
      for (const file of files) {
        if (next.length >= 48) {
          errors.push("最多保存 48 个标识");
          break;
        }
        try {
          const dataUrl = await importSignatureImage(file);
          const info = suggestMark(file.name);
          if (
            next.some(
              (item) =>
                item.dataUrl === dataUrl && item.match === info.match && item.variant === info.variant,
            )
          )
            continue;
          next.push({ ...info, id: crypto.randomUUID(), dataUrl });
        } catch (error) {
          errors.push(file.name + " · " + String(error));
        }
      }
      onChange(next);
      setIssue(errors.join(" / "));
    } finally {
      setBusy(false);
    }
  }
  function patch(item: BrandAsset, update: Partial<BrandAsset>) {
    onChange(
      marks.map((existing) =>
        existing.id === item.id
          ? { ...existing, ...update }
          : update.preferred && existing.match === item.match && existing.variant === item.variant
            ? { ...existing, preferred: false }
            : existing,
      ),
    );
  }
  return (
    <fieldset className="brand-library" disabled={busy}>
      <div className="profile-signatures">
        <strong>本机标识 · {marks.length} / 48</strong>
        <button
          className="button secondary"
          type="button"
          onClick={() => input.current?.click()}
          disabled={marks.length >= 48}
        >
          <UploadSimple aria-hidden />
          {busy ? "正在处理…" : "批量导入标识"}
        </button>
      </div>
      <input
        type="file"
        className="visually-hidden"
        accept=".svg,.png,image/png,image/svg+xml"
        multiple
        ref={input}
        tabIndex={-1}
        aria-label="选择标识文件"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void add(files);
        }}
      />
      <p className="selection-note">
        请选择你有权使用的 PNG 或静态 SVG。文件只保存在本机，分享模板时不会附带标识。
      </p>
      <p className="selection-note">
        文件名用于建议匹配规则。请核对相机或镜头厂商，多个别名用逗号分隔。也可填「头像」或「工作室」。同款优先
        SVG，点星标可指定首选。
      </p>
      {marks.length > 0 && (
        <div className="brand-row brand-title">
          <span>预览</span>
          <span>匹配名称</span>
          <span>版本</span>
        </div>
      )}
      {marks.map((item) => (
        <div className="brand-row" key={item.id}>
          <img src={item.dataUrl} title={item.name} alt={item.name} />
          <input
            aria-label={"匹配名称 " + item.name}
            className="text-input"
            maxLength={80}
            placeholder="输入厂商"
            value={item.match}
            onChange={(e) => patch(item, { match: e.currentTarget.value, preferred: false })}
          />
          <SelectControl
            aria-label={"标识版本 " + item.name}
            value={item.variant}
            onChange={(e) => patch(item, { variant: e.currentTarget.value as MarkVariant, preferred: false })}
          >
            {Object.entries(variants).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectControl>
          <button
            className="icon-button"
            aria-label={"首选 " + item.name}
            aria-pressed={!!item.preferred}
            title="首选此版本"
            type="button"
            onClick={() => patch(item, { preferred: !item.preferred })}
          >
            <Star weight={item.preferred ? "fill" : "regular"} />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label={"移除 " + item.name}
            title="移除标识"
            onClick={() => onChange(marks.filter((m) => m.id !== item.id))}
          >
            <Trash />
          </button>
        </div>
      ))}
    </fieldset>
  );
}

export function BrandControls({
  layer,
  photo,
  onChange,
  onManage,
  onStart,
  onEnd,
}: {
  layer: WatermarkLayer;
  photo: PhotoAsset;
  onChange: (patch: Partial<WatermarkLayer>, record?: boolean) => void;
  onManage: () => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const opts = layer.brandOptions ?? {},
    value = resolveBrand(layer, photo);
  const update = (changes: BrandOptions, record = true) =>
    onChange({ brandOptions: { ...opts, ...changes } }, record);
  const image = isBrandImage(layer.source, value);
  const select = (
    name: string,
    prop: "mode" | "field" | "variant" | "ink",
    choices: Record<string, string>,
  ) => (
    <label className="field">
      <span>{name}</span>
      <SelectControl
        aria-label={name}
        value={opts[prop] ?? Object.keys(choices)[0]}
        onChange={(event) => update({ [prop]: event.currentTarget.value })}
      >
        {Object.entries(choices).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </SelectControl>
    </label>
  );
  return (
    <>
      <div className="field profile-source-field">
        {image ? (
          <img className="matched-logo" src={value} alt="已匹配标识" />
        ) : (
          <span>{value || "未匹配，当前隐藏"}</span>
        )}
        <button className="button secondary" type="button" onClick={onManage}>
          管理自定义标识
        </button>
      </div>
      {select("匹配来源", "field", { make: "相机厂商", lens: "镜头厂商", studio: "工作室", avatar: "头像" })}
      {select("显示模式", "mode", {
        prefer: "优先标识，缺失用文字",
        image: "仅显示标识",
        text: "仅显示文字",
      })}
      {opts.mode !== "text" && (
        <>
          {select("标识版本", "variant", { auto: "自动", ...variants })}
          {select("标识颜色", "ink", {
            original: "保留原色",
            auto: "自动适应背景",
            text: "跟随文字颜色",
            custom: "自定义颜色",
          })}
          {opts.ink === "custom" && (
            <ColorControl
              label="自定义颜色"
              value={opts.tint ?? layer.color}
              onChange={(tint) => update({ tint })}
            />
          )}
          <SliderRow
            label="标识宽度"
            suffix="%"
            min={1}
            max={100}
            step={0.1}
            value={opts.width ?? 12}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(width) => update({ width }, false)}
          />
          <SliderRow
            label="最大高度"
            suffix="%"
            min={1}
            max={100}
            step={0.1}
            value={opts.maxHeight ?? 100}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(maxHeight) => update({ maxHeight }, false)}
          />
          <label className="brand-round">
            <input
              type="checkbox"
              checked={!!opts.round}
              onChange={(e) => update({ round: e.currentTarget.checked })}
            />
            居中裁成圆形
          </label>
        </>
      )}
      {opts.mode === "prefer" || !opts.mode ? (
        <p className="selection-note">以下字体和字号用于缺少标识时显示的品牌文字。</p>
      ) : null}
    </>
  );
}
