import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPhotos, selectVisiblePhotos, selectPhotoRange } from '../src/photo-filter.ts';

const photos = [
  { fileName: '旅行-ＡＢＣ.JPG', width: 6000, height: 4000 },
  { fileName: '旅行-portrait.jpg', width: 4000, height: 6000 },
  { fileName: 'Square.png', width: 4000, height: 4000 },
];

test('filename and direction filters compose without changing photo records', () => {
  assert.deepEqual(filterPhotos(photos, { query: ' abc.jpg ', direction: 'all' }), [photos[0]]);
  assert.deepEqual(filterPhotos(photos, { query: '旅行', direction: 'portrait' }), [photos[1]]);
  assert.deepEqual(filterPhotos(photos, { query: '', direction: 'landscape' }), [photos[0]]);
  assert.deepEqual(filterPhotos(photos, { query: '', direction: 'square' }), [photos[2]]);
  assert.deepEqual(filterPhotos(photos, { query: 'missing', direction: 'all' }), []);
  assert.equal(photos[0].fileName, '旅行-ＡＢＣ.JPG');
});

test('visible selection actions preserve hidden choices and handle empty results', () => {
  const selected = ['hidden', 'a'];
  assert.deepEqual(selectVisiblePhotos(selected, ['a', 'b'], 'all'), ['hidden', 'a', 'b']);
  assert.deepEqual(selectVisiblePhotos(selected, ['a', 'b', 'b'], 'invert'), ['hidden', 'b']);
  assert.deepEqual(selectVisiblePhotos(selected, ['a', 'b'], 'none'), ['hidden']);
  assert.deepEqual(selectVisiblePhotos(selected, [], 'all'), selected);
  assert.deepEqual(selected, ['hidden', 'a']);
});

test('metadata filters combine raw and overridden values, exclude missing numbers and compare dates inclusively',()=>{
 const p=(fileName,metadata,overrides)=>({fileName,width:6,height:4,metadata,overrides});
 const records=[p('a.jpg',{camera:'SONY A7',lens:'35mm',iso:'ISO100',capturedAt:'2026:10:19 08:09:10'}),p('b.jpg',{camera:'Canon',lens:'50mm',iso:'ISO6400',capturedAt:'2026:10:20 11:12:13'},{camera:'Sony Custom',iso:'ISO 1,600'}),p('c.jpg',{camera:'SONY A7'}),p('d.jpg',{iso:'ISO999',capturedAt:'2026:02:30 00:00:00'})];
 assert.deepEqual(filterPhotos(records,{query:'',direction:'all',camera:'sony',isoMin:'100',isoMax:'1600',dateFrom:'2026-10-19',dateTo:'2026-10-20'}),records.slice(0,2));
 assert.deepEqual(filterPhotos(records,{query:'',direction:'all',lens:'35',dateTo:'2026-10-19'}),[records[0]]);
 assert.equal(filterPhotos(records,{query:'',direction:'all',isoMin:'2000',isoMax:'1000'}).length,0);
 assert.equal(filterPhotos(records,{query:'',direction:'all',dateFrom:'2026-01-01'}).length,2);
});

test('numeric sorting is stable with missing values last in both directions and original input unchanged',()=>{
 const records=[{fileName:'a10',width:1,height:1,metadata:{iso:'ISO100',capturedAt:'2026:10:19 10:00:00'}},{fileName:'a2',width:1,height:1,metadata:{iso:'ISO20',capturedAt:'2026:10:19 09:00:00'}},{fileName:'a1',width:1,height:1,metadata:{}}];
 const filter={query:'',direction:'all',sort:'iso'};
 assert.deepEqual(filterPhotos(records,filter),[records[1],records[0],records[2]]);
 assert.deepEqual(filterPhotos(records,{...filter,descending:true}),[records[0],records[1],records[2]]);
 assert.deepEqual(filterPhotos(records,{...filter,sort:'fileName'}),[records[2],records[1],records[0]]);
 assert.deepEqual(filterPhotos(records,{...filter,sort:'capturedAt'}),[records[1],records[0],records[2]]);
 assert.deepEqual(filterPhotos(records,{...filter,sort:'import',descending:true}),[...records].reverse());
 assert.equal(records[0].fileName,'a10');
});

 test('range selection follows visible sort order and preserves hidden selections',()=>{
 const visible=['d','c','b','a'];
 assert.deepEqual(selectPhotoRange(['hidden','d'],visible,'d','b',true),['hidden','d','c','b']);
 assert.deepEqual(selectPhotoRange(['hidden','a','b','c'],visible,'a','c',false),['hidden']);
 assert.deepEqual(selectPhotoRange(['hidden'],visible,'gone','b',true),['hidden','b']);
 assert.deepEqual(selectPhotoRange(['hidden'],visible,'a','gone',true),['hidden']);
 });
