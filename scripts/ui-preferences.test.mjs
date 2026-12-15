import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultUiPreferences,parseUiPreferences} from '../src/ui-preferences.ts';
test('interface settings validate bounded widths, explicit scales and visibility while dropping unrelated data',()=>{
 const defaults=defaultUiPreferences();assert.deepEqual(parseUiPreferences(null),defaults);
 for(const libraryWidth of [180,220,264,360])assert.equal(parseUiPreferences(JSON.stringify({...defaults,libraryWidth})).libraryWidth,libraryWidth);
 assert.deepEqual(parseUiPreferences(JSON.stringify({...defaults,textScale:1.3,libraryVisible:false,privateData:'omit'})),{...defaults,textScale:1.3,libraryVisible:false});
 for(const patch of [{version:2},{textScale:5},{libraryWidth:100},{inspectorWidth:421},{libraryVisible:'false'},{inspectorVisible:null}])assert.throws(()=>parseUiPreferences(JSON.stringify({...defaults,...patch})));
 assert.throws(()=>parseUiPreferences('{broken'));
});

test('frame section preferences preserve old settings and reject invalid section names',()=>{
 const base=defaultUiPreferences();
 assert.deepEqual(parseUiPreferences(JSON.stringify({...base,collapsedFrameSections:['spacing','spacing']})).collapsedFrameSections,['spacing']);
 for(const collapsedFrameSections of ['spacing',[null],['unknown']])assert.throws(()=>parseUiPreferences(JSON.stringify({...base,collapsedFrameSections})));
});

test('missing motion preferences inherit smooth without changing v1 preferences',()=>{
  const {motion:defaultMotion,...v1}=defaultUiPreferences();
  assert.equal(defaultMotion,'smooth');
  assert.deepEqual(parseUiPreferences(JSON.stringify(v1)),defaultUiPreferences());
  for(const motion of ['smooth','quiet','off'])
    assert.deepEqual(parseUiPreferences(JSON.stringify({...v1,motion})),{...v1,motion});
  for(const motion of [true,null,'fast',1])
    assert.throws(()=>parseUiPreferences(JSON.stringify({...v1,motion})));
});

test('filmstrip layout round trips and old workspaces retain canvas width', () => {
  const { filmstripLayout, ...old } = defaultUiPreferences();
  assert.equal(filmstripLayout, 'canvas');
  assert.equal(parseUiPreferences(JSON.stringify(old)).filmstripLayout, 'canvas');
  for (const layout of ['canvas', 'left', 'right', 'full']) {
    const value = { ...old, filmstripLayout: layout, filmstripHeight: 108 };
    assert.deepEqual(parseUiPreferences(JSON.stringify(value)), value);
  }
  for (const invalid of [false, 0, null, 'auto', ['full']]) {
    assert.throws(() => parseUiPreferences(JSON.stringify({ ...old, filmstripLayout: invalid })));
  }
});
