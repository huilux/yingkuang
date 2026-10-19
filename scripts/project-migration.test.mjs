import test from 'node:test';
import assert from 'node:assert/strict';
import {matchRelocationPaths,resolveProjectLocations,validateRelocationDimensions,projectDependencies} from '../src/project-migration.ts';
import {createPhotoProject} from '../src/project-files.ts';
import {createDefaultDocument} from '../src/editor-model.ts';
test('portable paths resolve against moved project folder and preserve every record',()=>{
 const path='photos/00001.jpg',document=createDefaultDocument(),project=createPhotoProject({paths:[path],activePath:path,checkedPaths:[path],documentsByPath:{[path]:document},cropsByPath:{[path]:{x:0,y:0,width:1,height:1}},overridesByPath:{[path]:{camera:'manual'}}},[],'Trip','trip');
 const result=resolveProjectLocations(project,'D:\\Moved\\Trip\\project.yingkuang.json');
 assert.deepEqual(result.session.paths,['D:/Moved/Trip/photos/00001.jpg']);assert.equal(result.session.activePath,result.session.paths[0]);assert.equal(result.session.overridesByPath[result.session.paths[0]].camera,'manual');assert.deepEqual(result.session.documentsByPath[result.session.paths[0]],document);assert.deepEqual(project.session.paths,[path]);
 for(const path of ['../outside.jpg','photos/../a.jpg','C:relative.jpg'])assert.throws(()=>resolveProjectLocations({...project,session:{paths:[path]}},'/project/project.yingkuang.json'));
});
test('directory matching uses longest exact suffix, rejects ambiguity and many-to-one',()=>{
 assert.deepEqual(matchRelocationPaths(['/old/trip/a.jpg','/old/trip/b.jpg'],['/new/trip/a.jpg','/new/other/a.jpg','/new/trip/b.jpg']),{matches:[{oldPath:'/old/trip/a.jpg',newPath:'/new/trip/a.jpg'},{oldPath:'/old/trip/b.jpg',newPath:'/new/trip/b.jpg'}],unresolved:[]});
 assert.equal(matchRelocationPaths(['/old/a.jpg'],['/x/a.jpg','/y/a.jpg']).matches.length,0);
 assert.equal(matchRelocationPaths(['/x/a.jpg','/y/a.jpg'],['/new/a.jpg']).matches.length,0);
 assert.equal(matchRelocationPaths(['/old/a.jpg'],['/new/a.jpg'],['/new/a.jpg']).matches.length,0);
 assert.equal(matchRelocationPaths(['C:\\Old\\a.jpg'],['D:\\New\\a.jpg']).matches.length,1);
});
test('dimensions must agree before a batch match is offered',()=>{
 const pairs=[{oldPath:'a',photo:{width:600,height:400}},{oldPath:'b',photo:{width:400,height:600}}];
 assert.deepEqual(validateRelocationDimensions({paths:['a','b'],dimensionsByPath:{a:{width:600,height:400},b:{width:600,height:400}}},pairs),[pairs[0]]);
});
test('dependency report includes hidden layers and profile variables, keeps metadata copyright independent',()=>{
 const doc=createDefaultDocument(),font='YingkuangFont'+'a'.repeat(64);doc.layers=[{...doc.layers[0],fontFamily:font,source:'custom',visible:false,customValue:'{profileCopyright}',textOptions:{variables:true}},{...doc.layers[0],source:'copyright'}];
 const result=projectDependencies([doc,doc],[font],{name:'',copyright:'mine'},3);
 assert.deepEqual(result,{missingOriginals:3,customFonts:[{family:font,available:true}],personalFields:[{source:'profileCopyright',available:true}]});
});
