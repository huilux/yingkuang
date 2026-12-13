import { pixelDetail, pixelLabel } from "../pixels";
import { useEffect, useId, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Modal } from "../Modal";
import type { InspectReport } from "../photo-inspection";
import type { PhotoAsset } from "../types";

function Version({ photo, label }: { photo: PhotoAsset; label: string }) {
  const { camera, iso, focalLength, capturedAt } = photo.metadata;
  return (
    <figure>
      <img src={photo.thumbnailDataUrl} alt={label} />
      <figcaption>
        <strong title={pixelDetail(photo)}>
          {label} · {pixelLabel(photo)}
        </strong>
        <span>{[camera, focalLength, iso, capturedAt].filter(Boolean).join(" · ") || "无拍摄参数"}</span>
      </figcaption>
    </figure>
  );
}

export function SourceReview({
  photo,
  onAccept,
  onClose,
}: {
  photo: PhotoAsset;
  onAccept: (next: PhotoAsset) => void;
  onClose: () => void;
}) {
  const title = useId();
  const [candidate, setCandidate] = useState<PhotoAsset>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void invoke<InspectReport>("inspect_images_resilient", { paths: [photo.path] })
      .then((report) => {
        if (!active) return;
        const item = report.items[0];
        if (!item || item.path !== photo.path || item.id !== photo.id) {
          setError(report.failures[0]?.reason ?? "无法确认同一路径的原片");
          return;
        }
        setCandidate(item);
      })
      .catch((cause) => {
        if (active) setError(String(cause));
      });
    return () => {
      active = false;
    };
  }, [photo.id, photo.path]);
  const unchanged = candidate && photo.sourceRevision && candidate.sourceRevision === photo.sourceRevision;
  return (
    <Modal onClose={onClose}>
      <section
        className="compact-dialog source-review"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <header className="compact-dialog-header">
          <h2 id={title}>核对原片 · {photo.fileName}</h2>
        </header>
        <div className="compact-dialog-body">
          <div className="source-pair">
            <Version photo={photo} label="工作区版本" />
            {candidate ? (
              <Version photo={candidate} label="磁盘版本" />
            ) : error ? (
              <span role="alert">{error}</span>
            ) : (
              <span role="status">正在读取原片…</span>
            )}
          </div>
          <p>
            {unchanged
              ? "原片与工作区版本一致。"
              : "重新载入后，拍摄参数和排版将按新版本更新。原有裁切和手动值会保留，请重新审阅成品。此照片的旧版编辑历史将清除。"}
          </p>
        </div>
        <footer>
          <button data-modal-initial className="button secondary" onClick={onClose} type="button">
            取消
          </button>
          <button
            className="button primary"
            type="button"
            disabled={!candidate || !!unchanged}
            onClick={() => candidate && onAccept(candidate)}
          >
            重新载入并检查
          </button>
        </footer>
      </section>
    </Modal>
  );
}
