import test from 'node:test';
import assert from 'node:assert/strict';
import { metadataOptions, nextLayer, resolveLayerText } from '../src/editor-model.ts';
import { parameterCategories, parameterOptions, filterParameterOptions } from '../src/parameter-options.ts';

const photo={id:'picker',path:'fixture.jpg',fileName:'fixture.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'',metadata:{camera:'Camera ABC',iso:'ISO100',artist:'EXIF Author',copyright:'EXIF Copyright','exif:LensSerialNumber':'Serial 123'},profile:{name:'本机摄影师',copyright:'© Local','signatureDataUrl':'data:image/png;base64,PRIVATE_SIGNATURE_BYTES'}};
const sources=options=>options.map(option=>option.source);

test('picker preview and search follow manual watermark values without changing EXIF or profile fields',()=>{
  const edited={...photo,overrides:{iso:'ISO800',capturedAt:'2026:12:15 08:20:00',artist:'','exif:LensSerialNumber':'XYZ',profileName:'ignored',signatureImage:'private-image'}};
  const options=parameterOptions(edited);
  for(const source of ['iso','capturedAt','exif:LensSerialNumber','profileName']){
    assert.equal(options.find(item=>item.source===source).preview,resolveLayerText(nextLayer(source,0),edited));
  }
  assert.deepEqual(sources(filterParameterOptions(options,'common','ISO800')),['iso']);
  for(const term of ['ISO100','EXIF Author','Serial 123','private-image']){
    assert.deepEqual(filterParameterOptions(options,'common',term),[]);
  }
  assert.equal(options.find(item=>item.source==='artist').status,'已清空');
  assert.equal(edited.metadata.iso,'ISO100');
});

test('every built-in and raw EXIF field remains reachable in exactly one concrete category',()=>{
  const options=parameterOptions(photo);
  const concrete=parameterCategories.filter(category=>category.id!=='common').flatMap(category=>filterParameterOptions(options,category.id,''));
  assert.deepEqual(sources(concrete).sort(),[...metadataOptions.map(option=>option.source),'exif:LensSerialNumber'].sort());
  assert.equal(new Set(sources(concrete)).size,concrete.length);
});

test('common choices start with custom text and all three personal references',()=>{
  assert.deepEqual(sources(filterParameterOptions(parameterOptions(photo),'common','')).slice(0,4),['custom','profileName','profileCopyright','signatureImage']);
  assert.deepEqual(sources(filterParameterOptions(parameterOptions(),'personal','')),['custom','profileName','profileCopyright','signatureImage']);
});

test('search crosses category boundaries and understands signature aliases',()=>{
  const options=parameterOptions(photo);
  for(const query of ['logo','PNG'])assert.deepEqual(sources(filterParameterOptions(options,'equipment',query)),['signatureImage','brandMark']);
  for(const query of ['图片签名','signature'])assert.deepEqual(sources(filterParameterOptions(options,'equipment',query)),['signatureImage']);
  assert.deepEqual(sources(filterParameterOptions(options,'exif','摄影师')),['profileName']);
  assert.deepEqual(sources(filterParameterOptions(options,'personal','serial 123')),['exif:LensSerialNumber']);
  assert.ok(sources(filterParameterOptions(options,'personal','iso 100')).includes('iso'));
});

test('local authorship and original photo authorship retain distinct sources and values',()=>{
  const options=parameterOptions(photo),local=options.find(option=>option.source==='profileName'),original=options.find(option=>option.source==='artist');
  assert.equal(local.category,'personal');assert.equal(local.value,'本机摄影师');assert.equal(local.status,'已设置');
  assert.equal(original.category,'photo');assert.equal(original.value,'EXIF Author');assert.equal(original.status,'已读取');
  assert.ok(sources(filterParameterOptions(options,'common','作者')).includes('artist'));
});

test('unconfigured personal references remain discoverable and are labelled as not configured',()=>{
  const options=parameterOptions({...photo,profile:undefined});
  for(const source of ['profileName','profileCopyright','signatureImage']){
    const option=options.find(option=>option.source===source);
    assert.equal(option.status,'未设置');assert.ok(option.preview.includes('设置')||option.preview.includes('导入'));
    assert.ok(sources(filterParameterOptions(options,'common','')).includes(source));
  }
});

test('signature bytes never enter option previews or search text, and filtering does not mutate a photo',()=>{
  const before=JSON.stringify(photo),options=parameterOptions(photo);
  assert.ok(!JSON.stringify(options).includes('PRIVATE_SIGNATURE_BYTES'));
  assert.deepEqual(filterParameterOptions(options,'common','PRIVATE_SIGNATURE_BYTES'),[]);
  filterParameterOptions(options,'shooting','');filterParameterOptions(options,'common','  ');
  assert.equal(JSON.stringify(photo),before);
});
