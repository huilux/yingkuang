import test from 'node:test';
import assert from 'node:assert/strict';
import {photoListWindow,photoRowHeight} from '../src/photo-list-window.ts';

test('photo windows stay bounded for thousands of rows and retain overscan at either end',()=>{
 assert.deepEqual(photoListWindow(10000,0,620),{start:0,end:14});
 assert.deepEqual(photoListWindow(10000,500*photoRowHeight,620),{start:496,end:514});
 assert.deepEqual(photoListWindow(10000,9995*photoRowHeight,620),{start:9991,end:10000});
 assert.deepEqual(photoListWindow(0,0,0),{start:0,end:0});
 assert.deepEqual(photoListWindow(2,-100,620),{start:0,end:2});
});
