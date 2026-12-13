import test from 'node:test';
import assert from 'node:assert/strict';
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
