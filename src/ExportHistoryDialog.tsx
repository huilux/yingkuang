import { X } from '@phosphor-icons/react';
import { Modal } from './Modal';
import { pendingExportCount } from './export-history';
import type { useExportHistory } from './use-export-history';
export function ExportHistoryDialog({history,busy,onResume}:{history:ReturnType<typeof useExportHistory>;busy:boolean;onResume:(id:string)=>void}){
 return <Modal onClose={busy?undefined:()=>history.setOpen(false)}><section className="compact-dialog export-history-dialog" role="dialog" aria-modal="true" aria-labelledby="export-history-title"><div className="compact-dialog-header"><div><span>本机保存的冻结任务与逐项进度</span><h2 id="export-history-title">导出任务历史</h2></div><button className="icon-button" aria-label="关闭导出历史" disabled={busy} onClick={()=>history.setOpen(false)}><X/></button></div><div className="compact-dialog-body">
  <p>恢复使用任务创建时的排版和导出规格，重新预检原图、字体与输出目录。已确认成功或跳过的照片不会重跑；异常退出时尚未确认的文件可能已写入，仍按原重名策略处理。</p>
  {history.error&&<div className="field-message" role="alert"><p>{history.error}</p><button type="button" disabled={busy} onClick={()=>void history.clear()}>清空全部历史记录（保留原图和成品）</button></div>}
  <button className="button secondary" disabled={busy||history.loading} onClick={()=>void history.refresh()}>刷新任务历史</button>
  {!history.tasks.length&&<p role="status">{history.loading?'正在读取…':'尚无导出任务'}</p>}
  {history.tasks.map(task=>{const pending=pendingExportCount(task),outcomes=task.outcomes.flat();return <article className="export-history-entry" key={task.id} data-export-task={task.id}><strong>{new Date(task.createdAt).toLocaleString()} · {task.names.filter(Boolean).join(' / ')||'当前设置'}</strong><p>{task.status==='completed'?'已完成':task.status==='running'?'中断或运行中':'可恢复'} · 已完成 {outcomes.length-pending} / {outcomes.length} · 待处理 {pending}</p><p>{task.summary?.failed?`上次失败 ${task.summary.failed} 项`:'冻结排版、裁切、文字与导出设置'}</p><div><button className="button primary" disabled={busy||!pending} onClick={()=>onResume(task.id)}>恢复未完成项</button><button className="button secondary" disabled={busy} onClick={()=>void history.remove(task.id)}>删除任务记录</button></div></article>;})}
 </div><footer><button className="button secondary" disabled={busy} onClick={()=>history.setOpen(false)}>返回编辑</button></footer></section></Modal>;
}
