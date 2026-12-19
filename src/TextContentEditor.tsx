import { useRef, useState } from "react";
import { metadataOptionsForPhoto, resolveLayerContent } from "./editor-model";
import { isNonTextSource } from "./layer-graphics";
import { SelectControl } from "./SelectControl";
import type { PhotoAsset, WatermarkLayer } from "./types";

export function TextContentEditor({
  layer,
  photo,
  onChange,
  onCancel,
}: {
  layer: WatermarkLayer;
  photo: PhotoAsset;
  onChange: (patch: Partial<WatermarkLayer>, record?: boolean) => void;
  onCancel?: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const typing = useRef(false);
  const composing = useRef(false);
  const [composition, setComposition] = useState<string>();
  function change(text: string) {
    setError("");
    if (text === layer.customValue || (onCancel && !text.trim())) return;
    // Capture a single undo point for continuous typing, including IME commits.
    onChange({ customValue: text }, !typing.current);
    typing.current = true;
  }
  const content = resolveLayerContent(layer, photo);
  function insert(variable: string) {
    if (!variable) return;
    const start = input.current?.selectionStart ?? layer.customValue.length,
      end = input.current?.selectionEnd ?? start;
    const token = `{${variable}}`,
      text = layer.customValue.slice(0, start) + token + layer.customValue.slice(end);
    if (text.length > 2000) {
      setError("文字内容最多 2000 个字符，请缩短后插入。");
      return;
    }
    setError("");
    onChange({ customValue: text, textOptions: { ...layer.textOptions, variables: true } });
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(start + token.length, start + token.length);
    });
  }
  return (
    <div
      className="text-content-editor"
      onKeyDown={(event) => {
        if (
          onCancel &&
          event.key === "Escape" &&
          !event.nativeEvent.isComposing &&
          !composing.current &&
          !event.defaultPrevented
        ) {
          event.stopPropagation();
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <label className="field">
        <span>文字内容</span>
        <textarea
          ref={input}
          className="text-input caption-input"
          aria-label="文字内容"
          rows={2}
          maxLength={2000}
          value={composition ?? layer.customValue}
          placeholder="输入水印文字或插入参数"
          onCompositionStart={(event) => {
            composing.current = true;
            setComposition(event.currentTarget.value);
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            setComposition(undefined);
            change(event.currentTarget.value);
          }}
          onBlur={() => {
            typing.current = false;
          }}
          onChange={(event) => {
            if (composing.current) setComposition(event.currentTarget.value);
            else change(event.currentTarget.value);
          }}
        />
      </label>
      <label className="field variable-picker">
        <span>插入参数</span>
        <SelectControl aria-label="插入文字参数" value="" onChange={(event) => insert(event.currentTarget.value)}>
          <option value="">选择参数，插入到光标位置</option>
          {metadataOptionsForPhoto(photo)
            .filter((option) => option.source !== "custom" && option.source !== "brandMark" && !isNonTextSource(option.source))
            .map((option) => (
              <option key={option.source} value={option.source}>
                {option.label}
              </option>
            ))}
          <option value="capturedAt|YYYY-MM-DD">拍摄日期 · YYYY-MM-DD</option>
          <option value="capturedAt|HH:mm">拍摄时间 · HH:mm</option>
        </SelectControl>
      </label>
      {layer.textOptions?.variables && (
        <p className="variable-result">当前照片：{content.text || "（不显示）"}</p>
      )}
      {error && (
        <p className="field-message" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
