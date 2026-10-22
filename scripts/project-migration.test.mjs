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
 assert.deepEqual(result,{missingOriginals:3,customFonts:[{family:font,label:font,available:true}],personalFields:[{source:'profileCopyright',available:true}]});
});

test('large portable projects remap all paths atomically with one deep copy',async()=>{
 const {relocateSessionPaths}=await import('../src/session-storage.ts');
 const paths=Array.from({length:1000},(_,i)=>`photos/${i}.jpg`),document=createDefaultDocument();
 const source={paths,activePath:paths[800],checkedPaths:[paths[10],paths[800]],documentsByPath:Object.fromEntries(paths.map(path=>[path,document])),overridesByPath:{[paths[800]]:{camera:'Saved'}},templateSnapshotByPath:{[paths[800]]:'snapshot'},templateSnapshots:{snapshot:{name:'test'}}};
 const original=structuredClone;let clones=0;globalThis.structuredClone=(...args)=>{clones++;return original(...args);};
 let result;try{result=relocateSessionPaths(source,paths.map(path=>({oldPath:path,newPath:`/moved/${path}`})));}finally{globalThis.structuredClone=original;}
 assert.equal(clones,1);assert.equal(result.paths.length,1000);assert.equal(result.activePath,'/moved/photos/800.jpg');assert.equal(result.overridesByPath[result.activePath].camera,'Saved');assert.equal(result.templateSnapshotByPath[result.activePath],'snapshot');assert.deepEqual(source.paths,paths);
 assert.throws(()=>relocateSessionPaths(source,[{oldPath:paths[0],newPath:paths[1]}]));
 const swapped=relocateSessionPaths({paths:['a','b'],overridesByPath:{a:{iso:'A'},b:{iso:'B'}}},[{oldPath:'a',newPath:'b'},{oldPath:'b',newPath:'a'}]);assert.equal(swapped.overridesByPath.a.iso,'B');assert.equal(swapped.overridesByPath.b.iso,'A');
});
test('directory suffix matching scales to ten thousand originals without pairwise scans',()=>{
 const missing=Array.from({length:10000},(_,i)=>`/old/trip/${i}.jpg`),candidates=missing.map(path=>path.replace('/old/','/new/'));const started=performance.now();
 const result=matchRelocationPaths(missing,candidates);assert.equal(result.matches.length,10000);assert.equal(result.unresolved.length,0);assert.ok(performance.now()-started<3000,'Ten-thousand-file matching exceeded its generous CPU budget');
});

test('portable nested folders keep the original filename for text variables',async()=>{
 const {resolveLayerText}=await import('../src/editor-model.ts');const path='photos/00001/Original.JPG';
 const project=createPhotoProject({paths:[path],documentsByPath:{[path]:createDefaultDocument()}},[],'Names','names');
 const moved=resolveProjectLocations(project,'/moved/project.yingkuang.json');const photo={width:600,height:400,fileName:moved.session.paths[0].split('/').at(-1),metadata:{}};
 assert.equal(photo.fileName,'Original.JPG');assert.equal(resolveLayerText({...createDefaultDocument().layers[0],source:'fileName'},photo),'Original.JPG');
});

test('dependency report follows the same variable parsing as rendered text',()=>{
 const doc=createDefaultDocument();
 doc.layers=[{...doc.layers[0],source:'custom',customValue:'{{profileName}} { profileCopyright | upper }',textOptions:{variables:true}}];
 assert.deepEqual(projectDependencies([doc],[],{name:'',copyright:'mine'},0).personalFields,[{source:'profileCopyright',available:true}]);
});

test('flat portable collisions retain original display filenames through save and relocation',async()=>{
 const {parseSession}=await import('../src/session-storage.ts');
 const path='photos/Original (2).JPG',fileNamesByPath={[path]:'Original.JPG'};
 const project=createPhotoProject({paths:[path],fileNamesByPath},[],'Trip','trip');
 assert.deepEqual(project.session.fileNamesByPath,fileNamesByPath);
 const moved=resolveProjectLocations(project,'/moved/project.yingkuang.json');
 assert.deepEqual(moved.session.fileNamesByPath,{'/moved/photos/Original (2).JPG':'Original.JPG'});
 assert.throws(()=>parseSession(JSON.stringify({paths:[path],fileNamesByPath:{[path]:'../invalid.jpg'}})),/文件名/);
});
