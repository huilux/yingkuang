import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPhotoPaths,inspectPhotoBatches,planImportOrder} from '../src/photo-inspection.ts';

const report=path=>({items:[{id:path,path}],failures:[]});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("reselecting an interrupted batch fills gaps without inventing pending paths", () => {
  const plan = planImportOrder(["old", "a", "c"], ["a", "b", "c", "b", "d"], ["a", "c"]);
  assert.equal(plan.start, 1);
  plan.include(report("d").items);
  assert.deepEqual(plan.completedPaths(), ["old", "a", "c", "d"]);
  plan.include(report("b").items);
  assert.deepEqual(plan.completedPaths(), ["old", "a", "b", "c", "d"]);
});

test("unrelated selections and ordinary imports leave existing photo order untouched", () => {
  for (const [selection, interrupted] of [
    [["b", "a"], ["a", "c"]],
    [["b", "c", "a"], ["a", "c"]],
    [["a", "b", "c"], []],
  ]) {
    const plan = planImportOrder(["old", "a", "c"], selection, interrupted);
    plan.include(report("b").items);
    assert.deepEqual(plan.completedPaths(), ["old", "a", "c", "b"]);
  }
});

test('a stalled decoder does not indefinitely hide other finished photos',async()=>{
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const shown = [];
  const work = inspectPhotoBatches(['first','finished','pending'], async path => {
    if (path === 'pending') await gate;
    return report(path);
  }, () => false, result => shown.push(...result.items.map(photo => photo.path)));
  try {
    await tick();
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.deepEqual(shown, ['first', 'finished']);
  } finally {
    release();
    await work;
  }
  assert.deepEqual(shown, ['first', 'finished', 'pending']);
});

test('inspection prioritizes the active photo, bounds decodes and preserves input order',async()=>{
 const calls=[],finished=[],progress=[];let running=0,peak=0;
 const result=await inspectPhotoPaths(['a','b','c','d'],async path=>{
  calls.push(path);running++;peak=Math.max(peak,running);
  await new Promise(resolve=>setTimeout(resolve,path==='a'?12:1));running--;finished.push(path);return report(path);
 },{activePath:'c',onProgress:(n,total)=>progress.push([n,total])});
 assert.equal(calls[0],'c');assert.equal(finished[0],'c');assert.equal(peak,2);
 assert.deepEqual(result.items.map(p=>p.path),['a','b','c','d']);
 assert.deepEqual(progress[0],[1,4]);assert.deepEqual(progress.at(-1),[4,4]);
});

test("reopening an oversized workspace consumes valid records before admitting cold photos", async () => {
  const paths = Array.from({length: 120}, (_, i) => "photo-" + i);
  // The oldest retained file is the next hit a forward scan would evict.
  const present = new Set(paths.slice(-40));
  const decoded = [], published = [], progress = [];
  const result = await inspectPhotoPaths(paths, async (path, protect) => {
    if (!present.has(path) || path === paths[80]) {
      decoded.push(path);
      if (!protect) {
        present.delete(present.values().next().value);
        present.add(path);
      }
    }
    return report(path);
  }, {
    activePath: paths[3],
    cachedIndices: async input => input.flatMap((path, i) => present.has(path) ? [i] : []),
    onResult: item => published.push(item.items[0].path),
    onProgress: n => progress.push(n),
  });
  assert.equal(published[0], paths[3]);
  assert.equal(new Set(published).size, paths.length);
  assert.equal(decoded.length, 81, "only misses and the stale entry need a decode");
  assert.deepEqual(result.items.map(item => item.path), paths);
  assert.equal(progress.at(-1), paths.length);
});

test("cache discovery can be cancelled and unavailable hints never block inspection", async () => {
  const paths = Array.from({length: 90}, (_, i) => "photo-" + i);
  let stop = false;
  const cancelled = await inspectPhotoPaths(paths, () => assert.fail("started after cancellation"), {
    cachedIndices: async () => { stop = true; return [0]; }, cancelled: () => stop,
  });
  assert.equal(cancelled, undefined);
  for (const cachedIndices of [async () => {throw Error("unavailable");}, async () => [3,3,-1,999]]) {
    const result = await inspectPhotoPaths(paths, async path => report(path), {cachedIndices});
    assert.deepEqual(result.items.map(item => item.path), paths);
  }
});

