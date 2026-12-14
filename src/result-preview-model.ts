import type { EditorDocument, PhotoAsset } from "./types";

export function originalPreviewDocument(document: EditorDocument): EditorDocument {
  const result=structuredClone(document);
  Object.assign(result.frame,{type:"solid",color:"#000000",paddingX:0,paddingY:0,radius:0,shadow:0});
  delete result.frame.canvasRatio;
  delete result.frame.photoBorderWidth;
  delete result.frame.photoBorderColor;
  for(const region of Object.values(result.regions)){region.enabled=false;region.extra=0;}
  result.layers=[];delete result.distributions;delete result.alignments;
  return result;
}

export function previewStep(photos: Pick<PhotoAsset,"id">[], currentId: string, direction: number): string {
  const index=Math.max(0,photos.findIndex(photo=>photo.id===currentId));
  return photos[Math.max(0,Math.min(photos.length-1,index+direction))]?.id ?? currentId;
}
