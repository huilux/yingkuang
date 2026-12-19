import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectSession} from '../src/project-files.ts';
import {EditHistory} from '../src/edit-history.ts';
import {captureWorkspaceSnapshot} from '../src/workspace-snapshot.ts';
import {createDefaultDocument,builtInTemplates} from '../src/editor-model.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';

test('history bounds undo, retains inverse entries after capture failure, and clears redo on a new edit',()=>{
 const history=new EditHistory(2);history.record({value:1});history.record({value:2});history.record({value:3});
 assert.throws(()=>history.undo(()=>{throw Error('capture failed');}),/capture failed/);assert.equal(history.canUndo,true);
 assert.equal(history.undo(()=>({value:4})).value,3);assert.equal(history.canRedo,true);
 history.updateEntries(entry=>{entry.value+=10;});assert.equal(history.redo(()=>({value:0})).value,14);
 history.undo(()=>({value:5}));history.record({value:6});assert.equal(history.canRedo,false);
 assert.equal(history.undo(()=>({value:7})).value,6);assert.equal(history.undo(()=>({value:8})).value,12);assert.equal(history.canUndo,false);
 history.clear();assert.equal(history.canRedo,false);
});

test('workspace capture retains missing-original edits and pre-paint active changes without retaining retired template copies',()=>{
 const design=createDefaultDocument(),latest=structuredClone(design);latest.frame.blur=12;
 const template=builtInTemplates()[0],saved={paths:['missing.jpg','a.jpg'],checkedPaths:['missing.jpg'],documentsByPath:{'missing.jpg':design},cropsByPath:{'missing.jpg':{x:0,y:0,width:1,height:1,rotation:90}},templateSnapshotByPath:{'missing.jpg':'saved'},templateSnapshots:{saved:template}};
 const input={photos:[{id:'a',path:'a.jpg',width:600,height:400}],checkedIds:['a'],documents:{a:design},activeId:'a',activePath:'a.jpg',activeDocument:latest,saved,missingPhotos:[{path:'missing.jpg'}],templateByPhoto:{a:template.id},exportSettings:{},referenceEpoch:2};
 const before=structuredClone(input),snapshot=captureWorkspaceSnapshot(input);
 assert.deepEqual(snapshot.paths,['missing.jpg','a.jpg']);assert.deepEqual(snapshot.checkedPaths,['missing.jpg','a.jpg']);assert.equal(snapshot.documentsByPath['a.jpg'].frame.blur,12);
 assert.deepEqual(snapshot.cropsByPath['missing.jpg'],saved.cropsByPath['missing.jpg']);assert.equal('templateSnapshots' in snapshot,false);assert.equal('templateSnapshotByPath' in snapshot,false);assert.deepEqual(input,before);
});

test('workspace retains original filenames for renamed portable copies, including missing originals',()=>{
 const design=createDefaultDocument();
 const input={photos:[{id:'a',path:'/portable/photos/photo (2).jpg',fileName:'photo.jpg',width:600,height:400},{id:'b',path:'/portable/photos/normal.jpg',fileName:'normal.jpg',width:600,height:400}],checkedIds:[],documents:{a:design,b:design},activeId:'a',activePath:'/portable/photos/photo (2).jpg',saved:{paths:['missing.jpg'],fileNamesByPath:{'missing.jpg':'original.jpg','unused.jpg':'unused.jpg'}},missingPhotos:[{path:'missing.jpg'}],templateByPhoto:{},exportSettings:{},referenceEpoch:0};
 assert.deepEqual(captureWorkspaceSnapshot(input).fileNamesByPath,{'missing.jpg':'original.jpg','/portable/photos/photo (2).jpg':'photo.jpg'});
});

test("recovery preserves inspected revisions for missing originals without exporting them in projects", () => {
  const snapshot = captureWorkspaceSnapshot({
    photos: [{id: "new", path: "new.jpg", sourceRevision: "new-version", width: 600, height: 400}],
    documents: {new: createDefaultDocument()}, checkedIds: [], activeId: "new", activePath: "new.jpg",
    saved: { paths: ["lost.jpg"], sourceRevisionsByPath: {"lost.jpg": "old-version", "removed.jpg": "unused"} },
    missingPhotos: [{path: "lost.jpg"}], templateByPhoto: {}, exportSettings: {}, referenceEpoch: 0,
  });
  assert.deepEqual(snapshot.sourceRevisionsByPath, {"lost.jpg": "old-version", "new.jpg": "new-version"});
  assert.equal("sourceRevisionsByPath" in projectSession(snapshot), false);
});

