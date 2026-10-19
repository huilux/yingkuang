import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDefaultDocument,calculateGeometry} from '../src/editor-model.ts';
import {buildExportPlan} from '../src/export-workflow.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
import {presetSettings,parseExportPresets} from '../src/export-presets.ts';
const doc=()=>{const document=createDefaultDocument();document.frame.paddingX=4;document.frame.paddingY=4;for(const [id,region]of Object.entries(document.regions)){region.enabled=id==='bottom';region.extra=id==='bottom'?13:0;}return document;};
test('shared fixed canvas geometry extends borders and preserves photo aspect',()=>{
 for(const fixture of JSON.parse(readFileSync(new URL('./fixtures/fixed-canvas-geometry.json',import.meta.url)))){
  const document=doc();document.frame.canvasRatio=fixture.ratio;
  const geometry=calculateGeometry({width:fixture.sourceWidth,height:fixture.sourceHeight},document);
  for(const [field,value]of Object.entries({width:geometry.width,height:geometry.height,photoX:geometry.photo.x,photoY:geometry.photo.y}))assert.ok(Math.abs(value-fixture[field])<.01,`${field}: ${value}`);
  assert.ok(Math.abs(geometry.photo.width/geometry.photo.height-fixture.sourceWidth/fixture.sourceHeight)<.001);
 }
});
test('exact export freezes target aspect without mutating documents and rejects unsafe dimensions',()=>{
 const photo={id:'a',path:'/a.jpg',fileName:'a.jpg',width:600,height:400,metadata:{}},document=doc(),settings={directory:'/out',format:'png',quality:92,size:'exact',width:320,height:400,longEdge:1200,noUpscale:true,range:'all',suffix:'-x',metadata:'none',includeGps:false,collision:'number',pngCompression:'standard'};
 const plan=buildExportPlan({photos:[photo],documents:{a:document},activeId:'a',checkedIds:['a'],settings});
 assert.equal(plan.sampleDimensions,'320 × 400');assert.equal(plan.estimatedPixels,128000);assert.equal(plan.items[0].document.frame.canvasRatio,.8);assert.equal(document.frame.canvasRatio,undefined);assert.equal(plan.issues.length,0);
 for(const patch of [{width:0},{height:400.1},{width:16,height:1000},{width:30000,height:30000}])assert.ok(buildExportPlan({photos:[photo],documents:{a:document},activeId:'a',checkedIds:['a'],settings:{...settings,...patch}}).issues.some(issue=>issue.field==='longEdge'));
 const preset={id:'exact',name:'Exact',settings:presetSettings(settings)};assert.equal(parseExportPresets(JSON.stringify({version:1,presets:[preset]}))[0].settings.width,320);
});
test('invalid canvas ratios are rejected at document boundaries',()=>{
 for(const ratio of [0,-1,.09,10.01,'1'])assert.equal(isValidEditorDocument({...doc(),frame:{...doc().frame,canvasRatio:ratio}}),false);
 for(const ratio of [.1,1,10])assert.equal(isValidEditorDocument({...doc(),frame:{...doc().frame,canvasRatio:ratio}}),true);
});
