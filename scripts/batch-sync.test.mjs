import test from 'node:test';
import assert from 'node:assert/strict';
import {synchronizeDocument,defaultBatchSyncOptions} from '../src/batch-sync.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
function fixture(){const source=createDefaultDocument();delete source.distributions;delete source.alignments;source.layers=[0,1,2].map(i=>({...source.layers[0],id:`sync-${i}`,source:'custom',name:`Caption ${i}`,customValue:`Source ${i}`,fontSize:30+i,x:.2+i*.3}));const target=structuredClone(source);target.frame.paddingX=15;target.layers.forEach((layer,i)=>{layer.customValue=`Target ${i}`;layer.fontSize=12;layer.x=.1;});return {source,target};}
const options=patch=>({...defaultBatchSyncOptions(),frame:false,regions:false,...patch});
test('default synchronization copies only frame/regions and preserves all independent captions and input documents',()=>{
 const {source,target}=fixture(),before=structuredClone({source,target}),result=synchronizeDocument(source,target,defaultBatchSyncOptions());
 assert.deepEqual(result.document.frame,source.frame);assert.deepEqual(result.document.layers,target.layers);assert.equal(result.changed,true);assert.deepEqual({source,target},before);
});
test('selected style synchronization keeps target content, IDs, grouping and untouched layers',()=>{
 const {source,target}=fixture();target.layers[0].groupId=target.layers[1].groupId='target-group';
 const result=synchronizeDocument(source,target,options({style:true,layerIds:['sync-0']}));
 assert.equal(result.document.layers[0].fontSize,30);assert.equal(result.document.layers[0].customValue,'Target 0');assert.equal(result.document.layers[0].groupId,'target-group');assert.deepEqual(result.document.layers[1],target.layers[1]);assert.ok(isValidEditorDocument(result.document));
});
test('locked targets and text/image type mismatches are skipped unless explicitly selected',()=>{
 const {source,target}=fixture();target.layers[0].locked=true;target.layers[1].source='signatureImage';
 const result=synchronizeDocument(source,target,options({style:true}));assert.equal(result.skipped,2);assert.equal(result.document.layers[0].fontSize,12);assert.equal(result.document.layers[1].fontSize,12);assert.equal(result.document.layers[2].fontSize,32);
 const unlocked=synchronizeDocument(source,target,options({style:true,includeLocked:true,layerIds:['sync-0']}));assert.equal(unlocked.document.layers[0].fontSize,30);assert.equal(unlocked.document.layers[0].locked,true);
});
test('adding a selected missing layer strips an incomplete source group and respects the layer cap',()=>{
 const {source,target}=fixture();source.layers[0].groupId=source.layers[1].groupId='source-group';target.layers=[];
 const result=synchronizeDocument(source,target,options({addMissing:true,layerIds:['sync-0']}));assert.equal(result.added,1);assert.equal(result.document.layers[0].groupId,undefined);assert.ok(isValidEditorDocument(result.document));
 target.layers=Array.from({length:100},(_,i)=>({...source.layers[2],id:`other-${i}`}));assert.equal(synchronizeDocument(source,target,options({addMissing:true})).document.layers.length,100);
});
test('partial position sync releases conflicting target rules without copying rules with unsynchronized members',()=>{
 const {source,target}=fixture();source.distributions=[{axis:'x',layerIds:source.layers.map(l=>l.id)}];target.distributions=structuredClone(source.distributions);
 const result=synchronizeDocument(source,target,options({position:true,layerIds:['sync-0','sync-1']}));assert.equal(result.document.distributions,undefined);assert.deepEqual(result.document.layers[2],target.layers[2]);
 const full=synchronizeDocument(source,target,options({position:true}));assert.deepEqual(full.document.distributions,source.distributions);
});
test('manual overrides sync explicitly, empty overrides remain empty, profile values are never copied',()=>{
 const {source,target}=fixture();source.layers[0].source=target.layers[0].source='iso';source.layers[1].source=target.layers[1].source='profileName';
 const unchanged=synchronizeDocument(source,target,options({style:true}),{iso:''},{iso:'ISO800'});assert.equal(unchanged.overrides.iso,'ISO800');
 const result=synchronizeDocument(source,target,options({overrides:true}),{iso:'',profileName:'Private'},{iso:'ISO800'});assert.equal(result.overrides.iso,'');assert.equal(result.overrides.profileName,undefined);
 const cleared=synchronizeDocument(source,target,options({overrides:true}),{}, {iso:'ISO800'});assert.equal(cleared.overrides.iso,undefined);
});
test('a no-op produces no history-worthy changes',()=>{const {source}=fixture();assert.equal(synchronizeDocument(source,source,options({style:true,position:true})).changed,false);});

