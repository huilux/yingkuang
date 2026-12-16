import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
 assert.deepEqual(snapshot.paths,['missing.jpg','a.jpg']);assert.deepEqual(snapshot.checkedPaths,['a.jpg','missing.jpg']);assert.equal(snapshot.documentsByPath['a.jpg'].frame.blur,12);
 assert.deepEqual(snapshot.cropsByPath['missing.jpg'],saved.cropsByPath['missing.jpg']);assert.equal('templateSnapshots' in snapshot,false);assert.equal('templateSnapshotByPath' in snapshot,false);assert.deepEqual(input,before);
});

test('workspace retains original filenames for renamed portable copies, including missing originals',()=>{
 const design=createDefaultDocument();
 const input={photos:[{id:'a',path:'/portable/photos/photo (2).jpg',fileName:'photo.jpg',width:600,height:400},{id:'b',path:'/portable/photos/normal.jpg',fileName:'normal.jpg',width:600,height:400}],checkedIds:[],documents:{a:design,b:design},activeId:'a',activePath:'/portable/photos/photo (2).jpg',saved:{paths:['missing.jpg'],fileNamesByPath:{'missing.jpg':'original.jpg','unused.jpg':'unused.jpg'}},missingPhotos:[{path:'missing.jpg'}],templateByPhoto:{},exportSettings:{},referenceEpoch:0};
 assert.deepEqual(captureWorkspaceSnapshot(input).fileNamesByPath,{'missing.jpg':'original.jpg','/portable/photos/photo (2).jpg':'photo.jpg'});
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
