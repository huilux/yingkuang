import { resolveLayerContent } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { isNonTextSource } from "./layer-graphics";
import { layoutWatermarkText } from "./watermark-text";
import type { EditorDocument, PhotoAsset } from "./types";

/** Freeze evaluated text and measured font sizes; native receives ordinary text. */
export function freezeExportText(document: EditorDocument, photo: PhotoAsset, freezeContent=false): EditorDocument {
  return {...document,layers:document.layers.map(layer=>{
    if(isNonTextSource(layer.source)||!isVisible(layer,document.regions)||!layer.textOptions&&!freezeContent)return layer;
    const content=resolveLayerContent(layer,photo);
    if(content.issues.length)throw new Error(`${layer.name}：${content.issues.join('；')}`);
    const layout=layoutWatermarkText(layer,content.text);
    if(layout.overflow)throw new Error(`${layer.name}：文字仍超出限宽或超过 40 行，请增加宽度、允许换行或减少文字`);
    const result={...layer,source:'custom' as const,customValue:layout.text,fontSize:layout.fontSize};
    delete result.textOptions;return result;
  })};
}
