import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('./ui-checks.json',import.meta.url),'utf8'));
test('every standalone UI regression has exactly one CI suite; generated parity fixtures stay separate',()=>{
 const expected=readdirSync(new URL('./',import.meta.url)).filter(name=>name.endsWith('-regression.js')&&name!=='render-parity-regression.js').sort();
 const actual=[...registry.core,...registry.extended];assert.equal(new Set(actual).size,actual.length);
 assert.deepEqual([...actual].sort(),expected);assert.ok(registry.core.includes('close-protection-regression.js'));assert.ok(registry.core.includes('workspace-performance-regression.js'));
 assert.equal(registry.extended.at(-1),'theme-layout-regression.js','The destructive empty-state check must run last');
});
