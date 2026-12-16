import test from 'node:test';
import assert from 'node:assert/strict';
import {missingMetadata, worksWithoutExif} from '../src/workspace/missing-metadata.ts';
import {photoContentIssues} from '../src/photo-issues.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
import {buildExportPlan} from '../src/export-workflow.ts';
const photo={id:'a',path:'/a.jpg',fileName:'a.jpg',width:600,height:400,metadata:{},overrides:{}};
test('missing optional parameters are warnings, required values and unset signatures block both checks and export',()=>{
 const document=createDefaultDocument();document.layers=[{...document.layers[0],source:'lens',region:'canvas',visible:true}];
 const input={photos:[photo],documents:{a:document},activeId:'a',checkedIds:['a'],settings:{directory:'/out',format:'jpeg',quality:92,size:'original',range:'all',suffix:''}};
 assert.equal(photoContentIssues(photo,document)[0].blocking,false);assert.equal(buildExportPlan(input).issues.length,0);
 document.layers[0].textOptions={missing:'error'};assert.equal(photoContentIssues(photo,document)[0].blocking,true);assert.ok(buildExportPlan(input).issues.some(issue=>issue.field==='preflight'));
 document.layers[0].visible=false;assert.deepEqual(photoContentIssues(photo,document),[]);
 document.layers[0]={...document.layers[0],visible:true,source:'profileCopyright',textOptions:undefined};assert.equal(photoContentIssues(photo,document)[0].blocking,true);
});
test('checks share variable resolution, honour overrides and leave documents untouched',()=>{
 const document=createDefaultDocument();document.layers=[{...document.layers[0],region:'canvas',source:'custom',customValue:'{camera}[[ · {lens}]]',visible:true,textOptions:{variables:true,missing:'error'}}];
 const filled={...photo,overrides:{camera:'My Camera'}},before=structuredClone(document);
 assert.deepEqual(photoContentIssues(filled,document),[]);assert.deepEqual(document,before);
 assert.ok(photoContentIssues(photo,document).some(issue=>issue.message.includes('camera')&&issue.blocking));
});

test("inspection distinguishes omitted fields from substitutions and export blockers", () => {
  const document = createDefaultDocument();
  document.layers = ["hide", "fallback", "error"].map((missing) => ({
    ...document.layers[0],
    id: missing,
    region: "canvas",
    source: "lens",
    visible: true,
    textOptions: { missing, fallback: "Manual lens" },
  }));
  const [absent, substitute, required] = photoContentIssues(photo, document);
  assert.deepEqual(absent.missing, { fields: "镜头型号", fallback: false });
  assert.deepEqual(substitute.missing, { fields: "镜头型号", fallback: true });
  assert.ok(required.blocking);
  assert.equal(required.missing, undefined);
});

test("bulk fill respects shared, locked and grouped variables while visibility remains editable", () => {
  const design = createDefaultDocument();
  const base = { ...design.layers[0], region: "canvas", visible: true };
  design.layers = [
    { ...base, id: "iso", source: "iso", locked: true },
    { ...base, id: "lens", source: "lens" },
    { ...base, id: "brand", source: "custom", customValue: "[[{lens}]]", textOptions: {variables: true}, locked: true },
    { ...base, id: "model", source: "model", groupId: "group" },
    { ...base, id: "shape", source: "shape", groupId: "group", locked: true },
    { ...base, id: "focal", source: "focalLength" },
    { ...base, id: "fallback", source: "camera", textOptions: {missing: "fallback", fallback: "Camera"} },
    { ...base, id: "hidden", source: "shutter", visible: false },
  ];
  const missing = missingMetadata(design, photo);
  assert.deepEqual(missing.fields, ["iso", "lens", "model", "focalLength"]);
  assert.deepEqual(missing.editable, ["focalLength"]);
  assert.deepEqual([...missing.layerIds], ["iso", "lens", "model", "focal"]);
  assert.equal(worksWithoutExif({layouts:{portrait: design}}, photo), false);
  for (const layer of design.layers) if (missing.layerIds.has(layer.id)) layer.visible = false;
  assert.equal(worksWithoutExif({layouts:{portrait: design}}, photo), true);
});

test('a locked manufacturer brand also protects the camera model that controls its display', () => {
  const design = createDefaultDocument();
  const layer = {...design.layers[0], region: 'canvas', visible: true};
  design.layers = [
    {...layer, id:'brand', source:'custom', customValue:'{make|brand}', textOptions:{variables:true}, locked:true},
    {...layer, id:'model', source:'model'},
  ];
  const panasonic = {...photo,metadata:{make:'Panasonic'}};
  assert.deepEqual(missingMetadata(design, panasonic).editable, []);
  design.layers[0].customValue = '{make|upper}';
  assert.deepEqual(missingMetadata(design, panasonic).editable, ['model']);
});

test('suggestions follow the cropped frame, actual fallback text, manual values and profile', async () => {
  const {suggestedTemplates,tryoutNotice} = await import('../src/workspace/template-suggestions.ts');
  const doc = createDefaultDocument();
  const template = (id, source, ratio = 1.5, textOptions) => {
    const layout = {...doc,frame:{...doc.frame,canvasRatio:ratio},
      layers:source ? [{...doc.layers[0],source,region:'canvas',visible:true,textOptions}] : []};
    return {id,layouts:{portrait:layout,landscape:layout}};
  };
  const templates = [template('name','profileName'),template('blank'),template('iso','iso'),
    template('portrait',null,2/3),template('alt','lens',1.5,{missing:'fallback',fallback:'Studio'})];
  const ids = p => suggestedTemplates(templates,p).map(t=>t.id);
  assert.deepEqual(ids(photo),['blank','portrait','alt']);
  assert.equal(ids({...photo,crop:{x:0,y:0,width:1,height:1,rotation:90}})[0],'portrait');
  assert.deepEqual(ids({...photo,profile:{name:'A'},overrides:{iso:'ISO50'}}),['name','blank','iso','portrait','alt']);
  assert.match(tryoutNotice(templates[2],photo), /缺少/);
  assert.match(tryoutNotice(templates[4],photo), /替代/);
});

test('an empty parameter fallback cannot turn a label into a recommended template', async () => {
  const {suggestedTemplates,tryoutNotice} = await import('../src/workspace/template-suggestions.ts');
  const doc = createDefaultDocument();
  const layer = {...doc.layers[0],source:'custom',region:'canvas',visible:true,customValue:'ISO {iso}',
    textOptions:{variables:true,missing:'fallback',fallback:'  '}};
  doc.layers = [layer];
  const template = {layouts:{landscape:doc}};
  assert.deepEqual(suggestedTemplates([template],photo),[]);
  assert.equal(worksWithoutExif(template,photo),false);
  assert.deepEqual(missingMetadata(doc,photo).editable,['iso']);
  assert.match(tryoutNotice(template,photo),/缺少.*ISO/);
  layer.textOptions.fallback = '未知';
  assert.equal(suggestedTemplates([template],photo).length,1);
  assert.match(tryoutNotice(template,photo),/ISO.*替代/);
});
