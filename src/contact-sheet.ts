import type { ExportItem } from './export-workflow';
import type { ExportSettings } from './types';
import type { ExportJob } from './export-presets';
export type ContactSheetLayout={columns:number;rows:number;width:number;height:number;margin:number;gap:number;background:string;caption:boolean};
export type ContactSheet={layout:ContactSheetLayout;items:ExportItem[];startIndex:number};
export const defaultContactSheet=():ContactSheetLayout=>({columns:2,rows:2,width:2400,height:1800,margin:60,gap:30,background:'#ffffff',caption:false});
export function contactSheetIssue(value:unknown):string{
 if(!value||typeof value!=='object')return '拼版设置无效';const layout=value as ContactSheetLayout;
 for(const [key,min,max]of [['columns',1,6],['rows',1,6],['width',800,12000],['height',800,12000],['margin',0,500],['gap',0,200]] as const)if(!Number.isInteger(layout[key])||layout[key]<min||layout[key]>max)return '拼版列/行须为 1–6，宽高 800–12000，边距 0–500，间隔 0–200，均须为整数';
 if(layout.width*layout.height>64_000_000||typeof layout.caption!=='boolean'||!/^#[0-9a-f]{6}$/i.test(layout.background))return '拼版最多 6400 万像素，背景须为有效颜色';
 const caption=layout.caption?Math.max(12,Math.min(32,Math.floor(Math.min(layout.width,layout.height)/80)))+12:0;
 if((layout.width-2*layout.margin-(layout.columns-1)*layout.gap)/layout.columns<64||(layout.height-2*layout.margin-(layout.rows-1)*layout.gap)/layout.rows-caption<64)return '边距和间隔过大，每个照片单元至少须为 64 × 64 像素';return '';
}
export function buildContactSheetJobs(items:ExportItem[],settings:ExportSettings,layout:ContactSheetLayout):ExportJob[]{
 const issue=contactSheetIssue(layout);if(issue)throw Error(issue);if(!items.length||items.length>10000||items.some(item=>item.contactSheet))throw Error('请选择 1–10000 张照片，不能嵌套拼版');
 const capacity=layout.columns*layout.rows,pages:ExportItem[]=[];
 for(let start=0;start<items.length;start+=capacity){const source=items[start],document=structuredClone(source.document);document.layers=[];delete document.alignments;delete document.distributions;document.frame={...document.frame,canvasRatio:undefined,paddingX:0,paddingY:0,radius:0,shadow:0};for(const region of Object.values(document.regions))region.enabled=false;
  pages.push({path:source.path,document,overrides:{},outputSuffix:`-联系表-${String(pages.length+1).padStart(3,'0')}`,contactSheet:{layout:structuredClone(layout),items:structuredClone(items.slice(start,start+capacity)),startIndex:start}});
 }
 return [{name:'联系表',request:{items:pages,settings:{...settings,size:'original',width:undefined,height:undefined,range:'all',metadata:'none',includeGps:false,suffix:'-联系表',suffixMode:'custom'}}}];
}
