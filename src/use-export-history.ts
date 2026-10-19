import { useEffect, useRef, useState } from 'react';
import { checkpointExport, clearExportTaskHistory, createExportTask, deleteExportTask, pendingExportCount, readExportJobs, readExportTasks, resumeExportJobs, saveExportTask, type ExportTask } from './export-history';
import type { ExportJob } from './export-presets';
import type { ExportProgress, ExportSummary } from './types';
export type ExportHistoryRun={progress:(progress:ExportProgress)=>void;jobStarted:(index:number)=>void;jobFinished:(index:number,summary:ExportSummary)=>void;finish:(summary:ExportSummary)=>Promise<void>};
export function useExportHistory(){
 const [open,setOpen]=useState(false),[tasks,setTasks]=useState<ExportTask[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const active=useRef<ExportHistoryRun|undefined>(undefined),activeId=useRef('');
 const errorRef=useRef('');
 const report=(error:unknown,storage=true)=>{errorRef.current=`${storage?"导出任务历史未保存":"导出任务"}：${String(error)}`;setError(errorRef.current);};
 const publish=(task:ExportTask)=>setTasks(current=>[task,...current.filter(item=>item.id!==task.id)]);
 async function refresh(){setLoading(true);try{setTasks(await readExportTasks());}catch(error){report(error);}finally{setLoading(false);}}
 useEffect(()=>{let disposed=false;void readExportTasks().then(tasks=>{if(!disposed)setTasks(tasks);}).catch(error=>{if(!disposed)report(error);});return()=>{disposed=true;};},[]);
 async function load(id:string){const [all,jobs]=await Promise.all([readExportTasks(),readExportJobs(id)]);const task=all.find(task=>task.id===id);if(!task)throw Error('导出任务已不存在');const pending=resumeExportJobs(task,jobs);return {task,jobs:pending.map(value=>value.job),indices:pending.map(value=>value.index)};}
 async function begin(jobs:ExportJob[],existing?:{task:ExportTask;indices:number[]}):Promise<ExportHistoryRun|undefined>{
  try{
   errorRef.current='';setError('');
   let task=existing?{...existing.task,status:'running' as const,updatedAt:Date.now()}:createExportTask(jobs);
   const all=await readExportTasks();
   for(const entry of all.filter(entry=>entry.status==='completed').slice(15))await deleteExportTask(entry.id);
   if(all.filter(entry=>entry.status!=='completed').length>=40&&!existing)throw Error('未完成任务已达 40 个，请先删除不需要的记录');
   await saveExportTask(task,existing?undefined:jobs);publish(task);activeId.current=task.id;
   let finished=false,queue=Promise.resolve(),jobIndex=0,last={failed:0,skipped:0};
   const save=()=>{const snapshot=task;publish(snapshot);queue=queue.then(()=>saveExportTask(snapshot)).catch(report);};
   const index=(input:number)=>existing?.indices[input]??input;
   const run:ExportHistoryRun={
    jobStarted:input=>{jobIndex=input;last={failed:0,skipped:0};},
    progress:progress=>{
     if(finished)return;
     if(progress.stage==='completed-item'){
      const path=jobs[jobIndex]?.request.items[progress.current-1]?.path;
      if(path){const outcome=progress.outcome??(progress.failed>last.failed?'failed':progress.skipped>last.skipped?'skipped':'succeeded');task=checkpointExport(task,index(jobIndex),path,outcome);save();}
     }
     last={failed:progress.failed,skipped:progress.skipped};
    },
    jobFinished:(input,summary)=>{
     const count=summary.succeeded+summary.failed+summary.skipped,failed=new Set(summary.failures.map(item=>item.path));
     for(const item of jobs[input].request.items.slice(0,count)){
      const original=index(input),position=task.paths[original].indexOf(item.path);
      if(failed.has(item.path))task=checkpointExport(task,original,item.path,'failed');
      else if(!['succeeded','skipped'].includes(task.outcomes[original][position]))task=checkpointExport(task,original,item.path,'succeeded');
     }save();
    },
    finish:async summary=>{finished=true;task={...task,status:pendingExportCount(task)?'paused':'completed',summary,updatedAt:Date.now()};save();await queue;active.current=undefined;activeId.current='';},
   };
   active.current=run;return run;
  }catch(error){report(error);return undefined;}
 }
 async function remove(id:string){if(activeId.current===id)return;try{await deleteExportTask(id);setTasks(tasks=>tasks.filter(task=>task.id!==id));}catch(error){report(error);}}
 async function clear(){if(activeId.current)return;try{await clearExportTaskHistory();setTasks([]);setError('');errorRef.current='';}catch(error){report(error);}}
 return {clear,open,setOpen,tasks,error,errorRef,loading,active,refresh,load,begin,remove,report};
}
