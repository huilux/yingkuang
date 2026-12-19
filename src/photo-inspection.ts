import type { PhotoAsset } from "./types";

export type InspectReport = { items: PhotoAsset[]; failures: Array<{path:string;reason:string}> };
export type InspectPhoto = (path: string, preserveCache?: boolean) => Promise<InspectReport>;
export type CachedIndices = (paths: readonly string[]) => Promise<number[]>;
const progressInterval = 80;

// A fast file may have reached an interrupted workspace before earlier
// selected files. Only fill gaps if the selection repeats that entire suffix
// in order. Unrelated imports retain the normal append behaviour.
export function planImportOrder(existing: string[], selection: string[], interrupted: readonly string[]) {
  const known = new Set(existing);
  const selected = [...new Set(selection)];
  const tail = new Set(interrupted);
  const repeated = selected.filter(path => tail.has(path));
  const offset = existing.length - interrupted.length;
  const resume = interrupted.length > 0 && repeated.length === interrupted.length &&
    interrupted.every((path, i) => existing[offset + i] === path && repeated[i] === path);
  const start = resume ? offset : existing.length;
  const order = new Map([
    ...existing.slice(0, start),
    ...selected.filter(path => !known.has(path) || (resume && tail.has(path))),
  ].map((path, i) => [path, i]));
  return {
    order, start,
    include(photos: PhotoAsset[]) {
      for (const photo of photos) known.add(photo.path);
    },
    completedPaths: () => [...order.keys()].filter(path => known.has(path)),
  };
}

// Full-resolution decoding can use hundreds of MB per photo. Bound the work,
// preserve source order and stop scheduling as soon as the caller cancels.
export async function inspectPhotoPaths(paths: readonly string[], inspect: InspectPhoto, options: {
  activePath?:string;
  cachedIndices?: CachedIndices;
  cancelled?:()=>boolean;
  onResult?:(report:InspectReport)=>void;
  onProgress?:(completed:number,total:number)=>void;
} = {}): Promise<InspectReport | undefined> {
  const order=paths.map((path,index)=>({path,index}));
  const active=order.findIndex(item=>item.path===options.activePath);
  if(active>0)order.unshift(...order.splice(active,1));
  const results:InspectReport[]=new Array(paths.length);
  let completed=0,stopped=false,lastProgress=0;
  const cancelled=()=>stopped || !!options.cancelled?.();
  async function read(item:typeof order[number], preserveCache: boolean) {
    try {
      const report=await inspect(item.path, preserveCache);
      if(cancelled())return;
      results[item.index]=report;completed++;
      options.onResult?.(report);
      const now=Date.now();
      if(completed===1 || completed===paths.length || now-lastProgress>=progressInterval){lastProgress=now;options.onProgress?.(completed,paths.length);}
    }catch(error){stopped=true;throw error;}
  }
  if(cancelled())return;
  // Cache names are scheduling hints, never inspection results. Finish the
  // candidate queue before allowing misses to evict entries from this batch.
  let cached = new Set<number>();
  if (options.cachedIndices) {
    try {
      cached = new Set(await options.cachedIndices(paths));
    } catch {
      // A missing or unavailable disposable cache must not prevent reopening.
    }
    if (cancelled()) return;
  }
  // Finish the saved active photo first, so startup restoration cannot select
  // another photo just because its cached thumbnail was faster to read.
  if (active >= 0) {
    await read(order.shift()!, cached.size > 0);
    if (cancelled()) return;
  }
  async function drain(queue: typeof order, preserveCache: boolean) {
    let next = 0;
    await Promise.all(Array.from({length: Math.min(2, queue.length)}, async () => {
      while (!cancelled() && next < queue.length) await read(queue[next++], preserveCache);
    }));
  }
  if (cached.size) {
    await drain(order.filter(item => cached.has(item.index)), true);
    if (cancelled()) return;
  }
  await drain(cached.size ? order.filter(item => !cached.has(item.index)) : order, false);
  if(cancelled())return;
  // The active original is intentionally protected while cache candidates are
  // being consumed. Admit that one cold result after the protected pass so a
  // full cache does not leave the same first photo cold on every reopen.
  if (active >= 0 && !cached.has(active) && paths.length >= 63 && cached.size >= paths.length - 1) {
    await read({ path: paths[active], index: active }, false);
    if (cancelled()) return;
  }
  return {items:results.flatMap(report=>report.items),failures:results.flatMap(report=>report.failures)};
}

/** Publish each import count and its thumbnails in a single UI update. Keep
 * the first usable shot immediate, then use the inspection progress cadence. */
export async function inspectPhotoBatches(
  paths: readonly string[],
  inspect: InspectPhoto,
  cancelled: () => boolean,
  publish: (report: InspectReport, completed: number) => void,
  cachedIndices?: CachedIndices,
) {
  let pending: InspectReport = { items: [], failures: [] };
  let completed = 0, published = 0;
  let firstPhoto = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (published === completed) return;
    const batch = pending;
    pending = { items: [], failures: [] };
    published = completed;
    publish(batch, completed);
  }
  try {
    await inspectPhotoPaths(paths, inspect, {
      activePath: paths[0], cancelled, cachedIndices,
      onResult(report) {
        completed++;
        pending.items.push(...report.items);
        pending.failures.push(...report.failures);
        if (firstPhoto && pending.items.length) {
          firstPhoto = false;
          flush();
        } else {
          // Progress is result-driven. If the remaining decodes stall, publish
          // this completed group anyway so it can enter the recovery record.
          timer ??= setTimeout(flush, progressInterval);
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