test('text-only sync preserves graphics, rejects incompatible layers and avoids unnecessary copies', () => {
  const {source, target} = fixture();
  for (const [i, kind, field, value] of [
    [0, 'vectorMark', 'markOptions', {preset:'film', width:120}],
    [1, 'shape', 'shapeOptions', {kind:'line', width:120, height:6}],
    [2, 'paletteStrip', 'paletteOptions', {count:3, swatchWidth:32, swatchHeight:12, gap:5}],
  ]) {
    Object.assign(source.layers[i], {source:kind, [field]:value});
    Object.assign(target.layers[i], {source:kind, [field]:undefined});
    delete target.layers[i][field];
  }
  target.layers[0].markOptions = {preset:'aperture', width:80};
  target.layers[2].source = 'custom';
  const result = synchronizeDocument(source, target, options({content:true}));
  assert.equal(result.document, target);
  assert.equal(result.skipped, 3);
  assert.deepEqual(result.document.layers[0].markOptions, {preset:'aperture',width:80});
  const style = synchronizeDocument(source, target, options({style:true}));
  assert.deepEqual(style.document.layers[0].markOptions, {preset:'film',width:120});
  assert.equal(style.document.layers[2].source, 'custom');
  assert.equal(synchronizeDocument(source, source, defaultBatchSyncOptions()).document, source);
});

test('batch overrides cannot change a field referenced in a locked layer', () => {
  const {source, target} = fixture();
  source.layers[0].source = target.layers[0].source = 'model';
  Object.assign(target.layers[1], {locked:true, textOptions:{variables:true}, customValue:'{make|brand}'});
  const result = synchronizeDocument(source,target,options({overrides:true}),{model:'DC-S5'},{model:'old'});
  assert.equal(result.overrides.model,'old');
});

test('copy preview selects representative crops and uses the exact target overrides', async () => {
  const {planBatch} = await import('../src/batch-plan.ts');
  const {source, target} = fixture();
  source.layers[0].source = target.layers[0].source = 'iso';
  const photos = ['a','b','c','d'].map(id=>({id, fileName:id, width:600, height:400, metadata:id==='d'?{}:{iso:'100'}}));
  photos[2].crop = {x:0,y:0,width:1,height:1,rotation:90};
  const batch = {photos, documents:{a:source,b:target,c:target,d:target}, templates:{}};
  const plan = planBatch(batch,{kind:'custom',source:photos[0],document:source,options:defaultBatchSyncOptions()});
  assert.equal(plan.changes.length,3);
  assert.equal(plan.attention,1);
  assert.equal(plan.samples.length,3);
  assert.ok(plan.samples.some(item=>item.photo.id==='c'));
  assert.ok(plan.samples.some(item=>item.photo.id==='d'));
  const filled = planBatch(batch,{kind:'custom',source:{...photos[0],overrides:{iso:'800'}},document:source,options:options({overrides:true})});
  assert.equal(filled.attention,0);
  assert.equal(filled.changes[3].photo.overrides.iso,'800');
  assert.equal(photos[3].overrides,undefined);
});

test('text fitting and variable behavior belong to separate sync choices', () => {
  const {source,target} = fixture();
  source.layers[0].textOptions = {variables:true,missing:'hide',maxWidth:65,maxHeight:12,wrap:true};
  target.layers[0].textOptions = {maxWidth:22,missing:'fallback',fallback:'Author'};
  const synced = patch => synchronizeDocument(source,target,options(patch)).document.layers[0];
  assert.deepEqual(synced({content:true}).textOptions,{variables:true,missing:'hide',maxWidth:22});
  assert.deepEqual(synced({style:true}).textOptions,{maxWidth:65,maxHeight:12,wrap:true,missing:'fallback',fallback:'Author'});
});

