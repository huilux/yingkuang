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
