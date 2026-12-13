import type { ExportSettings } from './types';
export function jpegTargetIssue(settings:Pick<ExportSettings,'format'|'quality'|'targetKb'|'minQuality'>){
 if(settings.targetKb===undefined)return '';
 if(settings.format!=='jpeg')return '目标文件大小只支持 JPEG';
 if(!Number.isInteger(settings.targetKb)||settings.targetKb<16||settings.targetKb>100000)return 'JPEG 目标大小须为 16–100000 KiB 的整数';
 const minimum=settings.minQuality??40;
 if(!Number.isInteger(minimum)||minimum<1||minimum>100||minimum>settings.quality)return 'JPEG 最低质量须为 1–100 的整数，且不高于上方 JPEG 质量';
 return '';
}
