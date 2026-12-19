import test from 'node:test';
import assert from 'node:assert/strict';
import {applyExportPreset,buildPresetBatch,defaultExportPresets,parseExportPresets,presetSettings,matchesExportPreset} from '../src/export-presets.ts';
import {runExportBatch} from '../src/export-batch.ts';
import {createDefaultDocument} from '../src/editor-model.ts';

const settings={directory:'/original-output',range:'current',...defaultExportPresets()[1].settings};
const photo={id:'a',path:'/photos/a.jpg',fileName:'a.jpg',width:6000,height:4000,metadata:{},crop:{x:0,y:0,width:1,height:1,rotation:90}};
const input=()=>({photos:[structuredClone(photo)],documents:{a:createDefaultDocument()},activeId:'a',checkedIds:['a'],settings:structuredClone(settings)});

test('applied preset status distinguishes manual edits while ignoring destination and legacy missing fields',()=>{
  const preset=defaultExportPresets()[0],applied=applyExportPreset(settings,preset);
  assert.equal(matchesExportPreset(applied,preset),true);
  assert.equal(matchesExportPreset({...applied,directory:'/another-output',range:'all'},preset),true);
  assert.equal(matchesExportPreset({...applied,quality:79},preset),false);
  assert.equal(matchesExportPreset({...applied,metadata:'supported',includeGps:true},preset),false);
  const legacy=structuredClone(preset);delete legacy.settings.suffixMode;
  assert.equal(matchesExportPreset(applyExportPreset(settings,legacy),legacy),true);
  assert.deepEqual(preset,defaultExportPresets()[0]);
});

test('presets validate and preserve the current directory and photo range without storing them',()=>{
  const presets=defaultExportPresets(),applied=applyExportPreset(settings,presets[0]);
  assert.equal(applied.directory,settings.directory);assert.equal(applied.range,settings.range);assert.equal(applied.longEdge,2400);assert.equal(applied.metadata,'none');
  const picked=presetSettings(settings);assert.equal(picked.directory,undefined);assert.equal(picked.range,undefined);
  assert.deepEqual(parseExportPresets(JSON.stringify({version:1,presets})),presets);
  for(const patch of [{quality:0},{longEdge:30001},{suffix:'../../bad'},{format:'webp'},{includeGps:'yes'},{collision:'overwrite'}]) assert.throws(()=>parseExportPresets(JSON.stringify({version:1,presets:[{...presets[0],settings:{...presets[0].settings,...patch}}]})));
  assert.throws(()=>parseExportPresets(JSON.stringify({version:1,presets:[presets[0],presets[0]]})));
  assert.throws(()=>parseExportPresets(JSON.stringify({version:2,presets})));
});

test('multiple variants freeze each configuration and use different bounded suffixes even for similar Unicode names',()=>{
  const presets=defaultExportPresets();presets[0].name='摄影'.repeat(30);presets[1].name='摄影'.repeat(29)+'🖼';
  const source=input(),batch=buildPresetBatch(source,presets,presets.map(preset=>preset.id));
  assert.deepEqual(batch.issues,[]);assert.equal(batch.jobs.length,2);
  const [social,archive]=batch.jobs.map(job=>job.request);
  assert.notEqual(social.items[0].outputSuffix,archive.items[0].outputSuffix);
  assert.equal(buildPresetBatch(source,presets,[presets[1].id]).jobs[0].request.items[0].outputSuffix,archive.items[0].outputSuffix);
  for(const job of batch.jobs)assert.ok([...job.request.items[0].outputSuffix].length<=80);
  assert.equal(social.settings.longEdge,2400);assert.equal(archive.settings.size,'original');
  assert.equal(social.items[0].crop.rotation,90);assert.equal(social.settings.directory,settings.directory);
  const before=structuredClone(batch);source.documents.a.layers[0].x=77;presets[0].settings.quality=1;
  assert.deepEqual(batch,before);
  assert.ok(batch.plan.sampleFileName.includes(social.items[0].outputSuffix));
  assert.ok(buildPresetBatch(input(),presets,['missing']).issues.length);
  const single=buildPresetBatch(input(),presets,[]);assert.equal(single.jobs.length,1);assert.equal(single.jobs[0].name,'');
});

