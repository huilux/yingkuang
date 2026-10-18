import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyPersonalProfile,parsePersonalProfile,profileFields,pngDimensions,signatureDimensions,signatureLayout} from '../src/personal-profile.ts';
import {createDefaultDocument,nextLayer,resolveLayerText} from '../src/editor-model.ts';
import {isValidEditorDocument} from '../src/builtin-template-catalog.ts';
import {buildExportPlan,createExportRequest,retryExportRequest} from '../src/export-workflow.ts';
import {prepareOfficialCatalog} from '../src/official-templates.ts';

// A generated one-pixel PNG; never a user's actual signature.
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7xkAAAAASUVORK5CYII=';
const profile={version:1,name:'Ada 123',copyright:'© Ada',signatures:[{id:'sig-1',name:'Test',dataUrl:png}],activeSignatureId:'sig-1'};
const settings={directory:'/tmp/profile-test',format:'png',quality:92,size:'original',longEdge:3000,noUpscale:false,metadata:'none',includeGps:false,range:'current',suffix:'-test',collision:'number',pngCompression:'fast'};
function fixture() {
  const document=createDefaultDocument();document.layers=['profileName','profileCopyright','signatureImage'].map((source,i)=>({...nextLayer(source,i),id:source,region:'canvas',x:.5,y:.2+i*.3}));
  delete document.distributions;delete document.alignments;
  const photo={id:'profile',path:'/tmp/profile.jpg',fileName:'profile.jpg',width:600,height:400,metadata:{artist:'EXIF author'},overrides:{profileName:'stale'},profile:profileFields(profile)};
  return {document,photo};
}

test('local profile validates versions, unique assets, dimensions and selection before persistence',()=>{
  assert.deepEqual(parsePersonalProfile(null),emptyPersonalProfile());
  assert.deepEqual(parsePersonalProfile(JSON.stringify(profile)),profile);
  assert.deepEqual(signatureDimensions(png),{width:1,height:1});
  assert.equal(signatureDimensions('https://example.com/signature.png'),null);
  assert.equal(signatureDimensions('data:image/png;base64,AAAA'),null);
  assert.equal(pngDimensions(new Uint8Array(24)),null);
  for(const patch of [{version:2},{name:'x'.repeat(201)},{signatures:[profile.signatures[0],profile.signatures[0]]},{activeSignatureId:'missing'},{signatures:[{...profile.signatures[0],dataUrl:'data:image/svg+xml;base64,AA=='}]}]) assert.throws(()=>parsePersonalProfile(JSON.stringify({...profile,...patch})));
  const bytes=Uint8Array.from(atob(png.slice(22)),c=>c.charCodeAt(0));new DataView(bytes.buffer).setUint32(16,2049);
  const oversized='data:image/png;base64,'+btoa(String.fromCharCode(...bytes));assert.equal(signatureDimensions(oversized),null);
});

test('template profile references resolve locally without replacing EXIF or writing private content into templates',()=>{
  const {document,photo}=fixture(),before=structuredClone(document);
  assert.equal(isValidEditorDocument(document),true);
  assert.equal(resolveLayerText(document.layers[0],photo),'Ada 123');
  assert.equal(resolveLayerText(document.layers[1],photo),'© Ada');
  assert.equal(resolveLayerText(document.layers[2],photo),png);
  const changed={...photo,profile:{name:'Grace',copyright:'© Grace',signatureDataUrl:png}};
  assert.equal(resolveLayerText(document.layers[0],changed),'Grace');
  assert.equal(photo.metadata.artist,'EXIF author');assert.deepEqual(document,before);
  assert.deepEqual(signatureLayout(20,png),{width:200,height:200,runs:[]});
  const template={id:'profile',name:'Profile',description:'',builtIn:true,cover:'/demo.jpg',updatedAt:0,layouts:{landscape:document}};
  for(const layer of document.layers)layer.customValue='private-name';
  const published=prepareOfficialCatalog([template],template.id,'profile-test',1);
  assert.ok(published.templates[0].layouts.landscape.layers.every(layer=>layer.customValue===''));
  assert.ok(!JSON.stringify(published).includes('private-name'));assert.ok(!JSON.stringify(published).includes('data:image/'));
});

test('export freezes local profile values and PNG for identical preview and retry, missing referenced fields block export',()=>{
  const {document,photo}=fixture();
  const input={photos:[photo],documents:{[photo.id]:document},activeId:photo.id,checkedIds:[photo.id],settings};
  const plan=buildExportPlan(input);assert.deepEqual(plan.issues,[]);
  assert.equal(plan.items[0].overrides.profileName,'Ada 123');assert.equal(plan.items[0].overrides.signatureImage,png);
  const request=createExportRequest(plan.items,settings);
  photo.profile.name='Changed';photo.profile.signatureDataUrl=undefined;
  assert.equal(retryExportRequest(request,new Set([photo.path])).items[0].overrides.profileName,'Ada 123');
  assert.equal(request.items[0].overrides.signatureImage,png);
  assert.ok(buildExportPlan(input).issues.some(issue=>issue.message.includes('图片签名')));
  document.layers.find(layer=>layer.source==='signatureImage').visible=false;
  assert.deepEqual(buildExportPlan(input).issues,[]);
});
