import test from 'node:test';
import assert from 'node:assert/strict';
import {builtInTemplates,calculateGeometry,layerPosition} from '../src/editor-model.ts';
import {editableLayout,resolveDocumentLayout,releaseLayoutRules,setDistributionRange} from '../src/document-layout.ts';
import {applyTemplateMode,reorientTemplateDocument} from '../src/template-layout.ts';
import {marginTextIssues} from '../src/margin-text.ts';
import {fitTextBlock} from '../src/text-options.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
import {ungroupLayers} from '../src/layer-groups.ts';

const template=structuredClone(builtInTemplates().find(t=>t.id==='wide-float'));
const before={id:'a',width:600,height:400,metadata:{},fileName:'a.jpg'};
const after={...before,crop:{x:0,y:0,width:1,height:1,rotation:90}};
const measure=(layer,text)=>({width:text.length*layer.fontSize*.7,height:layer.fontSize});

test('watermark-only application scales the caption and date without persisting the result', () => {
  const templates = builtInTemplates();
  const frame = templates.find(t => t.id === 'solid-white').layouts.landscape;
  const note = templates.find(t => t.id === 'curated-film-polaroid');
  const photo = { ...before, metadata: { capturedAt: '2026:12:17 16:38:52' } };
  const doc = applyTemplateMode(frame, note, photo, 'layers');
  const original = structuredClone(doc);
  const size = (layer, text) => fitTextBlock(text, layer, line => line.length * layer.fontSize * .55);
  const resolve = input => resolveDocumentLayout(input, photo, size);
  const fitted = resolve(doc);
  assert.deepEqual(doc, original);
  assert.deepEqual(editableLayout(doc, fitted), original);
  assert.deepEqual(resolve(fitted), fitted);
  assert.deepEqual(marginTextIssues(fitted, photo, size), []);
  for (const layer of fitted.layers) {
    assert.ok(layer.fontSize < doc.layers.find(l => l.id === layer.id).fontSize);
    assert.ok(layer.fontSize >= layer.textOptions.minFontSize);
  }
  doc.layers[0].customValue = '沿海公路\nAfter sunset';
  assert.ok(marginTextIssues(resolve(doc), photo, size).some(issue => issue.layerId === 'title'));
  const undated = { ...photo, metadata: {} };
  const noDate = resolveDocumentLayout(doc, undated, size);
  assert.deepEqual(marginTextIssues(noDate, undated, size), []);
  doc.regions.bottom.enabled = false;
  assert.deepEqual(marginTextIssues(resolve(doc), photo, size), []);
});