const cases=JSON.parse(readFileSync(new URL('./fixtures/render-document-contract.json',import.meta.url),'utf8'));
for(const item of cases)test(`render document contract: ${item.name}`,()=>{
 const design=structuredClone(builtInTemplates()[0].layouts.landscape),parts=item.path.slice(1).split('/');let parent=design;
 for(const part of parts.slice(0,-1))parent=parent[part];parent[parts.at(-1)]=item.repeat?item.value.repeat(item.repeat):item.value;
 assert.equal(isValidEditorDocument(design),item.valid);
});

test('navigation reuses the same inline body and escapes paths and draft IDs', async () => {
  const {encodeWorkspaceBody} = await import('../src/workspace-snapshot.ts');
  const paths = ['D:\\a"b.jpg', '/照片/a.jpg'];
  const body = {paths, checkedPaths: paths, activePath: paths[0], activeCollage:'original'};
  const encode = encodeWorkspaceBody(body);
  assert.deepEqual(JSON.parse(encode(body)), body);
  assert.deepEqual(JSON.parse(encode({activePath:paths[1]})), {paths,checkedPaths:paths,activePath:paths[1]});
});

test('history jumps across mixed photo and batch edits atomically and can replay them', async () => {
  const {moveWorkspaceHistory} = await import('../src/edit-history.ts');
  const history = new EditHistory();
  const values = {a: 0, b: 0};
  const capture = ids => ({
    documents: Object.fromEntries(ids.map(id => [id, {value:values[id]}])),
    templates:{}, crops:{}, overrides:{},
  });
  for (const [label, change] of [['a',{a:1}],['both',{a:2,b:2}],['b',{b:3}]]) {
    history.record({...capture(Object.keys(change)),label});
    Object.assign(values,change);
  }
  assert.throws(() => moveWorkspaceHistory(history, 0, ids => {
    if (ids.includes('a')) throw Error('interrupted');
    return capture(ids);
  }));
  assert.equal(history.position, 3);
  const go = position => {
    const state = moveWorkspaceHistory(history,position,capture);
    for (const [id,doc] of Object.entries(state.documents)) values[id] = doc.value;
    assert.deepEqual(history.timeline.map(item=>item.label), ['a','both','b']);
  };
  go(0); assert.deepEqual(values, {a:0,b:0});
  go(2); assert.deepEqual(values, {a:2,b:2});
  go(1); assert.deepEqual(values, {a:1,b:0});
  go(3); assert.deepEqual(values, {a:2,b:3});
  assert.throws(()=>go(5));
  go(0); history.record({...capture(['b']),label:'replaced'});
  assert.equal(history.canRedo,false);
  assert.equal(history.timeline.length,1);
});

test("a cache-first reopen keeps the original checked paths when some sources are unavailable",()=>{
  const paths=["a.jpg","missing.jpg","b.jpg"];
  const saved={paths,checkedPaths:paths};
  const input={photos:["a.jpg","b.jpg"].map(path=>({id:path,path,width:600,height:400})),
    checkedIds:["b.jpg","a.jpg"],documents:{},activeId:"a.jpg",activePath:"a.jpg",saved,
    missingPhotos:[{path:"missing.jpg"}],templateByPhoto:{},exportSettings:{},referenceEpoch:0};
  const restored=captureWorkspaceSnapshot(input);
  assert.deepEqual(restored.paths,paths);
  assert.deepEqual(restored.checkedPaths,paths,"an unchanged selection must not change the project digest");
  const imported=captureWorkspaceSnapshot({...input,saved:{paths:[]},missingPhotos:[],photos:[...input.photos].reverse(),
    importOrder:new Map(paths.map((path,i)=>[path,i]))});
  assert.deepEqual(imported.checkedPaths,["a.jpg","b.jpg"]);
});

test("toggling a selection twice with a missing photo restores the saved project digest",async()=>{
  const { projectDigest } = await import("../src/project-files.ts");
  const paths=["a.jpg","missing.jpg","b.jpg"];
  const input={photos:[paths[0],paths[2]].map(path=>({id:path,path,width:600,height:400})),
    checkedIds:[paths[0],paths[2]],documents:{},activeId:paths[0],activePath:paths[0],
    saved:{paths,checkedPaths:paths},missingPhotos:[{path:paths[1]}],templateByPhoto:{},exportSettings:{},referenceEpoch:0};
  const opened=captureWorkspaceSnapshot(input);
  const unchecked=captureWorkspaceSnapshot({...input,saved:opened,checkedIds:[paths[2]]});
  const restored=captureWorkspaceSnapshot({...input,saved:unchecked});
  assert.notEqual(await projectDigest(unchecked),await projectDigest(opened));
  assert.deepEqual(restored.checkedPaths,paths);
  assert.equal(await projectDigest(restored),await projectDigest(opened));
});
