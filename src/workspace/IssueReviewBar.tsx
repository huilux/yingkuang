import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import type { EditorDocument, PhotoAsset } from "../types";
import { checkPhoto, type CheckCursor, type LocateIssue } from "./photo-checks";

export function IssueReviewBar({ cursor, photos, documents, onReturn, onLocate, onEnd }: {
  cursor: CheckCursor;
  photos: ReadonlyMap<string, PhotoAsset>;
  documents: Record<string, EditorDocument>;
  onReturn: () => void;
  onLocate: LocateIssue;
  onEnd: () => void;
}) {
  const task = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    setChecking(false);
    return () => task.current?.abort();
  }, [photos, cursor, documents]);

  async function next() {
    // The trail already describes the reviewed set. Editing an ISO value
    // can remove its photo from the live filter without resolving other rows.
    task.current?.abort();
    const controller = new AbortController();
    task.current = controller;
    setChecking(true);
    for (let index = cursor.index + 1; index < cursor.list.length; index++) {
      const { photoId, layerId } = cursor.list[index];
      const photo = photos.get(photoId);
      if (!photo || !documents[photoId]) continue;
      const issues = await checkPhoto(cursor.cache, photo, documents[photoId], controller.signal);
      if (controller.signal.aborted) return;
      if (issues.some(issue => issue.layerId === layerId && (!cursor.onlyBlocking || issue.blocking))) {
        onLocate(photoId, layerId, { ...cursor, index });
        return;
      }
    }
    onReturn();
  }

  return (
    <div className="issue-review-bar" role="group" aria-label="连续检查">
      <button type="button" onClick={onReturn}>返回检查结果</button>
      <span>{cursor.index + 1} / {cursor.list.length}</span>
      <button type="button" onClick={next} disabled={checking || cursor.index + 1 >= cursor.list.length}>
        {checking ? "检查中…" : "下一处问题"}
      </button>
      <button type="button" aria-label="结束连续检查" title="结束连续检查" onClick={onEnd}><X /></button>
    </div>
  );
}