test('margin fitting preserves explicit wrapping, side-by-side captions and unconstrained layers', () => {
  const photo = { ...before, metadata: { capturedAt: '2026:12:17 16:38:52' } };
  const doc = structuredClone(builtInTemplates().find(t => t.id === 'curated-dark-matte-signature').layouts.landscape);
  const resolve = () => resolveDocumentLayout(doc, photo, measure);
  const original = doc.layers.map(layer => layer.fontSize);
  assert.deepEqual(resolve().layers.map(layer => layer.fontSize), original);
  doc.frame.paddingY = 1;
  doc.regions.bottom.extra = 1;
  doc.layers[0].textOptions.wrap = true;
  delete doc.layers[1].textOptions.maxHeight;
  const fitted = resolve();
  assert.deepEqual(fitted.layers.map(layer => layer.fontSize), original);
  assert.deepEqual(marginTextIssues(fitted, photo, measure).map(i => i.layerId), ['sig']);
});
for(const from of ['landscape','portrait']) test(`ungrouping survives ${from} orientation changes without altering template geometry`,()=>{
  const record=structuredClone(template);
  const ids=record.layouts.landscape.layers.slice(0,2).map(layer=>layer.id);
  for(const layout of Object.values(record.layouts))for(const layer of layout.layers)if(ids.includes(layer.id))layer.groupId='saved-group';
  const oldPhoto=from==='landscape'?before:after,newPhoto=from==='landscape'?after:before;
  const current=resolveDocumentLayout(record.layouts[from],oldPhoto,measure);
  assert.equal(ungroupLayers(current,ids),true);
  const untouched=structuredClone({record,current});
  const result=reorientTemplateDocument(record,oldPhoto,newPhoto,current,measure);
  assert.ok(result.layers.filter(layer=>ids.includes(layer.id)).every(layer=>!Object.hasOwn(layer,'groupId')));
  const target=structuredClone(record.layouts[from==='landscape'?'portrait':'landscape']);
  for(const layer of target.layers)delete layer.groupId;
  assert.deepEqual(resolveDocumentLayout(result,newPhoto,measure),resolveDocumentLayout(target,newPhoto,measure));
  const back=reorientTemplateDocument(record,newPhoto,oldPhoto,result,measure);
  assert.ok(back.layers.filter(layer=>ids.includes(layer.id)).every(layer=>!Object.hasOwn(layer,'groupId')));
  assert.deepEqual({record,current},untouched);
});
test('a move on one axis preserves the other axis rule; zero-delta coordinate patches preserve both',()=>{
  const doc=structuredClone(template.layouts.landscape);
  const ids=doc.layers.slice(0,3).map(layer=>layer.id);
  doc.distributions=[{axis:'x',layerIds:ids},{axis:'y',layerIds:ids}];
  const layer=doc.layers[0];
  releaseLayoutRules(doc,[{id:layer.id,patch:{x:layer.x,y:layer.y}}]);
  assert.equal(doc.distributions.length,2);
  releaseLayoutRules(doc,[{id:layer.id,patch:{x:layer.x+.1,y:layer.y}}]);
  assert.deepEqual(doc.distributions.map(rule=>rule.axis),['y']);
});
test('orientation switches template layout, retaining local styles, added/deleted layers and undo input',()=>{
  template.layouts.portrait.frame.color='#123456';
  const current=structuredClone(template.layouts.landscape);
  current.layers[0].fontSize+=3;
  const deleted=current.layers.splice(1,1)[0].id;
  current.layers.push({...current.layers[0],id:'added'});
  const untouched=structuredClone(current);
  const result=reorientTemplateDocument(template,before,after,current,measure);
  assert.equal(result.frame.color,'#123456');
  assert.equal(result.layers.find(layer=>layer.id===current.layers[0].id).fontSize,current.layers[0].fontSize);
  assert.ok(!result.layers.some(l=>l.id===deleted));
  assert.ok(result.layers.some(l=>l.id==='added'));
  assert.deepEqual(current,untouched);
  assert.equal(reorientTemplateDocument(template,before,before,current,measure),current);
});
test('automatically resolved positions and range anchors do not override the other orientation',()=>{
  const record=structuredClone(builtInTemplates()[0]);
  const photo={...before,width:640,height:480,metadata:{iso:'ISO12800',focalLength:'50mm',aperture:'f/2.8',shutter:'1/200s',camera:'Panasonic LUMIX'}};
  const rotated={...photo,crop:after.crop};
  const current=resolveDocumentLayout(record.layouts.landscape,photo,measure);
  const untouched=structuredClone({record,current});
  const result=resolveDocumentLayout(reorientTemplateDocument(record,photo,rotated,current,measure),rotated,measure);
  const expected=resolveDocumentLayout(record.layouts.portrait,rotated,measure);
  assert.deepEqual(result,expected);
  assert.deepEqual({record,current},untouched);
});
test('tiny serialization differences are not treated as local position or rule edits',()=>{
  const record=structuredClone(builtInTemplates()[0]);
  const current=resolveDocumentLayout(record.layouts.landscape,before,measure);
  current.distributions[0].range.anchor+=Number.EPSILON;
  current.layers[0].x+=Number.EPSILON;
  const result=resolveDocumentLayout(reorientTemplateDocument(record,before,after,current,measure),after,measure);
  assert.deepEqual(result,resolveDocumentLayout(record.layouts.portrait,after,measure));
});
test('genuine local range, text and appearance edits survive orientation changes',()=>{
  const record=structuredClone(builtInTemplates()[0]);
  const current=resolveDocumentLayout(record.layouts.landscape,before,measure);
  current.distributions[0].range.ratio=.61;
  current.distributions[0].range.anchor=.57;
  current.alignments=current.alignments.filter(rule=>!rule.layerIds.includes(current.distributions[0].layerIds[0]));
  current.layers[0].color='#123456';current.layers[0].fontSize+=3;
  current.layers[0].source='custom';current.layers[0].customValue='我的签名 abc 123';
  const result=reorientTemplateDocument(record,before,after,current,measure);
  assert.equal(result.distributions[0].range.ratio,.61);
  assert.ok(Math.abs(result.distributions[0].range.anchor-.57)<1e-9);
  const layer=result.layers.find(layer=>layer.id===current.layers[0].id);
  for(const key of ['color','fontSize','source','customValue'])assert.equal(layer[key],current.layers[0][key]);
});
test('manual positions and intentionally released layout rules survive orientation changes',()=>{
  const record=structuredClone(builtInTemplates()[0]);
  const current=resolveDocumentLayout(record.layouts.landscape,before,measure);
  const id=current.distributions[0].layerIds[0],patch={x:.73};
  releaseLayoutRules(current,[{id,patch}],calculateGeometry(before,current));
  Object.assign(current.layers.find(layer=>layer.id===id),patch);
  const result=reorientTemplateDocument(record,before,after,current,measure);
  assert.equal(result.layers.find(layer=>layer.id===id).x,.73);
  assert.ok(!result.distributions?.some(rule=>rule.layerIds.includes(id)));
});
for(const axis of ['x','y']) test(`saved ${axis} distribution recomputes actual edge gaps and is idempotent on other photos`,()=>{
  const doc=structuredClone(template.layouts.landscape);
  doc.layers=doc.layers.slice(0,3).map((l,i)=>({...l,id:String(i),visible:true,region:'canvas',source:'custom',customValue:'x'.repeat(i+1),x:.2+i*.3,y:.2+i*.3}));
  delete doc.alignments;
  doc.distributions=[{axis,layerIds:['0','1','2']}];
  const measure=(l,text)=>({width:text.length*20,height:l.fontSize});
  const resolved=resolveDocumentLayout(doc,{...before,width:1600,height:900},measure);
  const again=resolveDocumentLayout(resolved,{...before,width:1600,height:900},measure);
  resolved.layers.forEach((l,i)=>assert.ok(Math.abs(l[axis]-again.layers[i][axis])<1e-10));
  assert.equal(isValidEditorDocument(resolved),true);
  const geometry=calculateGeometry({...before,width:1600,height:900},resolved);
  const positions=resolved.layers.map(l=>layerPosition(l,geometry)[axis]);
  const sizes=resolved.layers.map(l=>axis==='x'?measure(l,l.customValue).width:measure(l,l.customValue).height);
  const gaps=[positions[1]-positions[0]-(sizes[0]+sizes[1])/2,positions[2]-positions[1]-(sizes[1]+sizes[2])/2];
  assert.ok(Math.abs(gaps[0]-gaps[1])<1e-8);
  releaseLayoutRules(resolved,[{id:'1',patch:{[axis]:.4}}]);
  assert.equal(resolved.distributions,undefined);
  const invalid=structuredClone(doc);invalid.distributions[0].layerIds[2]='missing';
  assert.equal(isValidEditorDocument(invalid),false);
});

 test('template edit comparison tolerates layout noise but detects authored changes', async () => {
  const {sameLayoutValue}=await import('../src/template-layout.ts');
  assert.equal(sameLayoutValue({x:.3},{x:.3+1e-12}),true);
  assert.equal(sameLayoutValue({x:.3},{x:.31}),false);
  assert.equal(sameLayoutValue({locked:true},{}),false);
 });

