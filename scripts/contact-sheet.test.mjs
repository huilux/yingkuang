import test from 'node:test';import assert from 'node:assert/strict';
import {defaultContactSheet,contactSheetIssue,buildContactSheetJobs} from '../src/contact-sheet.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
import {packExportJobs,unpackExportJobs,createExportTask,checkpointExport,resumeExportJobs} from '../src/export-history.ts';
const items=Array.from({length:5},(_,index)=>({path:`/${index}.jpg`,document:createDefaultDocument(),overrides:{iso:`ISO${index}`},crop:{x:.1,y:.1,width:.8,height:.8}}));
const settings={directory:'/out',format:'png',quality:92,size:'exact',width:800,height:1000,longEdge:1200,range:'all',metadata:'supported',includeGps:true,suffix:'x',collision:'number',pngCompression:'standard'};
test('contact sheets paginate stable ordered frozen documents without modifying sources',()=>{
 const before=JSON.stringify(items),jobs=buildContactSheetJobs(items,settings,defaultContactSheet());
 assert.equal(jobs.length,1);assert.equal(jobs[0].request.items.length,2);assert.equal(jobs[0].request.items[0].contactSheet.items.length,4);assert.equal(jobs[0].request.items[1].contactSheet.startIndex,4);assert.equal(jobs[0].request.items[1].outputSuffix,'-联系表-002');assert.equal(jobs[0].request.settings.metadata,'none');assert.equal(jobs[0].request.settings.includeGps,false);assert.equal(jobs[0].request.settings.size,'original');assert.equal(JSON.stringify(items),before);
 assert.deepEqual(unpackExportJobs(packExportJobs(jobs)),JSON.parse(JSON.stringify(jobs)));
 let task=createExportTask(jobs);task=checkpointExport(task,0,'/0.jpg','succeeded');const resumed=resumeExportJobs(task,unpackExportJobs(packExportJobs(jobs)));assert.deepEqual(resumed[0].job.request.items[0].contactSheet.items.map(item=>item.path),['/4.jpg']);
});
test('invalid grids and recursive page snapshots are rejected before rendering',()=>{
 for(const patch of [{columns:0},{columns:7},{rows:1.2},{width:799},{width:12000,height:12000},{margin:500,width:800},{background:'red'},{caption:'yes'}])assert.ok(contactSheetIssue({...defaultContactSheet(),...patch}));
 assert.throws(()=>buildContactSheetJobs([],settings,defaultContactSheet()));const jobs=buildContactSheetJobs(items,settings,defaultContactSheet());assert.throws(()=>buildContactSheetJobs(jobs[0].request.items,settings,defaultContactSheet()));
 const packed=JSON.parse(packExportJobs(jobs));packed.jobs[0].items[0].contactSheet.items[0].contactSheet=structuredClone(packed.jobs[0].items[1].contactSheet);assert.throws(()=>unpackExportJobs(JSON.stringify(packed)));
});
