import { exportFileStem, outputDimensions, type ExportItem } from "./export-workflow.ts";
import type { ExportJob } from "./export-presets";
import type { PhotoAsset } from "./types";

export const proofSource = (item: ExportItem) => item.previewPhotoId || item.path;

// A proof is a view into a job, not a selection change. The encoder preview
// may see only this item, while the actual export still receives all items.
export function makeDeliveryProof(job: ExportJob | undefined, photos: readonly PhotoAsset[], key?: string) {
  if (!job || !job.request.items.length) return;
  const { items, settings } = job.request;
  const index = key
    ? Math.max(
        0,
        items.findIndex((item) => proofSource(item) === key),
      )
    : 0;
  const item = items[index];
  function lookup(entry: ExportItem) {
    return photos.find((photo) =>
      entry.previewPhotoId ? photo.id === entry.previewPhotoId : photo.path === entry.path,
    );
  }
  const source = lookup(item);
  if (!source) return;
  const photo: PhotoAsset = { ...source, crop: item.crop, overrides: item.overrides };
  const output = outputDimensions(photo, item.document, settings);
  const suffix = item.outputSuffix ?? settings.suffix;
  return {
    index,
    source,
    photo,
    item,
    total: items.length,
    fileName: `${exportFileStem(photo)}${suffix}.${settings.format === "png" ? "png" : "jpg"}`,
    output,
    neighbours: [items[index + 1], items[index - 1]].flatMap((other) => {
      if (!other) return [];
      const input = lookup(other);
      return input
        ? [
            {
              source: input,
              photo: { ...input, crop: other.crop, overrides: other.overrides },
              doc: other.document,
              output: outputDimensions({ ...input, crop: other.crop }, other.document, settings),
            },
          ]
        : [];
    }),
    dimensions: `${output.width} × ${output.height}`,
    previewJob: { name: job.name, request: { items: [item], settings } },
    previous: index > 0 ? proofSource(items[index - 1]) : undefined,
    next: index < items.length - 1 ? proofSource(items[index + 1]) : undefined,
  };
}

export type OutputProof = ReturnType<typeof makeDeliveryProof>;