test('reapplying a matching template does not record automatic layout changes', async () => {
  const {planBatch} = await import('../src/batch-plan.ts');
  const {source} = fixture();
  const template = {id:'current',layouts:{landscape:source}};
  const photo = {id:'a',width:600,height:400,metadata:{}};
  const measured = structuredClone(source);
  measured.layers[1].x += .05;
  const targets = {photos:[photo],templates:{a:'current'},documents:{a:measured},rawDocuments:{a:structuredClone(source)}};
  assert.equal(planBatch(targets,{kind:'template',template}).changes.length,0);
  targets.rawDocuments.a.layers[0].color = '#9534AF';
  assert.equal(planBatch(targets,{kind:'template',template}).changes.length,1);
});

test('manual value sync follows shared smart text fields, brand dependencies and locked groups', async () => {
  const {builtInTemplates, resolveLayerText} = await import('../src/editor-model.ts');
  const source = builtInTemplates().find(t => t.id === 'curated-lab-shot-on').layouts.landscape;
  const target = structuredClone(source);
  const from = {camera:'Panasonic DC-S5',make:'Panasonic',model:'DC-S5',iso:'ISO800',profileName:'Private'};
  const to = {camera:'Camera',make:'Old',model:'Old',iso:'ISO200',lens:'Old lens'};
  const sync = patch => synchronizeDocument(source, target, options({overrides:true,layerIds:['brand','model'],...patch}),from,to);
  const result = sync({});
  assert.deepEqual(result.overrides, {...to, camera:from.camera, make:from.make, model:from.model});
  assert.equal(resolveLayerText(target.layers[0], {metadata:{},overrides:result.overrides}), 'LUMIX');
  assert.equal(resolveLayerText(target.layers[1], {metadata:{},overrides:result.overrides}), 'Shot on LUMIX DC-S5');
  target.layers[1].customValue = '{lens}';
  assert.equal(sync({}).overrides.camera, 'Camera');
  target.layers[1].customValue = '{model}';
  target.layers[1].locked = true;
  assert.equal(sync({}).overrides.model,'Old');
  assert.equal(sync({includeLocked:true}).overrides.model,'DC-S5');
  delete from.make;
  assert.equal(sync({}).overrides.make,undefined);
});

test('copying smart parameters ignores escaped tokens, private fields and unrelated overrides', () => {
  const {source,target} = fixture();
  for (const doc of [source,target]) Object.assign(doc.layers[0], {
    customValue: '{{iso}} {profileName} [[{exif:PhotographicSensitivity}]]', textOptions: {variables:true},
  });
  const result = synchronizeDocument(source,target,options({overrides:true,layerIds:['sync-0']}),
    {iso:'ISO400',profileName:'Private','exif:PhotographicSensitivity':'200'},{iso:'ISO100'});
  assert.deepEqual(result.overrides,{iso:'ISO100','exif:PhotographicSensitivity':'200'});
});

test('batching on photos with different EXIF widths ignores pure automatic reflow, even after reopen', async () => {
  const {planBatch} = await import('../src/batch-plan.ts');
  const {builtInTemplates} = await import('../src/editor-model.ts');
  const {resolveDocumentLayout} = await import('../src/document-layout.ts');
  const resolve = (doc,photo) => resolveDocumentLayout(doc,photo,(l,text)=>({width:text.length*l.fontSize*.7,height:l.fontSize}));
  const template = builtInTemplates().find(t=>t.id==='curated-minimal-classic-bar');
  const a = {id:'a',width:600,height:400,metadata:{camera:'A',lens:'L',iso:'ISO100',aperture:'f/2.8',focalLength:'24mm',shutter:'1/400s'}};
  const b = {...a,id:'b',metadata:{...a.metadata,iso:'ISO12800'}};
  const source = resolve(template.layouts.landscape,a);
  const current = resolve(template.layouts.landscape,b);
  const targets = {photos:[b],templates:{b:template.id},documents:{b:current},rawDocuments:{b:structuredClone(current)},resolve};
  assert.notDeepEqual(source,current);
  for (const operation of [
    {kind:'template',template},
    {kind:'canvas',templateId:template.id,document:source},
    {kind:'custom',source:a,document:source,options:options({position:true})},
  ]) assert.equal(planBatch(targets,operation).changes.length,0,operation.kind);
  source.layers[0].color='#55AA22';
  assert.equal(planBatch(targets,{kind:'canvas',templateId:template.id,document:source}).changes.length,1);
});

