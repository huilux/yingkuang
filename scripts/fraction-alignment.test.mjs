import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultDocument, calculateGeometry} from '../src/editor-model.ts';
import {arrangeSelection, arrangementAxis, unionBounds} from '../src/selection-model.ts';
import {commitArrangement, measureDocumentLayers, resolveDocumentLayout} from '../src/document-layout.ts';
import {safeRect} from '../src/canvas-camera.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
import {serializeTemplateBackup, parseTemplateBackup} from '../src/template-library.ts';
import {createPhotoProject, parsePhotoProject} from '../src/project-files.ts';

const points = {'third-1':1/3,'third-2':2/3,'quarter-1':1/4,'quarter-2':2/4,'quarter-3':3/4,'fifth-1':1/5,'fifth-2':2/5,'fifth-3':3/5,'fifth-4':4/5};
const photos = [{id:'wide',width:1600,height:900,metadata:{}},{id:'tall',width:900,height:1600,metadata:{}}];
const measure = (layer,text) => ({width:text.length*layer.fontSize*.6,height:layer.fontSize});
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);

test('fraction points retain group spacing and safe bounds through template/project saves and photo changes',()=>{
  for(const reference of ['canvas','photo','top','bottom','left','right'])for(const [action,fraction] of Object.entries(points)){
    const doc=createDefaultDocument();delete doc.alignments;delete doc.distributions;
    doc.frame.paddingX=5;doc.frame.paddingY=5;
    for(const region of Object.values(doc.regions))Object.assign(region,{enabled:true,extra:8,safePadding:3});
    doc.layers=Array.from({length:3},(_,i)=>({...doc.layers[0],id:`fraction-${i}`,source:'custom',customValue:'Text'.repeat(i+1),visible:true,region:i===1?'bottom':'canvas',x:.2+i*.25,y:.2+i*.2,rotation:i===1?90:0}));
    const ids=doc.layers.map(layer=>layer.id), geometry=calculateGeometry(photos[0],doc);
    const before=measureDocumentLayers(doc,photos[0],measure,ids);
    const axis=reference==='left'||reference==='right'?'x':'y',other=axis==='x'?'y':'x';
    assert.equal(arrangementAxis(action,reference),axis);
    const patches=arrangeSelection(action,reference,before,doc.layers,geometry,doc.regions);
    commitArrangement(doc,patches,action,reference,geometry);
    const moved=measureDocumentLayers(doc,photos[0],measure,ids),delta=moved[0].position[axis]-before[0].position[axis];
    moved.forEach((item,i)=>{near(item.position[axis]-before[i].position[axis],delta);near(item.position[other],before[i].position[other]);});
    const template={id:'fractions',name:'等分定位',description:'',builtIn:false,cover:'/demo.jpg',updatedAt:0,layouts:{landscape:doc}};
    const restored=parseTemplateBackup(serializeTemplateBackup([template],template.id)).templates[0].layouts.landscape;
    assert.deepEqual(restored,doc);
    const project=createPhotoProject({paths:['fraction.jpg'],activePath:'fraction.jpg',documentsByPath:{'fraction.jpg':restored}},'等分定位');
    assert.deepEqual(parsePhotoProject(JSON.stringify(project)).session.documentsByPath['fraction.jpg'].alignments,doc.alignments);
    for(const photo of photos){
      const resolved=resolveDocumentLayout(restored,photo,measure),bounds=unionBounds(measureDocumentLayers(resolved,photo,measure,ids));
      const nextGeometry=calculateGeometry(photo,resolved),dimension=axis==='x'?'width':'height';
      const target=reference==='photo'?nextGeometry.photo:reference==='canvas'?nextGeometry.regions.canvas:safeRect(nextGeometry.regions[reference],resolved.regions[reference].safePadding);
      near(bounds[axis]+bounds[dimension]/2,target[axis]+target[dimension]*fraction);
      assert.equal(isValidEditorDocument(resolved),true);
      const again=resolveDocumentLayout(resolved,photo,measure);
      again.layers.forEach((layer,i)=>{near(layer.x,resolved.layers[i].x);near(layer.y,resolved.layers[i].y);});
    }
  }
});

test('fraction validation rejects unknown and conflicting positions',()=>{
  const doc=createDefaultDocument(),ids=[doc.layers[0].id];
  for(const action of ['quarter-0','quarter-4','fifth-0','fifth-5','sixth-1']){
    doc.alignments=[{action,reference:'canvas',layerIds:ids}];assert.equal(isValidEditorDocument(doc),false);
  }
  for(const reference of ['left','right','bottom']){
    const conflicting=reference==='bottom'?'center-y':'center-x';
    doc.alignments=[{action:'fifth-4',reference,layerIds:ids},{action:conflicting,reference,layerIds:ids}];
    assert.equal(isValidEditorDocument(doc),false);
  }
});

test('new fractions reject unstable selection references while legacy thirds remain readable',()=>{
  const doc=createDefaultDocument();delete doc.distributions;delete doc.alignments;
  for(const action of Object.keys(points)){
    doc.alignments=[{action,reference:'selection',layerIds:[doc.layers[0].id]}];
    assert.equal(isValidEditorDocument(doc),action.startsWith('third-'),action);
  }
});
