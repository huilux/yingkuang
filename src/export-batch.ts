import { retryExportRequest } from "./export-workflow.ts";
import type { ExportJob } from "./export-presets.ts";
import type { ExportSummary } from "./types";

export function processedCount(counts: Pick<ExportSummary, "succeeded" | "failed" | "skipped">) {
  return counts.succeeded + counts.failed + counts.skipped;
}

export async function runExportBatch(jobs: ExportJob[], options: {
  execute: (job: ExportJob) => Promise<ExportSummary>;
  cancelled: () => boolean;
  onStart: (job: ExportJob, completed: ExportSummary) => void;
  warnings?: string[];
}): Promise<{summary: ExportSummary; retries: ExportJob[]}> {
  const started = performance.now();
  const summary: ExportSummary = {elapsedMs:0,total:jobs.reduce((sum,job)=>sum+job.request.items.length,0),succeeded:0,failed:0,skipped:0,cancelled:false,outputDirectory:jobs[0]?.request.settings.directory ?? "",failures:[],warnings:[...(options.warnings ?? [])]};
  const retries: ExportJob[] = [];
  let measuredMs = 0;
  for (const job of jobs) {
    if (options.cancelled()) { summary.cancelled=true; break; }
    options.onStart(job,structuredClone(summary));
    let result: ExportSummary;
    try { result=await options.execute(job); }
    catch (error) { result={...summary,total:job.request.items.length,succeeded:0,failed:job.request.items.length,skipped:0,cancelled:false,failures:job.request.items.map(item=>({path:item.path,fileName:item.path.split(/[/\\]/).pop() ?? item.path,reason:String(error)})),warnings:[]}; }
    summary.succeeded+=result.succeeded;summary.failed+=result.failed;summary.skipped+=result.skipped;
    measuredMs += result.elapsedMs ?? 0;
    summary.warnings.push(...(result.warnings ?? []));
    summary.failures.push(...result.failures.map(failure=>({...failure,fileName:job.name?`${job.name} · ${failure.fileName}`:failure.fileName})));
    const failed = new Set(result.failures.map(failure=>failure.path).filter(Boolean));
    if (failed.size) retries.push({name:job.name,request:retryExportRequest(job.request,failed)});
    if (result.cancelled || options.cancelled()) {
      summary.cancelled = processedCount(summary) < summary.total;
      break;
    }
  }
  summary.elapsedMs=Math.max(performance.now()-started,measuredMs);summary.warnings=[...new Set(summary.warnings)];
  return {summary,retries};
}
