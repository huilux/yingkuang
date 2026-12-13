import type { PhotoAsset } from "./types";

export type InspectReport = { items: PhotoAsset[]; failures: Array<{path:string;reason:string}> };

// Full-resolution decoding can use hundreds of MB per photo. Bound the work,
// preserve source order and stop scheduling as soon as the caller cancels.
export async function inspectPhotoPaths(paths: readonly string[], inspect: (path:string)=>Promise<InspectReport>, options: {
  activePath?:string;
  cancelled?:()=>boolean;
  onResult?:(report:InspectReport)=>void;
  onProgress?:(completed:number,total:number)=>void;
} = {}): Promise<InspectReport | undefined> {
  const order=paths.map((path,index)=>({path,index}));
  const active=order.findIndex(item=>item.path===options.activePath);
  if(active>0)order.unshift(...order.splice(active,1));
  const results:InspectReport[]=new Array(paths.length);
  let next=0,completed=0,stopped=false,lastProgress=0;
  const cancelled=()=>stopped || !!options.cancelled?.();
  async function read(item:typeof order[number]) {
    try {
      const report=await inspect(item.path);
      if(cancelled())return;
      results[item.index]=report;completed++;
      options.onResult?.(report);
      const now=Date.now();
      if(completed===1 || completed===paths.length || now-lastProgress>=80){lastProgress=now;options.onProgress?.(completed,paths.length);}
    }catch(error){stopped=true;throw error;}
  }
  if(cancelled())return;
  // Finish the saved active photo first, so startup restoration cannot select
  // another photo just because its cached thumbnail was faster to read.
  if(active>=0 && order.length){await read(order[next++]);if(cancelled())return;}
  await Promise.all(Array.from({length:Math.min(2,order.length-next)},async()=>{
    while(!cancelled() && next<order.length)await read(order[next++]);
  }));
  if(cancelled())return;
  return {items:results.flatMap(report=>report.items),failures:results.flatMap(report=>report.failures)};
}

/** Publish each import count and its thumbnails in a single UI update. Keep
 * the first usable shot immediate, then use the inspection progress cadence. */
export async function inspectPhotoBatches(
  paths: readonly string[],
  inspect: (path: string) => Promise<InspectReport>,
  cancelled: () => boolean,
  publish: (report: InspectReport, completed: number) => void,
) {
  let pending: InspectReport = { items: [], failures: [] };
  let completed = 0, published = 0;
  let firstPhoto = true;
  function flush() {
    if (published === completed) return;
    const batch = pending;
    pending = { items: [], failures: [] };
    published = completed;
    publish(batch, completed);
  }
  try {
    await inspectPhotoPaths(paths, inspect, {
      activePath: paths[0], cancelled,
      onResult(report) {
        completed++;
        pending.items.push(...report.items);
        pending.failures.push(...report.failures);
        if (firstPhoto && pending.items.length) {
          firstPhoto = false;
          flush();
        }
      },
      onProgress: flush,
    });
  } finally {
    // Cancelled and rejected requests never publish late results. A partial
    // batch completed before cancellation still belongs in the workspace.
    flush();
  }
}
