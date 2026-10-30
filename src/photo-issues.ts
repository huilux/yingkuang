import { metadataOptionForSource, resolveLayerContent } from "./editor-model.ts";
import { isVisible } from "./canvas-camera.ts";
import { isProfileSource, signatureDimensions } from "./personal-profile.ts";
import type { EditorDocument, LayerSource, PhotoAsset } from "./types";

export type PhotoIssue = {photoId:string;layerId:string;message:string;blocking:boolean};

/** The batch check and export use the same content rules; hidden layers stay excluded. */
export function photoContentIssues(photo:PhotoAsset,document:EditorDocument):PhotoIssue[] {
  return document.layers.filter(layer=>isVisible(layer,document.regions)).flatMap(layer=>{
    const content=resolveLayerContent(layer,photo);
    const issues=content.issues.map(message=>({photoId:photo.id,layerId:layer.id,message,blocking:true}));
    if(isProfileSource(layer.source)&&(!content.text.trim()||layer.source==='signatureImage'&&!signatureDimensions(content.text)))
      issues.push({photoId:photo.id,layerId:layer.id,message:`请先在个人署名中设置${layer.name}`,blocking:true});
    else if(!content.issues.length&&content.missing.length)
      issues.push({photoId:photo.id,layerId:layer.id,message:`缺少${content.missing.map(source=>metadataOptionForSource(source as LayerSource)?.label??source).join('、')}；${content.text?'已使用替代文字':'当前不显示'}`,blocking:false});
    return issues;
  });
}
