import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultUiPreferences,parseUiPreferences} from '../src/ui-preferences.ts';
test('interface settings validate bounded widths, explicit scales and visibility while dropping unrelated data',()=>{
 const defaults=defaultUiPreferences();assert.deepEqual(parseUiPreferences(null),defaults);
 assert.deepEqual(parseUiPreferences(JSON.stringify({...defaults,textScale:1.3,libraryVisible:false,privateData:'omit'})),{...defaults,textScale:1.3,libraryVisible:false});
 for(const patch of [{version:2},{textScale:5},{libraryWidth:100},{inspectorWidth:421},{libraryVisible:'false'},{inspectorVisible:null}])assert.throws(()=>parseUiPreferences(JSON.stringify({...defaults,...patch})));
 assert.throws(()=>parseUiPreferences('{broken'));
});
