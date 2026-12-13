import test from 'node:test';import assert from 'node:assert/strict';
import {defaultContactSheet,contactSheetIssue,buildContactSheetJobs,contactSheetDocument,contactSheetDimensions,contactSheetRatios,contactSheetSizes} from '../src/contact-sheet.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
import {retryExportRequest} from '../src/export-workflow.ts';
const items=Array.from({length:5},(_,index)=>({path:`/${index}.jpg`,document:createDefaultDocument(),overrides:{iso:`ISO${index}`},crop:{x:.1,y:.1,width:.8,height:.8}}));
const settings={directory:'/out',format:'png',quality:92,size:'exact',width:800,height:1000,longEdge:1200,range:'all',metadata:'supported',includeGps:true,suffix:'x',collision:'number',pngCompression:'standard'};
test('contact sheets paginate stable ordered frozen documents without modifying sources',()=>{
 const before=JSON.stringify(items),jobs=buildContactSheetJobs(items,settings,{...defaultContactSheet(),useTemplate:true});
 assert.equal(jobs.length,1);assert.equal(jobs[0].request.items.length,2);assert.equal(jobs[0].request.items[0].contactSheet.items.length,4);assert.equal(jobs[0].request.items[1].contactSheet.startIndex,4);assert.equal(jobs[0].request.items[1].outputSuffix,'-拼图-002');assert.equal(jobs[0].request.settings.metadata,'none');assert.equal(jobs[0].request.settings.includeGps,false);assert.equal(jobs[0].request.settings.size,'original');assert.equal(JSON.stringify(items),before);
 const retry=retryExportRequest(jobs[0].request,new Set(['/4.jpg']));assert.equal(retry.items.length,1);assert.equal(retry.items[0].outputSuffix,'-拼图-002');assert.deepEqual(retry.items[0].contactSheet.items.map(item=>item.path),['/4.jpg']);assert.deepEqual(retry.settings,jobs[0].request.settings);
});
test('invalid grids and recursive page snapshots are rejected before rendering',()=>{
 for(const patch of [{columns:0},{columns:7},{rows:1.2},{width:63},{height:0},{width:12000,height:12000},{margin:500,width:800},{background:'red'},{caption:'yes'},{useTemplate:'yes'},{fit:'stretch'}])assert.ok(contactSheetIssue({...defaultContactSheet(),...patch}));
 assert.throws(()=>buildContactSheetJobs([],settings,defaultContactSheet()));const jobs=buildContactSheetJobs(items,settings,defaultContactSheet());assert.throws(()=>buildContactSheetJobs(jobs[0].request.items,settings,defaultContactSheet()));
});
test('photo-only jobs strip template decoration while retaining crop and untouched originals',()=>{
 const original=JSON.stringify(items),layout=defaultContactSheet(),jobs=buildContactSheetJobs(items,settings,layout);
 const child=jobs[0].request.items[0].contactSheet.items[0];
 assert.equal(layout.useTemplate,false);assert.equal(layout.fit,'cover');assert.deepEqual(child.crop,items[0].crop);
 assert.equal(child.document.layers.length,0);assert.equal(child.document.frame.paddingX,0);assert.equal(child.document.frame.paddingY,0);assert.equal(child.document.frame.canvasRatio,undefined);assert.equal(child.document.alignments,undefined);assert.equal(child.document.distributions,undefined);
 assert.ok(Object.values(child.document.regions).every(region=>!region.enabled));assert.equal(JSON.stringify(items),original);
 assert.equal(contactSheetDocument(items[0].document,true),items[0].document);
 const {useTemplate,fit,...legacy}=layout;assert.equal(contactSheetIssue(legacy),'');
 assert.deepEqual(buildContactSheetJobs(items,settings,legacy)[0].request.items[0].contactSheet.items[0].document,items[0].document);
});
test('every canvas proportion and resolution yields a valid canvas with the requested long edge',()=>{
 for(const {ratio}of contactSheetRatios)for(const edge of contactSheetSizes){const size=contactSheetDimensions(ratio,edge);assert.equal(Math.max(size.width,size.height),edge);assert.ok(Math.abs(size.width-size.height*ratio)<=1);assert.equal(contactSheetIssue({...defaultContactSheet(),...size}),'');}
});
