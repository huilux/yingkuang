import { useState } from "react";
import { metadataOptionForSource } from "../editor-model";
import { Modal } from "../Modal";
import type { MetadataKey, PhotoMetadata } from "../types";

const examples: PhotoMetadata = {
  focalLength: "50mm", aperture: "f/2.8", shutter: "1/500s", iso: "ISO200",
  capturedDate: "2026-08-22", capturedTime: "18:30", capturedAt: "2026-08-22 18:30",
};

export function FillMetadata({ fileName, fields, onSave, onClose }: {
  fileName: string;
  fields: MetadataKey[];
  onSave: (values: PhotoMetadata) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<PhotoMetadata>({});
  const filled = Object.fromEntries(Object.entries(values).filter(([, value]) => value?.trim()));
  return (
    <Modal onClose={onClose}>
      <form className="compact-dialog metadata-form" role="dialog" aria-modal="true" aria-labelledby="fill-title"
        onSubmit={event => {
          event.preventDefault();
          if (Object.keys(filled).length) onSave(filled);
        }}>
        <div className="compact-dialog-header">
          <div><span title={fileName}>{fileName}</span><h2 id="fill-title">补充拍摄参数</h2></div>
        </div>
        <div className="compact-dialog-body">
          <p>只更新这张照片的水印。留空的参数保持原样，原片信息不会改变。</p>
          {fields.map(key => (
            <label key={key}>
              <span>{metadataOptionForSource(key).label}</span>
              <input className="text-input" value={values[key] ?? ""} maxLength={2000}
                placeholder={examples[key] ? `例如 ${examples[key]}` : undefined}
                onChange={event => setValues({ ...values, [key]: event.currentTarget.value })} />
            </label>
          ))}
        </div>
        <footer>
          <button type="button" className="button secondary" onClick={onClose}>取消</button>
          <button type="submit" className="button primary" disabled={!Object.keys(filled).length}>应用到此照片</button>
        </footer>
      </form>
    </Modal>
  );
}
