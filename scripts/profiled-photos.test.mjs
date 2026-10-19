import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfiledPhotos} from '../src/profiled-photos.ts';

test('loading more photos reuses unchanged layout inputs while edits invalidate only the affected photo',()=>{
 const project=createProfiledPhotos(),a={id:'a',path:'a'},b={id:'b',path:'b'},c={id:'c',path:'c'},profile={name:'Ming',copyright:'© Ming'};
 const first=project([a,b],profile),next=project([a,b,c],profile);
 assert.equal(first[0],next[0]);assert.equal(first[1],next[1]);assert.equal(first[0].profile,profile);
 const changed=project([{...a,crop:{rotation:90}},b,c],profile);
 assert.notEqual(changed[0],first[0]);assert.equal(changed[1],first[1]);assert.equal(a.crop,undefined);
 const other={name:'Grace',copyright:'© Grace'},updated=project([a,b],other);
 assert.notEqual(updated[0],first[0]);assert.equal(updated[0].profile.name,'Grace');assert.equal(first[0].profile.name,'Ming');
});
