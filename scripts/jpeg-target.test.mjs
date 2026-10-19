import test from 'node:test';import assert from 'node:assert/strict';
import {jpegTargetIssue} from '../src/jpeg-target.ts';
import {parseExportPresets,presetSettings} from '../src/export-presets.ts';
import {parseSession} from '../src/session-storage.ts';
const settings={directory:'/out',format:'jpeg',quality:90,targetKb:500,minQuality:40,size:'original',longEdge:1200,noUpscale:false,metadata:'basic',includeGps:false,suffix:'-a',range:'all',collision:'number',pngCompression:'standard'};
test('JPEG target and minimum quality validate independently from normal JPEG export',()=>{
 assert.equal(jpegTargetIssue(settings),'');assert.equal(jpegTargetIssue({...settings,targetKb:undefined,minQuality:1000}),'');
 for(const patch of [{format:'png'},{targetKb:15},{targetKb:100001},{targetKb:500.5},{minQuality:0},{minQuality:91},{minQuality:40.1}])assert.ok(jpegTargetIssue({...settings,...patch}));
});
test('target settings persist in sessions and presets while malformed values stay recoverable',()=>{
 assert.equal(parseSession(JSON.stringify({paths:[],exportSettings:settings})).exportSettings.targetKb,500);
 assert.equal(parseExportPresets(JSON.stringify({version:1,presets:[{id:'small',name:'Small',settings:presetSettings(settings)}]}))[0].settings.minQuality,40);
 assert.throws(()=>parseExportPresets(JSON.stringify({version:1,presets:[{id:'bad',name:'Bad',settings:presetSettings({...settings,targetKb:1})}]})));
 assert.throws(()=>parseSession(JSON.stringify({paths:[],exportSettings:{targetKb:'small'}})));
});
