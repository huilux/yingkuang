import test from 'node:test';
import assert from 'node:assert/strict';
import {createExportTask,packExportJobs,unpackExportJobs,resumeExportJobs,checkpointExport,parseExportTask,pendingExportCount} from '../src/export-history.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
const jobs=()=>['Share','Archive'].map(name=>({name,request:{settings:{directory:'/original',format:'jpeg',quality:92,size:'original',longEdge:1200,noUpscale:true,metadata:'none',includeGps:false,suffix:'-frame',collision:'number',pngCompression:'standard',range:'all'},items:['a','b','c'].map(path=>({path:`/${path}.jpg`,document:createDefaultDocument(),overrides:{camera:'Frozen camera',signatureImage:'data:image/png;base64,'+'A'.repeat(20000)},crop:{x:.1,y:.1,width:.8,height:.8},outputSuffix:`-${name}`}))}}));
test('frozen jobs round trip, interning repeated documents and signature strings',()=>{
 const original=jobs(),packed=packExportJobs(original),restored=unpackExportJobs(packed);
 assert.deepEqual(restored,original);assert.ok(packed.length<JSON.stringify(original).length/2);original[0].request.items[0].document.frame.paddingX=80;assert.notEqual(restored[0].request.items[0].document.frame.paddingX,80);
});
test('resume retains failed and unprocessed items per variant and excludes confirmed success/skip',()=>{
 const original=jobs(),task=createExportTask(original);let next=checkpointExport(task,0,'/a.jpg','succeeded');next=checkpointExport(next,0,'/b.jpg','failed');next=checkpointExport(next,1,'/a.jpg','skipped');
 assert.equal(pendingExportCount(next),4);assert.equal(task.outcomes[0][0],'pending');assert.deepEqual(resumeExportJobs(next,original).map(({index,job})=>({index,paths:job.request.items.map(item=>item.path)})),[{index:0,paths:['/b.jpg','/c.jpg']},{index:1,paths:['/b.jpg','/c.jpg']}]);
 assert.equal(resumeExportJobs(next,original)[0].job.request.settings.directory,'/original');assert.throws(()=>resumeExportJobs(next,original.slice(1)));
 assert.deepEqual(parseExportTask(JSON.parse(JSON.stringify(next))),next);
});
test('corrupt task and snapshot schemas fail without exposing executable data',()=>{
 const original=jobs(),task=createExportTask(original),packed=JSON.parse(packExportJobs(original));
 for(const patch of [{version:2},{outcomes:[[]]},{paths:[['a','a']]},{status:'unknown'}])assert.throws(()=>parseExportTask({...task,...patch}));
 for(const mutate of [value=>{value.version=2;},value=>{value.jobs[0].items[0].document=999;},value=>{value.jobs[0].items[0].overrides.camera=999;},value=>{value.documents[0].layers[0].fontSize=0;},value=>{value.jobs[0].settings.size='bad';}]){const value=structuredClone(packed);mutate(value);assert.throws(()=>unpackExportJobs(JSON.stringify(value)));}
});
