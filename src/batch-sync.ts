import type { EditorDocument, PhotoAsset, WatermarkLayer } from "./types";
import { isProfileSource } from "./personal-profile.ts";
import { isGraphicSource, isNonTextSource } from "./layer-graphics.ts";

export type BatchSyncOptions = {
  frame: boolean; regions: boolean; style: boolean; position: boolean; content: boolean;
  visibility: boolean; overrides: boolean; addMissing: boolean; includeLocked: boolean;
  layerIds?: string[];
};
export const defaultBatchSyncOptions = (): BatchSyncOptions => ({frame:true,regions:true,style:false,position:false,content:false,visibility:false,overrides:false,addMissing:false,includeLocked:false});

/** Match stable layer IDs, retaining each target's content and photo data by default. */
export function synchronizeDocument(source: EditorDocument, target: EditorDocument, options: BatchSyncOptions, sourceOverrides: PhotoAsset["overrides"] = {}, targetOverrides: PhotoAsset["overrides"] = {}) {
  const document=structuredClone(target), overrides={...targetOverrides};
  if(options.frame) document.frame=structuredClone(source.frame);
  if(options.regions) document.regions=structuredClone(source.regions);
  const selected=new Set(options.layerIds ?? source.layers.map(layer=>layer.id));
  const mapped=new Map<string,string>(), positioned=new Set<string>();
  let matched=0,skipped=0,added=0;
  const editsLayers=options.style||options.position||options.content||options.visibility||options.overrides||options.addMissing;
  for(const origin of source.layers.filter(layer=>selected.has(layer.id))) {
    if(!editsLayers)continue;
    let destination=document.layers.find(layer=>layer.id===origin.id);
    if(destination?.locked&&!options.includeLocked){skipped++;continue;}
    const layerKind = (source: string) => isGraphicSource(source) ? source : source === 'signatureImage' ? 'signatureImage' : 'text';
    if(destination && !options.content && layerKind(origin.source)!==layerKind(destination.source)){skipped++;continue;}
    if(!destination) {
      if(!options.addMissing || document.layers.length>=100){skipped++;continue;}
      destination=structuredClone(origin);delete destination.groupId;
      document.layers.push(destination);added++;
    }
    mapped.set(origin.id,destination.id);matched++;
    const copy=(fields:(keyof WatermarkLayer)[])=>{for(const key of fields)Object.assign(destination!,{[key]:structuredClone(origin[key])});};
    if(options.content)copy(['source','customValue','name','textOptions','shapeOptions','paletteOptions','markOptions']);
    if(options.style)copy(
      destination.source==='signatureImage' ? ['fontSize','opacity']
      : destination.source==='shape' ? ['color','opacity','shapeOptions']
      : destination.source==='paletteStrip' ? ['color','opacity','paletteOptions']
      : destination.source==='vectorMark' ? ['color','opacity','markOptions']
      : ['fontFamily','fontSize','fontWeight','letterSpacing','lineHeight','textAlign','color','opacity']
    );
    if(options.position){copy(['region','x','y','rotation']);positioned.add(destination.id);}
    if(options.visibility)copy(['visible']);
    if(options.overrides && origin.source===destination.source && origin.source!=='custom' && !isProfileSource(origin.source) && !isNonTextSource(origin.source)) {
      if(Object.prototype.hasOwnProperty.call(sourceOverrides,origin.source))overrides[origin.source]=sourceOverrides[origin.source];
      else delete overrides[origin.source];
    }
  }
  if(options.position) {
    const rules=<T extends {layerIds:string[]}>(current:T[]|undefined,incoming:T[]|undefined) => [
      ...(current ?? []).filter(rule=>!rule.layerIds.some(id=>positioned.has(id))),
      ...(incoming ?? []).filter(rule=>rule.layerIds.every(id=>selected.has(id)&&mapped.has(id))).map(rule=>({...structuredClone(rule),layerIds:rule.layerIds.map(id=>mapped.get(id)!)})),
    ];
    const distributions=rules(document.distributions,source.distributions),alignments=rules(document.alignments,source.alignments);
    if(distributions.length)document.distributions=distributions;else delete document.distributions;
    if(alignments.length)document.alignments=alignments;else delete document.alignments;
  }
  return {document,overrides,matched,skipped,added,changed:JSON.stringify({document,overrides})!==JSON.stringify({document:target,overrides:targetOverrides})};
}
