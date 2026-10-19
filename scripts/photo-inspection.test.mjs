import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPhotoPaths} from '../src/photo-inspection.ts';

const report=path=>({items:[{id:path,path}],failures:[]});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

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