test('syncing missing EXIF restores automatic separators and respects a manually hidden one', async () => {
  const {planBatch} = await import('../src/batch-plan.ts');
  const {builtInTemplates} = await import('../src/editor-model.ts');
  const {resolveDocumentLayout} = await import('../src/document-layout.ts');
  const resolve = (doc,photo) => resolveDocumentLayout(doc,photo,(l,text)=>({width:text.length*l.fontSize*.7,height:l.fontSize}));
  const doc = builtInTemplates().find(t=>t.id==='curated-minimal-classic-bar').layouts.landscape;
  doc.layers.find(l=>l.id==='sep-2').visible=false;
  const original = {id:'b',width:600,height:400,metadata:{}};
  const source = {...original,id:'a',overrides:{iso:'100',aperture:'2.8',shutter:'1/30s',focalLength:'55mm'}};
  const current = resolve(doc,original);
  const targets = {photos:[original],templates:{},documents:{b:current},rawDocuments:{b:doc},resolve};
  const plan = planBatch(targets,{kind:'custom',source,document:doc,options:options({overrides:true})});
  const [item] = plan.changes;
  const visible = d=>d.layers.filter(l=>l.id.startsWith('sep-') && l.visible).map(l=>l.id);
  assert.deepEqual(visible(current),[]);
  assert.deepEqual(visible(resolve(item.document, item.photo)),['sep-1','sep-3']);
  assert.deepEqual(visible(doc),['sep-1','sep-3']);
});

test("large plans yield, abort without committing, and match every synchronous decision", async () => {
  const { planBatch, planBatchAsync } = await import("../src/batch-plan.ts");
  const {source, target} = fixture();
  const photos = Array.from({length: 300}, (_, i) => ({
    id: String(i), width: i % 2 ? 400 : 600, height: 500, metadata: {}, overrides: {iso: String(i)},
  }));
  const documents = Object.fromEntries(photos.map((p, i) => {
    const doc = structuredClone(target);
    doc.layers[0].locked = i % 2 === 0;
    return [p.id, doc];
  }));
  const targets = {photos, documents, templates: {}};
  const operation = {kind: "custom", source: photos[0], document: source, options: options({position:true, style:true})};
  const original = structuredClone(targets);
  const controller = new AbortController();
  let firstSlice = 0;
  const stopped = planBatchAsync(targets, operation, {
    signal: controller.signal,
    onProgress: done => { firstSlice ||= done; controller.abort(); },
  });
  assert.equal(await stopped, undefined);
  assert.ok(firstSlice > 0 && firstSlice < photos.length);
  assert.deepEqual(targets, original);
  let yielded = false;
  setTimeout(() => { yielded = true; }, 0);
  let sample;
  const all = await planBatchAsync(targets, operation, {
    signal: new AbortController().signal,
    onProgress(done, samples) {
      if (done < photos.length && !sample) sample = samples?.[0];
    },
  });
  assert.ok(yielded, "a user event must be able to interrupt a large trial");
  assert.ok(sample, "the first trial slice should already have an actual sample");
  assert.equal(sample, all.changes.find(item => item.photo === sample.photo));
  assert.deepEqual(all, planBatch(targets, operation));
  assert.equal(all.skipped, 150);
  assert.deepEqual(targets, original);
});

