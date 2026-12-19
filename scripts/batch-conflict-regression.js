// One offscreen photograph has a longer lens name. Both inputs fit, but
// moving only the equipment group would put it over the focal length.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const { React, createRoot } = await t.testReact();
  const { builtInTemplates, calculateGeometry } = await import("/src/editor-model.ts");
  const { releaseLayoutRules } = await import("/src/document-layout.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const { prepareExportDocument } = await import("/src/browser-export-text.ts");
  const { ensureFontsLoaded } = await import("/src/font-library.ts");
  const template = builtInTemplates().find(t => t.id === "curated-film-quartz-date");
  const original = template.layouts.landscape;
  const metadata = { make: "SONY", camera: "SONY ILCE-7M4", model: "ILCE-7M4",
    lens: "FE 50mm F1.4 GM", iso:"ISO200", aperture:"f/2.8", focalLength:"50mm",
    shutter:"1/250s", capturedAt:"2026:12:19 12:01:05", exposureBias:"-1.33EV" };
  const photos = Array.from({length: 101}, (_,i) => {
    const path = "shoot-"+i+".jpg";
    return { id: path, path, fileName: path, thumbnailDataUrl:"/demo.jpg", width:6000, height:4000, metadata };
  });
  const source = photos[0], last = photos.at(-1);
  Object.assign(last,{width:3000,height:2700,metadata:{ ...metadata,
    camera:"OM System OM-1 Mark II",make:"OM Digital Solutions",model:"OM-1 Mark II",
    lens:"M.Zuiko Digital ED 150-400mm F4.5 TC1.25x IS PRO", focalLength:"500mm",aperture:"f/5.6",
    iso:"ISO102400",shutter:"1/32000s" }});
  await ensureFontsLoaded(original.layers.map(layer => layer.fontFamily));
  const moved = structuredClone(original);
  const rendered = resolveBrowserLayout(moved,source);
  const patches = rendered.layers.filter(l=>l.groupId==="gear-group").map(l=>({id:l.id,patch:{x:l.x+.1}}));
  releaseLayoutRules(moved,patches,calculateGeometry(source,moved),rendered,doc=>resolveBrowserLayout(doc,source));
  for (const {id,patch} of patches) Object.assign(moved.layers.find(l=>l.id===id),patch);
  prepareExportDocument(original,last);
  prepareExportDocument(moved,source);
  const key="yingkuang-session-v2", saved=localStorage.getItem(key);
  const paths=photos.map(p=>p.path);
  localStorage.setItem(key, JSON.stringify({paths,checkedPaths:paths,activePath:source.path,
    documentsByPath:Object.fromEntries(paths.map((p,i)=>[p,i===0?moved:original])),
    templateIdsByPath:Object.fromEntries(paths.map(p=>[p,template.id]))}));
  mockIPC((cmd,args)=>{
    if(cmd==="inspect_images_resilient")return {items:args.paths.map(p=>photos.find(t=>t.path===p)),failures:[]};
    if(cmd==="load_editor_photo")return "/demo.jpg";
    if(cmd==="list_fonts")return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  const host=document.createElement("div");
  document.body.append(host);
  const root=createRoot(host);
  const q=s=>host.querySelector(s),snapshot=()=>JSON.parse(localStorage.getItem(key)).documentsByPath;
  const click=async s=>{q(s).click();await t.frame();};
  try {
    const {default:App}=await import("/src/App.tsx?conflict="+Date.now());
    root.render(React.createElement(App));
    await t.waitFor(()=>q('[aria-label="项目管理"]:enabled')&&q(".library-batch-button"),"Restore failed",15000);
    await click("#tab-watermark");
    await click('[aria-label="选择图层 镜头"]');
    await click(".library-batch-button");
    await click('[aria-label="位置与排列"]');
    await click('[aria-label^="仅复制选中的"]');
    const primary=".batch-sync-dialog footer .primary:enabled";
    await t.waitFor(()=>q(primary),"No safe targets",12000);
    const review=q(".batch-review").innerText;
    t.assert(review.includes(last.fileName)&&review.includes("重叠")&&review.includes("镜头")&&review.includes("焦距"),
      "Batch review missed an offscreen collision: "+review);
    t.assert(q(primary).textContent.includes("99"),"Confirmation did not disclose safe target count");
    const before=JSON.stringify(snapshot());
    await click(primary);
    await t.waitFor(()=>!q(".batch-sync-dialog")&&before!==JSON.stringify(snapshot()),"Nothing applied");
    const after=snapshot();
    t.assert(JSON.stringify(after[last.path])===JSON.stringify(original),"Conflicting target changed");
    for (const p of photos) prepareExportDocument(after[p.path],p);
    await click('[aria-label="撤销"]');
    await t.waitFor(()=>JSON.stringify(snapshot())===before,"Undo lost a target");
    await click('[aria-label="重做"]');
    await t.waitFor(()=>JSON.stringify(snapshot())===JSON.stringify(after),"Redo changed the reviewed selection");
    return {safe:99,conflicts:1,undoRedo:true};
  } finally {
    root.unmount();host.remove();clearMocks();
    if(saved===null)localStorage.removeItem(key);else localStorage.setItem(key,saved);
  }
})();
