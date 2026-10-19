import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTemplateOrganization,parseTemplateTags,browseTemplates,emptyTemplateBrowse,emptyTemplateOrganization} from '../src/template-organization.ts';
test('organization validates and deduplicates without changing signed template documents',()=>{
 const source={version:1,favorites:['a','a'],tags:{a:['Travel','travel',' 黑白 ']},unknown:'ignored'};
 assert.deepEqual(parseTemplateOrganization(JSON.stringify(source)),{version:1,favorites:['a'],tags:{a:['travel','黑白']}});
 assert.deepEqual(parseTemplateOrganization(null),emptyTemplateOrganization());
 for(const patch of [{version:2},{favorites:['constructor']},{tags:{a:['x'.repeat(25)]}},{tags:{a:Array(11).fill('x')}},{tags:[]},{favorites:[null]}])assert.throws(()=>parseTemplateOrganization(JSON.stringify({...source,...patch})));
 assert.throws(()=>parseTemplateOrganization('{broken'));
 assert.deepEqual(parseTemplateTags('Travel, travel，黑白'),['travel','黑白']);
});
test('name description and tag searches compose with favorite and exact tag filters',()=>{
 const templates=[{id:'a',name:'Travel ＡＢＣ',description:'Minimal frame'},{id:'b',name:'Portrait',description:'Travel portrait'}];
 const org={version:1,favorites:['a'],tags:{a:['黑白'],b:['人像']}};
 assert.deepEqual(browseTemplates(templates,org,{...emptyTemplateBrowse,query:'abc 黑白'}),[templates[0]]);
 assert.deepEqual(browseTemplates(templates,org,{...emptyTemplateBrowse,query:'travel',favoritesOnly:true}),[templates[0]]);
 assert.deepEqual(browseTemplates(templates,org,{...emptyTemplateBrowse,tag:'人像'}),[templates[1]]);
 assert.deepEqual(browseTemplates(templates,org,{...emptyTemplateBrowse,query:'minimal',tag:'人像'}),[]);
});
