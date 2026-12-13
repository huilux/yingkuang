(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),{mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{createDefaultDocument}=await import('/src/editor-model.ts');
 const key='yingkuang-session-v2',saved=localStorage.getItem(key),doc=createDefaultDocument();delete doc.distributions;delete doc.alignments;doc.layers=[{...doc.layers[0],id:'migration',name:'迁移文字',source:'custom',customValue:'Saved caption',region:'canvas'}];
 const paths=['/old/trip/a.jpg','/old/trip/b.jpg','/old/trip/c.jpg'];
 const photo=path=>({id:path,path,fileName:path.split('/').pop(),width:600,height:path.endsWith('c.jpg')?600:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}});
 localStorage.setItem(key,JSON.stringify({paths,activePath:paths[0],checkedPaths:paths.slice(0,2),documentsByPath:Object.fromEntries(paths.map(path=>[path,doc])),overridesByPath:{[paths[0]]:{camera:'Manual'}},cropsByPath:{[paths[0]]:{x:.1,y:.1,width:.8,height:.8}},dimensionsByPath:Object.fromEntries(paths.map(path=>[path,{width:600,height:400}]))}));
 let portable,failPortable=false,chosenDirectory='/new';
 mockIPC((command,args)=>{
  if(command==='plugin:dialog|open')return chosenDirectory;
  if(command==='list_image_files')return paths.map(path=>path.replace('/old','/new'));
  if(command==='inspect_images_resilient')return {items:args.paths.filter(path=>!path.startsWith('/old')).map(photo),failures:args.paths.filter(path=>path.startsWith('/old')).map(path=>({path,reason:'Moved'}))};
  if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};
  if(command==='write_portable_project'){if(failPortable)throw Error('Disk full');portable=JSON.parse(args.content);return '/new/portable/project.yingkuang.json';}
 },{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text),session=()=>JSON.parse(localStorage.getItem(key));
 try{
  const {default:App}=await import(`/src/App.tsx?migration=${Date.now()}`),render=()=>root.render(React.createElement(App));render();await t.waitFor(()=>host.querySelector('.missing-photos')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Missing project not ready');
  host.querySelector('[aria-label="项目管理"]').click();await t.frame();t.assert(button('保存便携项目文件夹').disabled,'Portable project accepted missing originals');
  const before=JSON.stringify(session());button('按目录重新定位原图').click();await t.waitFor(()=>host.querySelector('.directory-relink'),'Directory matching missing');t.assert(host.querySelector('.directory-relink').textContent.includes('可恢复 2 张'),'Wrong dimensions accepted or matches lost');
  button('返回编辑').click();await t.frame();host.querySelector('[aria-label="项目管理"]').click();await t.frame();
  t.assert(!host.querySelector('.directory-relink'),'Closing the project manager retained a stale directory matching preview');
  t.assert(JSON.stringify(session())===before,'Closing directory preview changed saved paths');
  button('按目录重新定位原图').click();await t.waitFor(()=>host.querySelector('.directory-relink'),'Matching after reopen failed');
  button('取消目录重定位').click();await t.frame();t.assert(JSON.stringify(session())===before,'Cancel changed saved paths');
  button('按目录重新定位原图').click();await t.waitFor(()=>host.querySelector('.directory-relink'),'Second matching failed');button('确认恢复匹配照片').click();await t.waitFor(()=>session().paths.includes('/new/trip/a.jpg'),'Matched photos not restored');
  t.assert(session().paths.includes('/old/trip/c.jpg')&&!session().paths.includes('/new/trip/c.jpg'),'Mismatched dimensions replaced original');t.assert(session().overridesByPath['/new/trip/a.jpg'].camera==='Manual'&&session().cropsByPath['/new/trip/a.jpg'].x===.1&&session().checkedPaths.includes('/new/trip/b.jpg'),'Migration lost edits or check state');t.assert(session().documentsByPath['/new/trip/a.jpg'].layers[0].customValue==='Saved caption','Migration lost document');
  root.unmount();root=createRoot(host);const restored=session();restored.paths=restored.paths.filter(path=>!path.startsWith('/old'));localStorage.setItem(key,JSON.stringify(restored));render();await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Restored project not ready');
  host.querySelector('[aria-label="项目管理"]').click();await t.frame();t.change(host.querySelector('[aria-label="项目名称"]'),'迁移测试');await t.frame();button('保存便携项目文件夹').click();await t.waitFor(()=>portable&&host.querySelector('.project-dialog').textContent.includes('便携项目已保存'),'Portable save missing');t.assert(portable.session.paths.every(path=>path.startsWith('/new')),'Portable request lost originals');
  const snapshot=JSON.stringify(session());chosenDirectory=null;button('保存便携项目文件夹').click();await t.frame();await t.waitFor(()=>host.querySelector('.project-dialog').getAttribute('aria-busy')==='false','Cancelled portable chooser stayed busy');
  t.assert(!host.querySelector('.project-dialog [role="status"]'),'Cancelled portable chooser retained a stale success message');t.assert(JSON.stringify(session())===snapshot,'Cancelled portable chooser changed current work');
  chosenDirectory='/new';failPortable=true;button('保存便携项目文件夹').click();await t.waitFor(()=>host.querySelector('.project-dialog [role="alert"]')?.textContent.includes('Disk full'),'Portable write failure missing');t.assert(JSON.stringify(session())===snapshot,'Failed portable write changed current work');
  return {cancelPreservesPaths:true,dimensionMismatchHeld:true,restoresDocumentsCropOverridesChecks:true,portableCopyRequest:true,portableFailureSafe:true};
 }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
