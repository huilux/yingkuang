import { useMemo } from "react";
import type { PhotoIssue } from "../photo-issues";
import type { EditorDocument, PhotoAsset } from "../types";

type Group = { id: string; problems: PhotoIssue[]; omitted: PhotoIssue[]; substituted: PhotoIssue[] };

/** Group only the entries on the current page. A new page can add rows to
 * existing photos without duplicating their thumbnails or changing targets. */
function groupChecks(items: PhotoIssue[], limit: number) {
  const groups = new Map<string, Group>();
  for (const issue of items.slice(0, limit)) {
    const id = issue.photoId;
    let group = groups.get(id);
    if (!group) {
      group = { id, problems: [], omitted: [], substituted: [] };
      groups.set(id, group);
    }
    if (!issue.missing || issue.blocking) group.problems.push(issue);
    else if (issue.missing.fallback) group.substituted.push(issue);
    else group.omitted.push(issue);
  }
  return [...groups.values()];
}

export function PhotoCheckResults({
  photos,
  issues,
  documents,
  limit,
  onLocate,
}: {
  photos: PhotoAsset[];
  issues: PhotoIssue[];
  documents: Record<string, EditorDocument>;
  limit: number;
  onLocate: (photoId: string, layerId: string) => void;
}) {
  const byId = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const groups = useMemo(() => groupChecks(issues, limit), [issues, limit]);
  return (
    <div className="photo-check-list">
      {groups.map(({ id, problems, omitted, substituted }) => {
        const photo = byId.get(id);
        if (!photo) return null;
        const names = new Map(documents[id]?.layers.map((layer) => [layer.id, layer.name]));
        const link = (issue: PhotoIssue) => {
          const label = names.get(issue.layerId) || "水印";
          const fields = issue.missing?.fields;
          return (
            <button
              type="button"
              className="photo-check-row"
              key={issue.layerId}
              title={`${label} · ${issue.message} · 定位处理`}
              aria-label={`定位 ${photo.fileName} 的${label}`}
              onClick={() => onLocate(id, issue.layerId)}
            >
              {label}
              {fields && fields !== label ? `（${fields}）` : ""}
            </button>
          );
        };
        return (
          <section className="photo-check-group" key={id}>
            <img src={photo.thumbnailDataUrl} alt="" loading="lazy" />
            <div>
              <h3 title={photo.path}>{photo.fileName}</h3>
              {problems.map((issue, index) => (
                <div className="check-problem" key={`${issue.layerId}:${index}`}>
                  <strong data-blocking={issue.blocking}>{issue.blocking ? "阻止导出" : "提示"}</strong>
                  {link(issue)}
                  <span>{issue.message}</span>
                </div>
              ))}
              {omitted.length > 0 && (
                <div className="check-fields">
                  <span>缺少参数，未显示</span>
                  {omitted.map(link)}
                </div>
              )}
              {substituted.length > 0 && (
                <div className="check-fields">
                  <span>已用替代文字</span>
                  {substituted.map(link)}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
