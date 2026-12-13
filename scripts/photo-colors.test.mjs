import test from 'node:test';
import assert from 'node:assert/strict';
import {hexColor,photoPalette} from '../src/photo-colors.ts';
test('HEX inputs normalize shorthand and reject invalid or partial drafts',()=>{
 assert.equal(hexColor(' fF0 '),'#FFFF00');assert.equal(hexColor('#12abEF'),'#12ABEF');
 for(const value of ['','#12','#12345g','red','#1234567'])assert.equal(hexColor(value),null);
});
test('photo palette ignores transparency, ranks common colours and merges neighbouring shades',()=>{
 const pixels=new Uint8ClampedArray([255,0,0,255,250,0,0,255,255,0,0,255,0,0,255,255,0,255,0,0]);
 const result=photoPalette(pixels);assert.equal(result[0],'#FD0000');assert.ok(result.includes('#0000FF'));assert.equal(result.length,2);
 assert.deepEqual(photoPalette(new Uint8ClampedArray([0,0,0,0])),[]);
 assert.deepEqual(photoPalette(new Uint8ClampedArray([0,0,0,255])),['#000000']);
});