test("batch projections share only equivalent geometry, evaluated values, authored styles and font revisions", async () => {
  const { createLayoutCache } = await import("../src/layout-cache.ts");
  const { resolveDocumentLayout } = await import("../src/document-layout.ts");
  const { builtInTemplates } = await import("../src/editor-model.ts");
  const doc = builtInTemplates().find(t => t.id === "curated-minimal-classic-bar").layouts.landscape;
  const a = {id:"a",width:600,height:400,metadata:{iso:"ISO100",aperture:"f/1.8",focalLength:"28mm",shutter:"1/100s"}};
  let calls = 0, revision = 0;
  const resolve = (d,p) => resolveDocumentLayout(d,p,(l,text) => ({width:text.length*(.6+revision)*l.fontSize,height:l.fontSize}));
  const cache = createLayoutCache((d,p) => {calls++;return resolve(d,p);}, () => revision);
  for (let i=0; i<100; i++) {
    const photo = {...a,id:String(i),fileName:i+".jpg"};
    const input = structuredClone(doc);
    assert.deepEqual(cache.project(input,photo),resolve(input,photo));
    assert.deepEqual(cache.prepare(input,photo).document,resolve(input,photo));
  }
  assert.equal(calls,1,"equivalent photographs should share a measurement");
  for(const photo of [
    {...a,overrides:{iso:"ISO12800"}}, {...a,metadata:{}},
    {...a,crop:{x:0,y:0,width:.4,height:1}}, {...a,width:12,height:8},
  ]) assert.deepEqual(cache.project(doc,photo),resolve(doc,photo));
  assert.equal(calls,5);
  const mutable = structuredClone(doc);
  cache.project(mutable,a);
  mutable.layers[0].fontSize++;
  assert.deepEqual(cache.project(mutable,a),resolve(mutable,a));
  assert.equal(calls,6,"temporary geometry can be edited in place between probes");
  cache.prepare(doc,a);
  revision++;
  assert.deepEqual(cache.prepare(doc,a).document,resolve(doc,a));
  assert.equal(calls,7,"loaded font metrics must invalidate both caches");
});

test("frozen document reuse is local to a size and does not conceal field or template edits", async () => {
  const { memoizeLayout } = await import("../src/layout-cache.ts");
  const { resolveLayerText } = await import("../src/editor-model.ts");
  const {source:doc} = fixture();
  Object.assign(doc.layers[0], {source:"custom",customValue:"{iso} {fileName}",textOptions:{variables:true}});
  const a = {id:"one", width:1200,height:800,metadata:{iso:"ISO400"},fileName:"one.jpg"};
  let calls = 0;
  const scope = width => memoizeLayout((d,p) => {
    calls++;
    return {...d, title:resolveLayerText(d.layers[0],p), width};
  }, () => 1);
  const small = scope(480), large = scope(3840);
  assert.equal(small(doc,a).width,480);
  assert.equal(small(structuredClone(doc),{...a}).title,"ISO400 one.jpg");
  assert.equal(large(doc,a).width,3840);
  assert.equal(small(doc,{...a,fileName:"two.jpg"}).title,"ISO400 two.jpg");
  assert.equal(small(doc,{...a,overrides:{iso:"ISO6400"}}).title,"ISO6400 one.jpg");
  assert.equal(calls,4);
  for (let i = 0; i < 150; i++) small(doc,{...a,fileName:String(i)});
  small(doc,a);
  assert.equal(calls,155,"the oldest calculated document must age out");
});

test("reviewed override projections survive profile wrapping, apply, undo and redo beyond the recent cache", async()=>{
  const {createLayoutCache}=await import("../src/layout-cache.ts");
  const {source:doc}=fixture();
  doc.layers[0].source="iso";
  doc.distributions=[{axis:"x",layerIds:doc.layers.map(l=>l.id)}];
  const photos=Array.from({length:300},(_,i)=>({id:String(i),width:400,height:300,metadata:{iso:String(i)}}));
  let calls=0;
  const cache=createLayoutCache((d,p)=>{calls++;return {...d,checked:p.overrides?.iso??p.metadata.iso};},()=>0);
  const pending=photos.map((photo,i)=>({...photo,overrides:{iso:"new"+i}}));
  photos.forEach(p=>cache.prepare(doc,p));
  pending.forEach(p=>cache.prepare(doc,p));
  const prepared=calls;
  for(const batch of [pending,photos,pending]){
    batch.forEach(p=>assert.equal(cache.prepare(doc,{...p}).document.checked,p.overrides?.iso??p.metadata.iso));
  }
  assert.equal(calls,prepared,"committing the same override snapshot reshaped the entire selection");
  const previous=pending[1];
  for (const patch of [{fileName:"new"}, {metadata:{iso:"different"}},{crop:{x:0,y:0,width:.5,height:1}},
    {profile:{name:"New"}},{sourceRevision:"new",width:1000}]) {
    const other={...previous,...patch};
    const input=cache.prepare(doc,other);
    assert.equal(input.document.checked,previous.overrides.iso);
  }
});
