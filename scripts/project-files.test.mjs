import test from 'node:test';
import assert from 'node:assert/strict';
import {builtInTemplates,cloneDocument} from '../src/editor-model.ts';
import {encodePhotoProject,createPhotoProject,parsePhotoProject,projectDigest,projectFilePath,savedProjectDigest} from '../src/project-files.ts';
import {parseSession,relocateSessionPath} from '../src/session-storage.ts';
import {buildExportPlan} from '../src/export-workflow.ts';

function fixture() {
  const templates=builtInTemplates(),template=templates[0],path='/photos/a.jpg';
  template.name='Saved template';template.cover='data:image/png;base64,AAAA';
  template.layouts.landscape.frame.paddingX=5;template.layouts.portrait.frame.paddingX=20;
  return {templates,session:{paths:[path],activePath:path,checkedPaths:[path],documentsByPath:{[path]:cloneDocument(template.layouts.landscape)},templateIdsByPath:{[path]:template.id},overridesByPath:{[path]:{iso:'ISO200'}},cropsByPath:{[path]:{x:.1,y:.1,width:.8,height:.8,rotation:90}},dimensionsByPath:{[path]:{width:6000,height:4000}},exportSettings:{directory:'/output',range:'current'},projectInfo:{id:'old',name:'Old',path:'/private/old.yingkuang.json'},unknownPrivate:'do-not-copy'}};
}

function noTemplateCopies(session) {
  assert.equal('templateSnapshots' in session,false);
  assert.equal('templateSnapshotByPath' in session,false);
}

test('project files save photo edits, crops and overrides without copying the template library',()=>{
  const {templates,session}=fixture(),before=structuredClone(session);
  const project=createPhotoProject(session,'Trip A','trip-a');
  assert.equal(project.name,'Trip A');assert.deepEqual(project.session.documentsByPath,session.documentsByPath);assert.deepEqual(project.session.cropsByPath,session.cropsByPath);
  assert.deepEqual(project.session.templateIdsByPath,session.templateIdsByPath);noTemplateCopies(project.session);
  assert.equal(project.session.projectInfo,undefined);assert.equal(project.session.unknownPrivate,undefined);
  assert.ok(!JSON.stringify(project).includes('data:image/'));assert.ok(!JSON.stringify(project).includes('/private/old'));
  assert.deepEqual(session,before);
  const frozen=structuredClone(project);templates[0].layouts.landscape.frame.paddingX=80;
  assert.deepEqual(parsePhotoProject(JSON.stringify(project)),frozen);
  assert.equal(projectFilePath('/trip.yingkuang.json'),'/trip.yingkuang.json');assert.equal(projectFilePath('/trip.json'),'/trip.json.yingkuang.json');
});

test('old projects and sessions discard retired template copies while retaining every photo edit',()=>{
  const {templates,session}=fixture();
  const missing='/missing/b.jpg';
  session.paths.push(missing);session.checkedPaths.push(missing);
  session.documentsByPath[missing]=cloneDocument(session.documentsByPath[session.activePath]);
  const project=createPhotoProject(session,'Trip A','trip-a');
  for(const legacy of [
    {templateSnapshots:{saved:templates[0]},templateSnapshotByPath:{[session.activePath]:'saved',[missing]:'saved'}},
    {templateSnapshots:{broken:null},templateSnapshotByPath:{[session.activePath]:'missing'}},
    {templateSnapshots:[],templateSnapshotByPath:'broken'},
  ]) {
    const old={...structuredClone(project),session:{...structuredClone(project.session),...legacy}},before=structuredClone(old);
    const parsed=parsePhotoProject(JSON.stringify(old));
    assert.deepEqual(parsed.session,project.session);noTemplateCopies(parsed.session);
    assert.deepEqual(parseSession(JSON.stringify(old.session)),project.session);
    noTemplateCopies(createPhotoProject(parsed.session,'Resaved').session);
    assert.deepEqual(old,before);
  }
});

test('export uses the current library name while saved photo layouts remain independent',()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,'Trip A','trip-a');
  templates[0].name='Changed global';templates[0].layouts.landscape.frame.paddingX=80;
  const photo={width:6000,height:4000,metadata:{},id:'a',path:session.paths[0],fileName:'a.jpg'};
  const plan=buildExportPlan({photos:[photo],documents:{a:project.session.documentsByPath[photo.path]},activeId:'a',checkedIds:['a'],templates,templateByPhoto:{a:templates[0].id},settings:{directory:'/output',range:'current',format:'jpeg',quality:92,size:'original',longEdge:3000,noUpscale:false,metadata:'none',includeGps:false,suffix:'',suffixMode:'template',collision:'number',pngCompression:'standard'}});
  assert.equal(plan.items[0].outputSuffix,'-Changed global');
  assert.equal(plan.items[0].document.frame.paddingX,5);
});

