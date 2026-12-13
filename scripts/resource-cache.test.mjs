import test from 'node:test';
import assert from 'node:assert/strict';
import {ResourceCache} from '../src/resource-cache.ts';

test('pending loads are shared, failures retry, and retained decoded cost is bounded', async()=>{
 const cache=new ResourceCache(10,2,value=>value.cost);let calls=0,finish;
 const load=()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
 const first=cache.read('a',load),second=cache.read('a',load);
 assert.equal(first,second);await Promise.resolve();assert.equal(calls,1);finish({cost:4});assert.equal(await first,await second);
 await cache.read('b',async()=>({cost:4}));await cache.read('a',load);await cache.read('c',async()=>({cost:4}));
 assert.ok(cache.retainedWeight<=10);let reloaded=0;await cache.read('b',async()=>{reloaded++;return {cost:4};});assert.equal(reloaded,1);
 await assert.rejects(cache.read('bad',async()=>{throw Error('missing');}),/missing/);
 assert.deepEqual(await cache.read('bad',async()=>({cost:1})),{cost:1});
 await cache.read('huge',async()=>({cost:11}));assert.ok(cache.retainedWeight<=10);
});

test('invalidated in-flight results cannot repopulate or replace newer cache entries',async()=>{
 const cache=new ResourceCache(10,2,value=>value.cost);let finish;
 const old=cache.read('a',()=>new Promise(resolve=>{finish=resolve;}));await Promise.resolve();
 cache.clear();const fresh=await cache.read('a',async()=>({cost:2,name:'fresh'}));finish({cost:3,name:'old'});await old;
 assert.equal(await cache.read('a',async()=>{throw Error('unexpected reload');}),fresh);
 cache.remove(key=>key==='a');assert.equal(cache.size,0);
});

test('synchronous photo lookups do not promote stale entries or retain evicted pixels',async()=>{
  const cache=new ResourceCache(10,2,item=>item.cost);
  const a=cache.read('a',async()=>({cost:3}));
  assert.equal(cache.peek('a'),undefined);
  assert.equal(await a,cache.peek('a'));
  await cache.read('b',async()=>({cost:3}));
  assert.ok(cache.peek('a'));
  await cache.read('c',async()=>({cost:3}));
  assert.equal(cache.peek('a'),undefined);
  assert.ok(cache.peek('b'));
  await cache.read('large',async()=>({cost:11}));
  assert.equal(cache.peek('large'),undefined);
  cache.clear();
  assert.equal(cache.peek('c'),undefined);
});