const result=(job,patch={})=>({elapsedMs:12500,total:job.request.items.length,succeeded:job.request.items.length,failed:0,skipped:0,cancelled:false,outputDirectory:job.request.settings.directory,failures:[],warnings:[],...patch});
test('preset filename samples use the migrated disk name with the preset suffix',()=>{
  const source=input();source.photos[0].path='/moved/photos/Original (2).JPG';source.photos[0].fileName='Original.JPG';
  const batch=buildPresetBatch(source,defaultExportPresets(),['social']);
  assert.equal(batch.plan.sampleFileName,`Original (2)${batch.jobs[0].request.items[0].outputSuffix}.jpg`);
});

test('sequential variants aggregate results and retry only the failed variant with its frozen snapshot',async()=>{
  const jobs=buildPresetBatch(input(),defaultExportPresets(),['social','archive']).jobs,calls=[],starts=[];
  const output=await runExportBatch(jobs,{cancelled:()=>false,onStart:(job,before)=>starts.push({name:job.name,succeeded:before.succeeded}),execute:async job=>{calls.push(job.name);return result(job,job.name==='高清留存'?{succeeded:0,failed:1,failures:[{path:photo.path,fileName:photo.fileName,reason:'disk'}]}:{});}});
  assert.deepEqual(calls,['社交分享','高清留存']);assert.equal(output.summary.total,2);assert.equal(output.summary.succeeded,1);assert.equal(output.summary.failed,1);
  assert.equal(output.summary.elapsedMs,25000);assert.equal(starts[1].succeeded,1);
  assert.equal(output.retries.length,1);assert.equal(output.retries[0].name,'高清留存');assert.deepEqual(output.retries[0].request,jobs[1].request);
  assert.ok(output.summary.failures[0].fileName.includes('高清留存'));
});

test('cancelling stops unopened variants, and one variant failure does not discard successes',async()=>{
  const jobs=buildPresetBatch(input(),defaultExportPresets(),['social','archive']).jobs;
  let cancel=false,calls=0;
  const stopped=await runExportBatch(jobs,{cancelled:()=>cancel,onStart:()=>{},execute:async job=>{calls++;cancel=true;return result(job);}});
  assert.equal(calls,1);assert.equal(stopped.summary.cancelled,true);assert.equal(stopped.summary.total,2);assert.equal(stopped.summary.succeeded,1);assert.equal(stopped.summary.failed,0);
  const failed=await runExportBatch(jobs,{cancelled:()=>false,onStart:()=>{},execute:async job=>{if(job.name==='社交分享')throw new Error('worker failed');return result(job);}});
  assert.equal(failed.summary.failed,1);assert.equal(failed.summary.succeeded,1);assert.equal(failed.retries.length,1);assert.equal(failed.retries[0].name,'社交分享');
  assert.equal(failed.summary.failures[0].path,photo.path);
});

test("a late stop cannot turn a completed last file into a cancelled batch", async () => {
  const jobs = buildPresetBatch(input(), defaultExportPresets(), ["social"]).jobs;
  let stop = false;
  const { summary } = await runExportBatch(jobs, {
    cancelled: () => stop,
    onStart: () => {},
    execute: async job => {
      stop = true;
      return result(job);
    },
  });
  assert.equal(summary.succeeded, 1);
  assert.equal(summary.cancelled, false);
});

test('preset application isolates optional JPEG limits and exact dimensions from the previous settings',()=>{
 const current={...settings,size:'exact',width:800,height:1000,targetKb:64,minQuality:10},archive=defaultExportPresets()[1];
 const applied=applyExportPreset(current,archive);for(const field of ['width','height','targetKb','minQuality'])assert.equal(applied[field],undefined,`${field} leaked from the previous configuration`);
 assert.equal(applied.directory,current.directory);assert.equal(applied.range,current.range);
 assert.equal(matchesExportPreset({...applied,targetKb:64,minQuality:10},archive),false,'An added JPEG limit must count as a modified preset');
 const batch=buildPresetBatch({...input(),settings:current},defaultExportPresets(),['social','archive']);assert.equal(batch.issues.length,0);assert.ok(batch.jobs.every(job=>job.request.settings.targetKb===undefined&&job.request.settings.width===undefined));
 const exact={id:'exact',name:'Exact',settings:{...archive.settings,size:'exact',width:1200,height:1500}};const result=applyExportPreset(current,exact);assert.equal(result.width,1200);assert.equal(result.height,1500);assert.equal(result.targetKb,undefined);assert.equal(matchesExportPreset(result,exact),true);
 const targeted={...archive,settings:{...archive.settings,targetKb:500}};assert.equal(matchesExportPreset({...applyExportPreset(settings,targeted),minQuality:40},targeted),true);
});