test('project digest is stable across JSON key order and ignores local association and retired template copies',async()=>{
  const {templates,session}=fixture(),project=createPhotoProject(session,'Trip A','trip-a');
  const expected=await projectDigest(project.session);
  assert.equal(await savedProjectDigest(project),expected);
  assert.equal(project.session.activePath,session.activePath);
  session.documentsByPath[session.activePath].frame.paddingX+=1;
  assert.equal(await savedProjectDigest(project),expected,'An edit mutated the in-flight project');
  const reversed=Object.fromEntries(Object.entries(structuredClone(project.session)).reverse());reversed.projectInfo={id:'other',name:'Other',path:'/different'};
  reversed.templateSnapshots={unused:templates[0]};reversed.templateSnapshotByPath={};
  assert.equal(await projectDigest(reversed),expected);
  reversed.documentsByPath[session.paths[0]].frame.paddingX+=1;assert.notEqual(await projectDigest(reversed),expected);
});

test('malformed project files are rejected without mutating the current work',()=>{
  const {session}=fixture(),project=createPhotoProject(session,'Trip A','trip-a'),before=structuredClone(session);
  const broken=cloneDocument(session.documentsByPath[session.activePath]);broken.frame.paddingX=-1;
  for(const patch of [{version:2},{format:'yingkuang-template-backup'},{name:''},{session:{paths:['x','x']}},{session:{paths:['__proto__']}},{session:{paths:['x'],documentsByPath:{x:broken}}}])assert.throws(()=>parsePhotoProject(JSON.stringify({...project,...patch})));
  assert.throws(()=>parsePhotoProject('{broken'));assert.deepEqual(session,before);
});

test('missing original relocation preserves saved edits, template IDs, crops and legacy session compatibility',()=>{
  const {session}=fixture(),project=createPhotoProject(session,'Trip A','trip-a');
  const relocated=relocateSessionPath(project.session,session.paths[0],'C:\\Photos\\a.jpg');
  assert.equal(relocated.templateIdsByPath['C:\\Photos\\a.jpg'],session.templateIdsByPath[session.paths[0]]);
  assert.deepEqual(relocated.documentsByPath['C:\\Photos\\a.jpg'],session.documentsByPath[session.paths[0]]);
  assert.deepEqual(relocated.cropsByPath['C:\\Photos\\a.jpg'],project.session.cropsByPath[session.paths[0]]);
  assert.deepEqual(parseSession(JSON.stringify(relocated)),relocated);noTemplateCopies(relocated);
  assert.deepEqual(parseSession('{"paths":[]}'),{paths:[]});
  assert.equal(project.session.paths[0],session.paths[0]);
});

test('project saves use one compact checked payload and keep reading indented files', () => {
  const {session} = fixture();
  const {project, content} = encodePhotoProject(session, '摄影项目', 'trip');
  assert.equal(content, JSON.stringify(project));
  assert.deepEqual(parsePhotoProject(JSON.stringify(project, null, 2)), project);
  session.documentsByPath[session.activePath].frame.blur = 60;
  assert.deepEqual(parsePhotoProject(content), project);
  assert.throws(() => parsePhotoProject('界'.repeat(11_200_000)), /32 MiB/);
});

test('a valid project can use the exact 32 MiB UTF-8 limit with no off-by-one rejection', () => {
  const {session} = fixture();
  const {project, content} = encodePhotoProject(session, '长路径与表情😀', 'limit');
  const exact = content + ' '.repeat(32 * 1024 * 1024 - Buffer.byteLength(content, 'utf8'));
  assert.deepEqual(parsePhotoProject(exact.slice(0, -1)), project);
  assert.deepEqual(parsePhotoProject(exact), project);
  assert.throws(() => parsePhotoProject(exact + ' '), /超过 32 MiB/);
});

test('incremental workspace checks agree with saved files across edits, selection and undo', async () => {
  const {createWorkspaceDigest} = await import('../src/project-files.ts');
  const digest = createWorkspaceDigest();
  const {session} = fixture();
  const original = session.documentsByPath[session.activePath];
  const paths = ['10', '2', 'a"b.jpg', '我的相片.jpg', session.activePath];
  session.paths = paths;
  session.documentsByPath = Object.fromEntries(paths.map(path => [path, original]));
  const before = await projectDigest(session);
  assert.equal(await digest(session), before);
  const edited = structuredClone(original);
  edited.frame.paddingX += 5;
  session.documentsByPath['2'] = edited;
  assert.notEqual(await digest(session), before);
  assert.equal(await digest(session), await projectDigest(session));
  session.documentsByPath['2'] = original;
  session.activePath = '2';
  assert.equal(await digest(session), before);
  session.checkedPaths = ['2'];
  assert.equal(await digest(session), await projectDigest(session));
  assert.notEqual(await digest(session), before);
  session.documentsByPath['2'] = {...edited, layers: [null]};
  await assert.rejects(digest(session), /编辑文档/);
});