const polaroid = builtInTemplates().find(t => t.id === 'curated-film-polaroid');
const datedPhoto = { ...before, metadata: { capturedAt: '2026:12:17 16:38:52' } };
const captionSize = (layer, text) => fitTextBlock(text, layer, line => line.length * layer.fontSize * .55);
const sizes = doc => doc.layers.map(layer => layer.fontSize);

test('a round trip through portrait preserves authored sizes even after automatic margin fitting', () => {
  const rotated = { ...after, metadata: datedPhoto.metadata };
  for (const size of [60, 47]) {
    const doc = structuredClone(polaroid.layouts.landscape);
    doc.layers[0].fontSize = size;
    doc.regions.bottom.extra = 3;
    const portrait = reorientTemplateDocument(polaroid, datedPhoto, rotated, doc, captionSize);
    assert.deepEqual(sizes(portrait), [size === 60 ? 56 : size, 19]);
    const back = reorientTemplateDocument(polaroid, rotated, datedPhoto, portrait, captionSize);
    back.regions.bottom.extra = 19;
    assert.deepEqual(sizes(resolveDocumentLayout(back, datedPhoto, captionSize)), [size, 20]);
  }
});

test('changing the distribution range never stores the fitted font sizes', () => {
  const doc = structuredClone(polaroid.layouts.landscape);
  for (const ratio of [.07, .12]) {
    assert.ok(setDistributionRange(doc, datedPhoto, ['title', 'date'], 'y', { reference: 'canvas', ratio }, captionSize));
    assert.deepEqual(sizes(doc), [60, 20]);
  }
});

test('safe-edge alignment is stable in a thin footer and does not block export', () => {
  const frame = builtInTemplates().find(t => t.id === 'solid-white').layouts.landscape;
  const doc = applyTemplateMode(frame, polaroid, datedPhoto, 'layers');
  doc.alignments = [{ action: 'bottom', reference: 'bottom', layerIds: ['date'] }];
  for (const visible of [false,true]) {
    doc.layers[0].visible = visible;
    const first = resolveDocumentLayout(doc, datedPhoto, captionSize);
    assert.deepEqual(marginTextIssues(first, datedPhoto, captionSize), []);
    assert.deepEqual(resolveDocumentLayout(first, datedPhoto, captionSize), first);
    if (!visible) assert.equal(first.layers[1].fontSize, 20);
  }
});

test('constrained palette and rule keep the same width without changing the authored dimensions', async () => {
  const { graphicLayerDimensions, isGraphicSource } = await import('../src/layer-graphics.ts');
  const size = (layer, text) => isGraphicSource(layer.source) ? graphicLayerDimensions(layer) : measure(layer, text);
  const doc = builtInTemplates().find(t=>t.id==='curated-editorial-pantone-card').layouts.landscape;
  const square = {...datedPhoto, width:1000, height:1000};
  const fitted = resolveDocumentLayout(doc,square,size);
  for (const id of ['swatches','rule']) {
    const getWidth = input => graphicLayerDimensions(input.layers.find(l=>l.id===id)).width;
    assert.equal(getWidth(fitted), 1000);
    assert.equal(getWidth(editableLayout(doc,fitted)), 1236);
  }
});
