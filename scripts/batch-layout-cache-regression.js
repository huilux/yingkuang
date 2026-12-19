(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const {builtInTemplates} = await import("/src/editor-model.ts");
  const {ensureFontsLoaded, builtinFonts, fontMetricsRevision} = await import("/src/font-library.ts");
  const {resolveBrowserLayout} = await import("/src/browser-layout.ts");
  const {resolveDocumentLayout} = await import("/src/document-layout.ts");
  const {layoutWatermarkText} = await import("/src/watermark-text.ts");
  const {createLayoutCache} = await import("/src/layout-cache.ts");
  const {planBatch, planBatchAsync} = await import("/src/batch-plan.ts");
  const {defaultBatchSyncOptions} = await import("/src/batch-sync.ts");
  await ensureFontsLoaded(builtinFonts.map(f=>f.value));
  await document.fonts.ready;
  const reference=(doc,photo)=>resolveDocumentLayout(doc,photo,layoutWatermarkText);
  const cache=createLayoutCache(resolveBrowserLayout,fontMetricsRevision);
  const templates=builtInTemplates();
  let layouts=0, checks=0, changes=0;
  const base={
    camera:"SONY ILCE-7M4",make:"SONY",model:"ILCE-7M4",lens:"FE 50mm F1.4 GM",iso:"ISO200",
    capturedAt:"2026:12:19 13:28:39",focalLength:"50mm",aperture:"f/2.8",shutter:"1/250s",exposureBias:"-0.3 EV",
  };
  const variants=[
    {metadata:base},
    {metadata:{iso:"ISO25600"}},
    {metadata:base,overrides:{iso:"ISO102400",camera:"OM SYSTEM OM-1 Mark II",make:"OM Digital Solutions",shutter:"1/32000s"}},
    {metadata:base,crop:{x:.1,y:0,width:.75,height:.88,rotation:90},profile:{name:"沈雨",copyright:"影集"}},
    {metadata:{...base,capturedAt:"2026:12:19 14:00:00"},sourceRevision:"replacement"},
  ];
  const equal=(a,b,id)=>t.assert(JSON.stringify(a)===JSON.stringify(b),"Cached layout differs from a full calculation for "+id);
  for(const template of templates) {
    for(const [orientation,doc] of Object.entries(template.layouts)) {
      if(!doc)continue;
      layouts++;
      const name=template.id+"-"+orientation;
      const [width,height]=orientation==="portrait"?[1280,1920]:[1920,1280];
      const photos=variants.map((info,i)=>({
        ...info,width,height,id:String(i),path:"/"+i+".jpg",fileName:"冬日 "+i+".jpg",
        thumbnailDataUrl:"/demo.jpg",sourceRevision:info.sourceRevision??"original",
      }));
      const rawDocuments={}, documents={}, ids={};
      for(const photo of photos) {
        const authored=structuredClone(doc);
        if(photo.id==="2"&&authored.layers[0])authored.layers[0].locked=true;
        rawDocuments[photo.id]=authored;
        ids[photo.id]=template.id;
        const full=reference(authored,photo);
        equal(cache.prepare(authored,photo).document,full,name+"-"+photo.id);
        equal(cache.project(structuredClone(authored),{...photo}),full,name+"-fresh-object-"+photo.id);
        documents[photo.id]=full;
        checks+=2;
      }
      const edited=structuredClone(doc);
      const group=edited.layers.find(l=>l.groupId)?.groupId;
      const selected=group?edited.layers.filter(l=>l.groupId===group):edited.layers.slice(0,1);
      for(const l of selected)l.y+=l.y>.5?-.001:.001;
      const operation={kind:"custom",source:photos[0],document:edited,options:{...defaultBatchSyncOptions(),position:true,layerIds:selected.map(l=>l.id)}};
      const targets={photos:photos.slice(1),documents,rawDocuments,templates:ids};
      const full=planBatch({...targets,resolve:reference},operation);
      const asyncPlan=await planBatchAsync({...targets,resolve:cache.project,prepare:cache.prepare},operation,{signal:new AbortController().signal});
      equal(asyncPlan,full,name+"-batch");
      for(const item of asyncPlan.changes) {
        equal(cache.prepare(item.document,item.photo).document,reference(item.document,item.photo),name+"-applied-"+item.photo.id);
        changes++;
      }
      equal(doc,rawDocuments["0"],name+"-source");
    }
    if(layouts%12===0)await t.frame();
  }
  t.assert(checks>0&&changes>0,"No projections exercised");
  return {templates:templates.length,layouts,checks,changes};
})();
