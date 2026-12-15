import { useEffect, useMemo, useRef } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { photoContentIssues } from "../photo-issues";
import type { EditorDocument, PhotoAsset } from "../types";

export function CanvasIssues({
  photo,
  design,
  onEdit,
}: {
  photo: PhotoAsset;
  design: EditorDocument;
  onEdit?: (id: string) => void;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  const notices = useMemo(() => {
    const issues = new Map<string, string[]>();
    for (const issue of photoContentIssues(photo, design)) {
      if (issue.missing?.fallback) continue;
      const messages = issues.get(issue.layerId) ?? [];
      messages.push(issue.message);
      issues.set(issue.layerId, messages);
    }
    return design.layers.flatMap(layer => {
      const messages = issues.get(layer.id);
      return messages ? [{ layer, problem: messages.join("、") }] : [];
    });
  }, [design, photo]);

  useEffect(() => {
    if (!notices.length) return;
    function dismiss(event: Event) {
      if (root.current?.open && !root.current.contains(event.target as Node)) root.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [notices.length]);
  if (!notices.length) return null;

  function close() {
    if (!root.current) return;
    root.current.open = false;
    root.current.querySelector("summary")?.focus({ preventScroll: true });
  }
  return (
    <details
      ref={root}
      className="canvas-metadata-status"
      onKeyDown={(event) => {
        if (root.current?.open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <summary title="检查这张照片的水印">
        <WarningCircle aria-hidden />
        {notices.length}
        <span> 项水印需检查</span>
      </summary>
      <div className="canvas-issues-list">
        {notices.map(({ layer, problem }) => (
          <button
            key={layer.id}
            type="button"
            onClick={() => {
              close();
              onEdit?.(layer.id);
            }}
          >
            <strong>{layer.name}</strong>
            <span>{problem}</span>
          </button>
        ))}
      </div>
    </details>
  );
}
