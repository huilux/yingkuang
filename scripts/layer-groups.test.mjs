import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultDocument} from '../src/editor-model.ts';
import {groupLayers, groupMembers, selectGroupedLayer, selectedGroup, selectionLocked, ungroupLayers, pruneLayerGroups} from '../src/layer-groups.ts';
import {isValidEditorDocument, isBuiltInModified} from '../src/builtin-template-catalog.ts';
import {serializeTemplateBackup, parseTemplateBackup} from '../src/template-library.ts';
import {parseSession} from '../src/session-storage.ts';
import {resolveDocumentLayout} from '../src/document-layout.ts';
import {reorientTemplateDocument} from '../src/template-layout.ts';
import {prepareOfficialCatalog} from '../src/official-templates.ts';

const photo = {width:6000,height:4000,metadata:{}};
const measure = (layer,text)=>({width:text.length*layer.fontSize*.6,height:layer.fontSize});
function fixture() {
  const doc=createDefaultDocument(), base=doc.layers[0];
  doc.layers=['a','b','c','d'].map((id,i)=>({...base,id,source:'custom',customValue:`Text ${i}`,region:'canvas',x:.2+i*.15,y:.5,visible:true}));
  delete doc.distributions;delete doc.alignments;
  return doc;
}
const template = document => ({id:'groups',name:'组合',description:'',builtIn:true,cover:'/demo.jpg',updatedAt:0,layouts:{landscape:document,portrait:structuredClone(document)}});

test('group selection expands atomically, shift toggles groups, and inside editing selects one member',()=>{
  const doc=fixture();assert.equal(groupLayers(doc,['a','b'],'g1'),true);
  assert.deepEqual(selectGroupedLayer(doc,[],'a'),['a','b']);
  assert.deepEqual(selectGroupedLayer(doc,['a','b','c'],'b',true),['c']);
  assert.deepEqual(selectGroupedLayer(doc,['a'],'b',true),['a','b']);
  assert.deepEqual(selectGroupedLayer(doc,['a','b','c'],'b',false,true),['a','b','c']);
  assert.deepEqual(selectGroupedLayer(doc,['a','b'],'b',false,false,'g1'),['b']);
  assert.equal(selectedGroup(doc,['b','a']),'g1');assert.equal(selectedGroup(doc,['a']),undefined);
  assert.deepEqual(groupMembers(doc,'missing'),[]);
});

test('joining groups never strands members and locks block grouping and ungrouping',()=>{
  const doc=fixture();groupLayers(doc,['a','b'],'g1');groupLayers(doc,['c','d'],'g2');
  doc.layers[0].locked=true;
  assert.equal(groupLayers(doc,['b','c'],'merged'),false);
  assert.equal(ungroupLayers(doc,['b']),false);assert.equal(selectionLocked(doc,['a','b']),true);
  doc.layers[0].locked=false;assert.equal(groupLayers(doc,['b','c'],'merged'),true);
  assert.deepEqual(groupMembers(doc,'d'),['a','b','c','d']);
  assert.equal(ungroupLayers(doc,['b']),true);assert.ok(doc.layers.every(layer=>layer.groupId===undefined));
  groupLayers(doc,['a','b'],'g');doc.layers=doc.layers.filter(layer=>layer.id!=='a');pruneLayerGroups(doc);
  assert.equal(doc.layers.find(layer=>layer.id==='b').groupId,undefined);
});

test('grouping and locking preserve layout, backups, sessions, and official modification protection',()=>{
  const original=fixture(), doc=structuredClone(original);groupLayers(doc,['a','b'],'g');doc.layers[0].locked=true;
  assert.equal(isValidEditorDocument(doc),true);
  const resolved=resolveDocumentLayout(doc,photo,measure), before=resolveDocumentLayout(original,photo,measure);
  assert.deepEqual(resolved.layers.map(({groupId,locked,...layer})=>layer),before.layers);
  const stored=template(doc),backup=parseTemplateBackup(serializeTemplateBackup([stored],stored.id));
  assert.deepEqual(backup.templates[0].layouts.landscape,doc);
  assert.deepEqual(prepareOfficialCatalog([stored],stored.id,'group-fixture',1).templates[0].layouts.landscape,doc);
  assert.deepEqual(parseSession(JSON.stringify({paths:['a.jpg'],documentsByPath:{'a.jpg':doc}})).documentsByPath['a.jpg'],doc);
  const baseline=template(original),catalog={templates:[baseline]};
  assert.equal(isBuiltInModified(stored,catalog),true);
  const onlyLock=template(structuredClone(original));onlyLock.layouts.landscape.layers[0].locked=true;
  assert.equal(isBuiltInModified(onlyLock,catalog),true);
  const portrait=reorientTemplateDocument(baseline,photo,{...photo,width:4000,height:6000},doc,measure);
  assert.equal(portrait.layers[0].groupId,'g');assert.equal(portrait.layers[0].locked,true);
});

test('legacy documents work and malformed group and lock fields cannot enter storage',()=>{
  assert.equal(isValidEditorDocument(fixture()),true);
  for(const patch of [{locked:'yes'},{groupId:7},{groupId:''},{groupId:'x'.repeat(101)},{groupId:'singleton'}]) {
    const doc=fixture();Object.assign(doc.layers[0],patch);assert.equal(isValidEditorDocument(doc),false);
    assert.throws(()=>parseSession(JSON.stringify({paths:['x'],documentsByPath:{x:doc}})));
  }
});
