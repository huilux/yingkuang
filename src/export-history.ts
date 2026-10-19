import { contactSheetIssue, type ContactSheet } from "./contact-sheet.ts";
import { isValidEditorDocument } from './builtin-template-catalog.ts';
import { parseSession } from './session-storage.ts';
import type { ExportJob } from './export-presets';
import type { ExportItem } from './export-workflow';
import type { ExportSettings } from './types';
import type { ExportSummary } from './types';
export type ExportOutcome='pending'|'succeeded'|'skipped'|'failed';
export type ExportTask={version:1;id:string;createdAt:number;updatedAt:number;status:'running'|'paused'|'completed';names:string[];paths:string[][];outcomes:ExportOutcome[][];summary?:ExportSummary};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function createExportTask(jobs:ExportJob[]):ExportTask{
 return {version:1,id:crypto.randomUUID(),createdAt:Date.now(),updatedAt:Date.now(),status:'running',names:jobs.map(job=>job.name),paths:jobs.map(job=>job.request.items.map(item=>item.path)),outcomes:jobs.map(job=>job.request.items.map(()=>'pending'))};
}
export function pendingExportCount(task:ExportTask){return task.outcomes.flat().filter(value=>value==='pending'||value==='failed').length;}
export function parseExportTask(value:unknown):ExportTask{
 if(!record(value)||value.version!==1||typeof value.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(value.id)||!Number.isFinite(value.createdAt)||!Number.isFinite(value.updatedAt)||!['running','paused','completed'].includes(value.status as string)||!Array.isArray(value.names)||!Array.isArray(value.paths)||!Array.isArray(value.outcomes)||value.names.length>30||value.names.length!==value.paths.length||value.names.length!==value.outcomes.length)throw new Error('导出任务记录格式无效');
 for(let i=0;i<value.names.length;i++){
  const paths=value.paths[i],outcomes=value.outcomes[i];if(typeof value.names[i]!=='string'||!Array.isArray(paths)||paths.length>10000||paths.some(path=>typeof path!=='string'||!path||path.length>32768)||new Set(paths).size!==paths.length||!Array.isArray(outcomes)||outcomes.length!==paths.length||outcomes.some(outcome=>!['pending','succeeded','skipped','failed'].includes(outcome)))throw new Error('导出任务项目清单无效');
 }
 return value as unknown as ExportTask;
}
/** Intern documents and override strings once, including frozen PNG signatures. */
export function packExportJobs(jobs:ExportJob[]):string{
 const documents:unknown[]=[],strings:string[]=[],documentIds=new Map<string,number>(),stringIds=new Map<string,number>();
 const intern=(value:string)=>{let id=stringIds.get(value);if(id===undefined){id=strings.length;strings.push(value);stringIds.set(value,id);}return id;};
 const packItem=(item:ExportItem):unknown=>{
  const key=JSON.stringify(item.document);let document=documentIds.get(key);if(document===undefined){document=documents.length;documents.push(item.document);documentIds.set(key,document);}
  return {...item,document,overrides:Object.fromEntries(Object.entries(item.overrides).filter((entry):entry is [string,string]=>entry[1]!==undefined).map(([key,value])=>[key,intern(value)])),...(item.contactSheet?{contactSheet:{...item.contactSheet,items:item.contactSheet.items.map(packItem)}}:{})};
 };
 const packed=jobs.map(job=>({name:job.name,settings:job.request.settings,items:job.request.items.map(packItem)}));
 const source=JSON.stringify({version:1,documents,strings,jobs:packed});if(new TextEncoder().encode(source).length>32*1024*1024)throw new Error('导出任务快照超过 32 MB，无法保存历史');return source;
}
export function unpackExportJobs(source:string):ExportJob[]{
 if(source.length>32*1024*1024)throw new Error('导出快照过大');const value=JSON.parse(source);
 if(!value||value.version!==1||!Array.isArray(value.documents)||!value.documents.every(isValidEditorDocument)||!Array.isArray(value.strings)||value.strings.some((text:unknown)=>typeof text!=='string'||text.length>3*1024*1024)||!Array.isArray(value.jobs)||value.jobs.length>30)throw new Error('导出快照无效');
 return value.jobs.map((job:Record<string,unknown>)=>{
  if(!record(job)||typeof job.name!=='string'||!record(job.settings)||!Array.isArray(job.items)||job.items.length>10000)throw new Error('导出规格快照无效');parseSession(JSON.stringify({paths:[],exportSettings:job.settings}));
  const unpackItem=(item:unknown,nested=false):ExportItem=>{
   if(!record(item)||typeof item.path!=='string'||!item.path||item.path.length>32768||!Number.isInteger(item.document)||!value.documents[item.document as number]||!record(item.overrides)||Object.keys(item.overrides).length>200||item.outputSuffix!==undefined&&typeof item.outputSuffix!=='string')throw new Error('导出照片快照无效');
   const overrides=Object.fromEntries(Object.entries(item.overrides).map(([key,index])=>{if(!Number.isInteger(index)||typeof value.strings[index as number]!=='string')throw new Error('导出文字快照无效');return [key,value.strings[index as number]];}));
   if(item.crop!==undefined)parseSession(JSON.stringify({paths:[item.path],cropsByPath:{[item.path]:item.crop}}));
   let contactSheet:ContactSheet|undefined;
   if(item.contactSheet!==undefined){const sheet=item.contactSheet;if(nested||!record(sheet)||contactSheetIssue(sheet.layout)||!Array.isArray(sheet.items)||!sheet.items.length||sheet.items.length>(sheet.layout as ContactSheet['layout']).columns*(sheet.layout as ContactSheet['layout']).rows||!Number.isInteger(sheet.startIndex)||((sheet.startIndex as number)<0||(sheet.startIndex as number)+sheet.items.length>10000))throw Error('拼版任务快照无效');contactSheet={layout:sheet.layout as ContactSheet['layout'],items:sheet.items.map(child=>unpackItem(child,true)),startIndex:sheet.startIndex as number};}
   return {...item,path:item.path,document:value.documents[item.document as number],overrides,...(contactSheet?{contactSheet}:{})} as unknown as ExportItem;
  };
  const items=job.items.map(item=>unpackItem(item));
  return {name:job.name,request:{settings:job.settings as unknown as ExportSettings,items}};
 });
}
export function resumeExportJobs(task:ExportTask,jobs:ExportJob[]){
 if(jobs.length!==task.names.length||jobs.some((job,i)=>job.request.items.length!==task.paths[i].length||job.request.items.some((item,j)=>item.path!==task.paths[i][j])))throw new Error('任务记录与快照不一致');
 return jobs.flatMap((job,index)=>{const items=job.request.items.filter((_,item)=>!['succeeded','skipped'].includes(task.outcomes[index][item]));return items.length?[{index,job:{...job,request:{...job.request,items}}}]:[];});
}
export function checkpointExport(task:ExportTask,jobIndex:number,path:string,outcome:Exclude<ExportOutcome,'pending'>):ExportTask{
 const index=task.paths[jobIndex]?.indexOf(path);if(index===undefined||index<0)return task;
 const outcomes=task.outcomes.map((values,job)=>job===jobIndex?values.map((value,item)=>item===index?outcome:value):values);
 return {...task,outcomes,updatedAt:Date.now()};
}
const database=()=>new Promise<IDBDatabase>((resolve,reject)=>{
 const request=indexedDB.open('yingkuang-export-history-v1',1);let blocked=false;
 request.onupgradeneeded=()=>{request.result.createObjectStore('tasks',{keyPath:'id'});request.result.createObjectStore('snapshots');};
 request.onsuccess=()=>{if(blocked)request.result.close();else resolve(request.result);};request.onerror=()=>reject(Error('无法访问导出任务历史'));request.onblocked=()=>{blocked=true;reject(Error('导出历史被其他窗口占用'));};
});
async function transact<T>(stores:string[],mode:IDBTransactionMode,run:(transaction:IDBTransaction)=>IDBRequest<T>|void):Promise<T|undefined>{
 const db=await database();try{return await new Promise<T|undefined>((resolve,reject)=>{const tx=db.transaction(stores,mode);let result:T|undefined;const request=run(tx);if(request)request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(Error('导出历史保存失败，请检查可用空间'));});}finally{db.close();}
}
export async function readExportTasks(){const values=await transact<unknown[]>(['tasks'],'readonly',tx=>tx.objectStore('tasks').getAll());return (values??[]).map(parseExportTask).sort((a,b)=>b.updatedAt-a.updatedAt);}
export async function readExportJobs(id:string){const source=await transact<string>(['snapshots'],'readonly',tx=>tx.objectStore('snapshots').get(id));if(typeof source!=='string')throw Error('导出任务快照缺失');return unpackExportJobs(source);}
export async function saveExportTask(task:ExportTask,jobs?:ExportJob[]){
 parseExportTask(task);const source=jobs?packExportJobs(jobs):undefined;
 await transact(['tasks','snapshots'],'readwrite',tx=>{tx.objectStore('tasks').put(task);if(source!==undefined)tx.objectStore('snapshots').put(source,task.id);});
}
export async function deleteExportTask(id:string){await transact(['tasks','snapshots'],'readwrite',tx=>{tx.objectStore('tasks').delete(id);tx.objectStore('snapshots').delete(id);});}
export async function clearExportTaskHistory(){await transact(['tasks','snapshots'],'readwrite',tx=>{tx.objectStore('tasks').clear();tx.objectStore('snapshots').clear();});}
