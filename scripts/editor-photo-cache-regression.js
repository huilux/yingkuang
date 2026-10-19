(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const {useEditorPhoto,releaseBrowserPhotos}=await import('/src/use-editor-photo.ts');
 releaseBrowserPhotos();let requests=0,resolvePhoto;const fixture=document.createElement('canvas');fixture.width=800;fixture.height=600;const source=fixture.toDataURL();
 mockIPC(command=>{if(command==='load_editor_photo'){requests++;return new Promise(resolve=>{resolvePhoto=()=>resolve(source);});}});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),seen={};
 function Probe({name,photo}){seen[name]=useEditorPhoto(photo);return null;}
 const photo={id:'shared-editor',path:'/shared.jpg',thumbnailDataUrl:'/demo.jpg',width:800,height:600};
 try{
  root.render(React.createElement(React.Fragment,null,...['editor','result'].map(name=>React.createElement(Probe,{key:name,name,photo}))));
  await t.waitFor(()=>requests>0,'Photo was not requested');await t.frame();
  t.assert(requests===1,`Editor and result preview decoded the same photo ${requests} times`);
  resolvePhoto();await t.waitFor(()=>seen.editor?.image?.width===800&&seen.result?.image?.width===800,'Shared photo did not reach both consumers');
  t.assert(seen.editor.image===seen.result.image,'Consumers did not share the decoded image');
  root.render(null);await t.frame();root.render(React.createElement(Probe,{name:'reopen',photo}));
  await t.waitFor(()=>seen.reopen?.image?.width===800&&!seen.reopen.loading,'Cached image did not reopen');t.assert(requests===1,'Reopening decoded unchanged photo again');
  return {simultaneousConsumersShared:true,reopenUsesCache:true};
 }finally{root.unmount();host.remove();releaseBrowserPhotos();clearMocks();}
})();
