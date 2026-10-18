import test from 'node:test';
import assert from 'node:assert/strict';
import {builtInTemplates,cloneDocument} from '../src/editor-model.ts';
import {createPhotoProject,parsePhotoProject,projectDigest,projectFilePath} from '../src/project-files.ts';
import {parseSession,relocateSessionPath} from '../src/session-storage.ts';
import {buildExportPlan} from '../src/export-workflow.ts';
import {reorientTemplateDocument} from '../src/template-layout.ts';

function fixture() {
  const templates=builtInTemplates(),template=templates[0],path='/photos/a.jpg';
  template.name='Saved template';template.cover='data:image/png;base64,AAAA';
  template.layouts.landscape.frame.paddingX=5;template.layouts.portrait.frame.paddingX=20;
  return {templates,session:{paths:[path],activePath:path,checkedPaths:[path],documentsByPath:{[path]:cloneDocument(template.layouts.landscape)},templateIdsByPath:{[path]:template.id},overridesByPath:{[path]:{iso:'ISO200'}},cropsByPath:{[path]:{x:.1,y:.1,width:.8,height:.8,rotation:90}},dimensionsByPath:{[path]:{width:6000,height:4000}},exportSettings:{directory:'/output',range:'current'},projectInfo:{id:'old',name:'Old',path:'/private/old.yingkuang.json'},unknownPrivate:'do-not-copy'}};
}

test('project files freeze layout, crop, overrides and template baselines without local libraries or photo covers',()=>{
  const {templates,session}=fixture(),before=structuredClone(session);
  const project=createPhotoProject(session,templates,'Trip A','trip-a'),refs=project.session.templateSnapshotByPath;
  assert.equal(project.name,'Trip A');assert.deepEqual(project.session.documentsByPath,session.documentsByPath);assert.deepEqual(project.session.cropsByPath,session.cropsByPath);
  assert.equal(project.session.templateSnapshots[refs[session.paths[0]]].cover,'/demo.jpg');
  assert.equal(project.session.projectInfo,undefined);assert.equal(project.session.unknownPrivate,undefined);
  assert.ok(!JSON.stringify(project).includes('data:image/'));assert.ok(!JSON.stringify(project).includes('/private/old'));
  assert.deepEqual(session,before);
  const frozen=structuredClone(project);templates[0].layouts.landscape.frame.paddingX=80;
  assert.deepEqual(parsePhotoProject(JSON.stringify(project)),frozen);
  assert.equal(projectFilePath('/trip.yingkuang.json'),'/trip.yingkuang.json');assert.equal(projectFilePath('/trip.json'),'/trip.json.yingkuang.json');
});

test('project template snapshots preserve orientation and export names independently of the current template library',()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,templates,'Trip A','trip-a');
  const snapshot=Object.values(project.session.templateSnapshots)[0];templates[0].name='Changed global';templates[0].layouts.portrait.frame.paddingX=80;
  const before={width:6000,height:4000,metadata:{}},after={width:4000,height:6000,metadata:{}};
  const result=reorientTemplateDocument(snapshot,before,after,cloneDocument(snapshot.layouts.landscape),(layer,text)=>({width:text.length*layer.fontSize*.6,height:layer.fontSize}));
  assert.equal(result.frame.paddingX,20);
  const photo={...before,id:'a',path:session.paths[0],fileName:'a.jpg'};
  const plan=buildExportPlan({photos:[photo],documents:{a:session.documentsByPath[photo.path]},activeId:'a',checkedIds:['a'],templates,templateByPhoto:{a:templates[0].id},templateNamesByPhoto:{a:snapshot.name},settings:{directory:'/output',range:'current',format:'jpeg',quality:92,size:'original',longEdge:3000,noUpscale:false,metadata:'none',includeGps:false,suffix:'',suffixMode:'template',collision:'number',pngCompression:'standard'}});
  assert.equal(plan.items[0].outputSuffix,'-Saved template');
});

test('project digest is stable across JSON key order and ignores local association and unused template snapshots',async()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,templates,'Trip A','trip-a');
  const expected=await projectDigest(project.session);
  const reversed=Object.fromEntries(Object.entries(project.session).reverse());reversed.projectInfo={id:'other',name:'Other',path:'/different'};
  reversed.templateSnapshots.unused=structuredClone(templates[0]);
  assert.equal(await projectDigest(reversed),expected);
  reversed.documentsByPath[session.paths[0]].frame.paddingX+=1;assert.notEqual(await projectDigest(reversed),expected);
});

test('malformed project files and dangling snapshots are rejected without mutating the current work',()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,templates,'Trip A','trip-a'),before=structuredClone(session);
  for(const patch of [{version:2},{format:'yingkuang-template-backup'},{name:''},{session:{paths:['x','x']}},{session:{paths:['__proto__']}},{session:{paths:['x'],templateSnapshotByPath:{x:'missing'}}}])assert.throws(()=>parsePhotoProject(JSON.stringify({...project,...patch})));
  assert.throws(()=>parsePhotoProject('{broken'));assert.deepEqual(session,before);
});

test('missing original relocation preserves template snapshots, crops and legacy session compatibility',()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,templates,'Trip A','trip-a');
  const relocated=relocateSessionPath(project.session,session.paths[0],'C:\\Photos\\a.jpg');
  assert.equal(relocated.templateSnapshotByPath['C:\\Photos\\a.jpg'],project.session.templateSnapshotByPath[session.paths[0]]);
  assert.deepEqual(relocated.cropsByPath['C:\\Photos\\a.jpg'],project.session.cropsByPath[session.paths[0]]);
  assert.deepEqual(parseSession(JSON.stringify(relocated)),relocated);
  assert.deepEqual(parseSession('{"paths":[]}'),{paths:[]});
  assert.equal(project.session.paths[0],session.paths[0]);
});
