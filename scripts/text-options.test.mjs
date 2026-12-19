import test from 'node:test';
import assert from 'node:assert/strict';
import {expandTextPattern,isValidTextOptions,fitTextSize} from '../src/text-options.ts';
import {createDefaultDocument,resolveLayerContent,resolveLayerText,builtInTemplates} from '../src/editor-model.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
import {prepareOfficialCatalog} from '../src/official-templates.ts';
import {diffTemplates} from '../src/template-diff.ts';
import {buildExportPlan} from '../src/export-workflow.ts';
const values={camera:'LUMIX',iso:'ISO100',capturedAt:'2026:10:19 08:09:10'},resolve=key=>values[key];
test('variables format dates, preserve literal braces and never recursively interpret metadata',()=>{
 assert.equal(expandTextPattern('{camera} · {capturedAt|YYYY-MM-DD} · {capturedAt|HH:mm}',resolve).text,'LUMIX · 2026-10-19 · 08:09');
 assert.equal(expandTextPattern('{{camera}} {iso}',resolve).text,'{camera} ISO100');
 assert.equal(expandTextPattern('{camera}',()=>'{iso}').text,'{iso}');
 assert.equal(expandTextPattern('{capturedAt|DD/MM/YYYY}',resolve).text,'19/10/2026');
});
test('optional missing groups disappear, required missing values follow explicit policy',()=>{
 assert.equal(expandTextPattern('{camera}[[ · {lens}]]',resolve).text,'LUMIX');
 assert.equal(expandTextPattern('{camera} · {lens}',resolve).text,'');
 assert.equal(expandTextPattern('{camera} · {lens}',resolve,{missing:'fallback',fallback:'Unknown'}).text,'LUMIX · Unknown');
 assert.match(expandTextPattern('{lens}',resolve,{missing:'error'}).issues.join(''),/lens/);
});
test('malformed templates, unsupported formats, image data and oversized expansions produce actionable errors',()=>{
 for(const pattern of ['{camera','{camera|bogus}','{signatureImage}','[[{camera}'])assert.ok(expandTextPattern(pattern,resolve).issues.length,pattern);
 assert.ok(expandTextPattern('{camera}{camera}',()=> 'x'.repeat(1500)).issues.length);
});
test('literal defaults and each photo overrides remain compatible; unknown variables cannot access object prototypes',()=>{
 const layer={...createDefaultDocument().layers[0],source:'custom',customValue:'{camera}'},photo={metadata:{camera:'Original'},overrides:{camera:'Mine'}};
 assert.equal(resolveLayerText(layer,photo),'{camera}');layer.textOptions={variables:true};assert.equal(resolveLayerText(layer,photo),'Mine');
 layer.customValue='{constructor}';assert.match(resolveLayerContent(layer,photo).issues[0],/未知/);
});
test('smart options validate and persist through sanitized publication without arbitrary properties',()=>{
 for(const value of [{maxWidth:201},{maxHeight:201},{maxHeight:-1},{maxHeight:"12"},{minFontSize:0},{variables:'true'},{missing:'unknown'},{wrap:'yes'}])assert.equal(isValidTextOptions(value),false);
 const templates=builtInTemplates(),layer=templates[0].layouts.landscape.layers[0];layer.source='custom';layer.customValue='{camera}';layer.textOptions={variables:true,missing:'fallback',fallback:'Camera',maxWidth:70,maxHeight:12,minFontSize:8,wrap:true,privateField:'strip'};
 assert.ok(isValidEditorDocument(templates[0].layouts.landscape));const published=prepareOfficialCatalog(templates,templates[0].id,'smart-test',100);
 assert.equal(published.templates[0].layouts.landscape.layers[0].textOptions.maxHeight,12);
 assert.equal(published.templates[0].layouts.landscape.layers[0].textOptions.wrap,true);assert.equal(published.templates[0].layouts.landscape.layers[0].textOptions.privateField,undefined);
 assert.deepEqual(diffTemplates(templates[0],structuredClone(templates[0])),[]);
});
test('required missing text blocks preflight, hiding that layer makes it exportable',()=>{
 const document=createDefaultDocument();document.layers=[{...document.layers[0],source:'custom',customValue:'{lens}',textOptions:{variables:true,missing:'error'},visible:true,region:'canvas'}];
 const input={photos:[{id:'a',path:'/a.jpg',fileName:'a.jpg',width:600,height:400,metadata:{}}],documents:{a:document},activeId:'a',checkedIds:['a'],settings:{directory:'/out',format:'jpeg',quality:92,size:'original',longEdge:6000,noUpscale:true,metadata:'none',includeGps:false,range:'current',suffix:'',collision:'number',pngCompression:'standard'}};
 assert.ok(buildExportPlan(input).issues.some(issue=>issue.message.includes('lens')));document.layers[0].visible=false;assert.equal(buildExportPlan(input).issues.length,0);
});

test("fit a handwritten note by the tighter bound, respecting the minimum and explicit wrapping",()=>{
  const options={maxWidth:90,maxHeight:12,minFontSize:14};
  assert.equal(fitTextSize(60,700,200,options),36);
  assert.equal(fitTextSize(60,1800,200,options),30);
  assert.equal(fitTextSize(60,900,120,options),60);
  assert.equal(fitTextSize(60,800,1200,options),14);
  assert.equal(fitTextSize(60,100,200,{maxHeight:10}),30);
  assert.equal(fitTextSize(60,2000,220,{...options,wrap:true}),60);
  assert.equal(fitTextSize(60,100,210,{}),60);
});

test('the native character limit includes line breaks added during wrapping', async () => {
  const {fitTextBlock} = await import('../src/text-options.ts');
  const fit = text => fitTextBlock(text,{fontSize:20,textOptions:{maxWidth:75,wrap:true}},line=>line.length*12);
  assert.equal(fit('A'.repeat(1969)).overflow, false);
  const output = fit('A'.repeat(2000));
  assert.equal(output.lines.length,33);
  assert.equal(output.lines.join('\n').length,2032);
  assert.equal(output.overflow,true);
});