test('cancellation drops in-flight results and does not start remaining photos',async()=>{
 let cancel=false;const calls=[],received=[],releases=[];
 const promise=inspectPhotoPaths(['a','b','c','d'],path=>{calls.push(path);return new Promise(resolve=>releases.push(()=>resolve(report(path))));},{cancelled:()=>cancel,onResult:r=>received.push(r)});
 await tick();assert.deepEqual(calls,['a','b']);cancel=true;releases.forEach(release=>release());
 assert.equal(await promise,undefined);assert.deepEqual(calls,['a','b']);assert.deepEqual(received,[]);
});

test('failed inspection stops other workers from publishing or scheduling results',async()=>{
 let fail,release;const calls=[],received=[];
 const promise=inspectPhotoPaths(['a','b','c'],path=>{calls.push(path);return new Promise((resolve,reject)=>{if(path==='a')fail=reject;else release=()=>resolve(report(path));});},{onResult:r=>received.push(r)});
 const rejection=assert.rejects(promise,/inspection failed/);await tick();fail(new Error('inspection failed'));await rejection;release();await tick();
 assert.deepEqual(calls,['a','b']);assert.deepEqual(received,[]);
});

test('missing originals retain ordered failure records; empty or already cancelled work stays idle',async()=>{
 const result=await inspectPhotoPaths(['missing','ok'],async path=>path==='missing'?{items:[],failures:[{path,reason:'Moved'}]}:report(path));
 assert.deepEqual(result,{items:[{id:'ok',path:'ok'}],failures:[{path:'missing',reason:'Moved'}]});
 assert.deepEqual(await inspectPhotoPaths([],()=>assert.fail()),{items:[],failures:[]});
 assert.equal(await inspectPhotoPaths(['a'],()=>assert.fail(),{cancelled:()=>true}),undefined);
});

test('batch counters match all published thumbnails and failures, including the first usable file',async()=>{
  const updates=[];
  await inspectPhotoBatches(['bad','a','b','c','d'],async path=>path==='bad'?{items:[],failures:[{path,reason:'missing'}]}:report(path),()=>false,
    (result,completed)=>updates.push({result,completed}));
  assert.equal(updates[0].completed,1);
  assert.equal(updates[0].result.failures[0].path,'bad');
  assert.equal(updates[1].result.items[0].path,'a');
  let shown=0;
  for(const {result,completed} of updates) {
    shown+=result.items.length+result.failures.length;
    assert.equal(completed,shown);
  }
  assert.equal(shown,5);
});
test('stopping a batch flushes every finished photo and discards work still in flight',async()=>{
  let stop=false;
  const waiting=[],shown=[];
  const work=inspectPhotoBatches(['a','b','c','d','e'],async path=>{
    if(path!=='a') await new Promise(resolve=>waiting.push(resolve));
    return report(path);
  },()=>stop,(result,completed)=>{shown.push(...result.items.map(p=>p.path));assert.equal(shown.length,completed);});
  await tick();
  assert.deepEqual(shown,['a']);
  waiting.shift()();await tick();
  stop=true;
  for(const release of waiting)release();
  await work;
  assert.deepEqual(shown,['a','b']);
});

test("the active cold photo cannot evict unread hits on either side of 64", async () => {
  for (const count of [2, 63, 64, 65]) {
    const paths = Array.from({length:count}, (_,i)=>String(i));
    const available = new Set(paths.slice(1));
    const reads = [], missing = [];
    const result = await inspectPhotoPaths(paths, async (path, protect) => {
      reads.push(path);
      if (!available.has(path)) {
        missing.push(path);
        if (!protect) available.clear();
      }
      return report(path);
    }, {
      activePath: paths[0],
      cachedIndices: async input => input.flatMap((path,i)=>available.has(path)?[i]:[]),
    });
    assert.deepEqual(missing, count >= 63 ? ["0","0"] : ["0"], "valid hits lost in a batch of "+count);
    assert.equal(reads[0],"0");
    assert.deepEqual(result.items.map(item=>item.path),paths);
  }
});
