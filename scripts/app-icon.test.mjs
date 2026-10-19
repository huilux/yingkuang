import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

test('app icon source and desktop derivatives are valid and all configured paths exist',()=>{
 const source=readFileSync('assets/branding/app-icon.png');
 assert.deepEqual([source.readUInt32BE(16),source.readUInt32BE(20)],[1254,1254]);
 const pngs=readdirSync('src-tauri/icons').filter(name=>name.endsWith('.png'));
 for(const name of pngs){const bytes=readFileSync(`src-tauri/icons/${name}`);assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.equal(bytes.readUInt32BE(16),bytes.readUInt32BE(20));}
 const ico=readFileSync('src-tauri/icons/icon.ico');assert.equal(ico.readUInt16LE(2),1);assert.ok(ico.readUInt16LE(4)>=4);
 const icns=readFileSync('src-tauri/icons/icon.icns');assert.equal(icns.subarray(0,4).toString(),'icns');assert.equal(icns.readUInt32BE(4),icns.length);
 const config=JSON.parse(readFileSync('src-tauri/tauri.conf.json','utf8'));for(const name of config.bundle.icon)assert.ok(readFileSync(`src-tauri/${name}`).length);
 assert.ok(readFileSync('index.html','utf8').includes('/src-tauri/icons/32x32.png'));
 assert.ok(readFileSync('src/App.tsx','utf8').includes('../src-tauri/icons/128x128.png'));
 assert.equal(createHash('sha256').update(source).digest('hex'),'1fd05462c175b1bbe204de0a6c045d77dc653d3f5e01999d4cc8037cc9d08aed');
});
