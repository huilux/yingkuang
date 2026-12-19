(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 // Share the app's Vite module instances even after hot updates.
 const moduleUrl=path=>performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname===path)?.name ?? path;
 const {useEditorPhoto,releaseBrowserPhotos}=await import(moduleUrl('/src/use-editor-photo.ts'));
 releaseBrowserPhotos();let requests=0,resolvePhoto;const fixture=document.createElement('canvas');fixture.width=800;fixture.height=600;
 const pixels=fixture.getContext('2d');
 pixels.fillStyle='#ff0000';pixels.fillRect(0,0,400,600);
 pixels.fillStyle='#00ff00';pixels.fillRect(400,0,400,600);
 const source=fixture.toDataURL();
 mockIPC(command=>{if(command==='load_editor_photo'){requests++;return new Promise(resolve=>{resolvePhoto=(data=source)=>resolve(data);});}});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),seen={};
 const {usePreviewBackdrop}=await import(moduleUrl('/src/use-preview-backdrop.ts'));
 const {createDefaultDocument,calculateGeometry}=await import('/src/editor-model.ts');
 const design=createDefaultDocument();design.layers=[];delete design.distributions;delete design.alignments;
 const photo={id:'shared-editor',path:'/shared.jpg',sourceRevision:'first',thumbnailDataUrl:'/demo.jpg',width:800,height:600,metadata:{}};
 const geometry=calculateGeometry(photo,design);
 function Probe({name,photo}){
   const view=useEditorPhoto(photo);
   const backdrop=usePreviewBackdrop(photo,design.frame,geometry,view.image,!view.loading&&!view.error);
   seen[name]={...view,background:backdrop.image};
   return null;
 }
 try{
  root.render(React.createElement(React.Fragment,null,...['editor','result'].map(name=>React.createElement(Probe,{key:name,name,photo}))));
  await t.waitFor(()=>requests>0,'Photo was not requested');await t.frame();
  t.assert(requests===1,`Editor and result preview decoded the same photo ${requests} times`);
  await t.waitFor(()=>seen.editor?.background && seen.result?.background,'Missing thumbnail backdrop while the editor photo loads');
  t.assert(seen.editor.background===seen.result.background,'Two simultaneous views rendered duplicate thumbnail backgrounds');
  const thumbnail=seen.editor.background;
  resolvePhoto();await t.waitFor(()=>seen.editor?.image?.width===800&&seen.result?.image?.width===800,'Shared photo did not reach both consumers');
  t.assert(seen.editor.image===seen.result.image,'Consumers did not share the decoded image');
  await t.waitFor(()=>{
    const frame=seen.editor.background;
    if(!frame||frame===thumbnail)return false;
    const [r,g,b]=frame.getContext('2d').getImageData(5,Math.floor(frame.height/2),1,1).data;
    return r>120 && g<20 && b<20;
  },'The thumbnail remained in the blur after the editor photo loaded');
  await t.waitFor(()=>seen.editor.background===seen.result.background,'Two simultaneous views rendered duplicate full backgrounds');
  root.render(null);await t.frame();root.render(React.createElement(Probe,{name:'reopen',photo}));
  await t.waitFor(()=>seen.reopen?.image?.width===800&&!seen.reopen.loading,'Cached image did not reopen');t.assert(requests===1,'Reopening decoded unchanged photo again');
  // The thumbnail is a different image. A large trial must reuse the right
  // half of the editor bitmap, including when rotated before cropping.
  const {documentPreviewImage}=await import(moduleUrl('/src/TemplatePreview.tsx'));
  await t.waitFor(()=>seen.reopen.background,'Cached photo has no background');
  const renderCard=async target=>{
    const image=new Image();
    image.src=await documentPreviewImage(design,target,new AbortController().signal,360,true);
    await image.decode();
    pixels.drawImage(image,0,0,800,600);
    return pixels.getImageData(14,250,1,1).data;
  };
  const warmCard=await renderCard(photo),coldCard=await renderCard({...photo});
  t.assert(warmCard.every((v,i)=>Math.abs(v-coldCard[i])<=3),'A thumbnail card reused an unrelated full-resolution background');
  for(const crop of [{x:.5,y:0,width:.5,height:1},{rotation:90,x:0,y:.5,width:1,height:.5}]) {
    const image=new Image();
    image.src=await documentPreviewImage(design,{...photo,metadata:{},crop},new AbortController().signal,1200,true);
    await image.decode();
    pixels.drawImage(image,0,0,800,600);
    const [r,g,b]=pixels.getImageData(240,250,1,1).data;
    t.assert(g>240 && r<15 && b<15,`Large trial lost crop ${JSON.stringify(crop)} or cache: ${[r,g,b]}`);
    const [fr,fg,fb]=pixels.getImageData(14,300,1,1).data;
    t.assert(fg>120 && fr<20 && fb<20,`Blur used the discarded crop or thumbnail: ${[fr,fg,fb]}`);
  }
  t.assert(requests===1,'Template trial requested another decode');
  // Reload in place: an original may change without changing the lossy
  // thumbnail. The editor stays mounted because its photo ID did not change.
  const previous=seen.reopen.background;
  pixels.fillStyle='#0000ff';pixels.fillRect(0,0,800,600);
  pixels.clearRect(400,0,400,600);
  const replacement={...photo,sourceRevision:'second'};
  root.render(React.createElement(Probe,{name:'reopen',photo:replacement}));
  await t.waitFor(()=>requests===2,'Changed original was not decoded');
  t.assert(seen.reopen.background!==previous,'Previous revision flashed while the new original loaded');
  resolvePhoto(fixture.toDataURL());
  await t.waitFor(()=>seen.reopen.image && !seen.reopen.loading && seen.reopen.image!==seen.editor.image,
    'Changed original did not reach the foreground');
  await t.waitFor(()=>{
    const frame=seen.reopen.background;
    if(!frame || frame===previous)return false;
    const [r,g,b]=frame.getContext('2d').getImageData(5,Math.floor(frame.height/2),1,1).data;
    return b>120 && r<20 && g<20;
  },'Reloading the original kept the old blurred background',2000);
  // The layout proof can reuse decoded pixels without reading another file.
  // Disable the shadow so a transparent pixel shows the frame colour directly.
  const proof=new Image();
  const proofDesign={...design,frame:{...design.frame,shadow:0}};
  proof.src=await documentPreviewImage(proofDesign,replacement,new AbortController().signal,980);
  await proof.decode();
  pixels.drawImage(proof,0,0,800,600);
  const [r,g,b]=pixels.getImageData(650,250,1,1).data;
  t.assert(r>190 && g>190 && b>190 && requests===2,'Layout proof lost the transparent half or decoded another original');
  releaseBrowserPhotos();
  const {cachedEditorPhoto}=await import(moduleUrl('/src/use-editor-photo.ts'));
  const square=document.createElement('canvas');
  square.width=square.height=4096;
  const pixels4096=square.toDataURL('image/jpeg',.7);
  const pair=[0,1,2].map(i=>({...photo,id:'square-'+i,path:'/square-'+i+'.jpg',width:4096,height:4096}));
  const open=async index=>{
    const previousCount=requests;
    root.render(React.createElement(Probe,{name:'square'+index,photo:pair[index]}));
    await t.waitFor(()=>requests===previousCount+1,'Missing fresh square decode');
    resolvePhoto(pixels4096);
    await t.waitFor(()=>seen['square'+index]?.image?.width===4096,'Missing square editor pixels',5000);
  };
  await open(0);await open(1);
  t.assert(pair.slice(0,2).every(p=>cachedEditorPhoto(p)?.width===4096),'Two adjacent 4096px photos evicted each other');
  await open(2);
  t.assert(!cachedEditorPhoto(pair[0])&&cachedEditorPhoto(pair[1])&&cachedEditorPhoto(pair[2]),'Decoded square cache must stay bounded');
  return {simultaneousConsumersShared:true,reopenUsesCache:true,blurUpgraded:true,trialUsesCroppedEditorPixels:true,blurReloaded:true,transparentProof:true,squarePair:true};
 }finally{root.unmount();host.remove();releaseBrowserPhotos();clearMocks();}
})();
