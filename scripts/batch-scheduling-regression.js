(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const {React, createRoot} = await t.testReact();
  const {BatchSyncDialog} = await import("/src/BatchSyncDialog.tsx");
  const {BatchTemplateDialog} = await import("/src/BatchReview.tsx");
  const {builtInTemplates} = await import("/src/editor-model.ts");
  const template = builtInTemplates().find(t => t.id === "curated-minimal-classic-bar");
  const design = structuredClone(template.layouts.landscape);
  design.layers[0].fontSize += 5;
  // Keep enough work in the trial to observe the cooperative scheduler even
  // on the fastest CI runners while exercising the same large-batch path.
  const count = 5000;
  const photos = Array.from({length:count}, (_,i) => ({
    id: String(i), path: i+".jpg", fileName:i+".jpg", width:600, height:400, metadata:{},
    thumbnailDataUrl:"/demo.jpg",
  }));
  const original = template.layouts.landscape;
  const source = {...photos[0], id:"source"};
  const targets = {photos, documents:Object.fromEntries(photos.map(p=>[p.id,original])), templates:{}};
  // One varying field must not force reshaping every other label in the row.
  const {resolveBrowserLayout} = await import("/src/browser-layout.ts");
  const {resolveDocumentLayout} = await import("/src/document-layout.ts");
  const {layoutWatermarkText} = await import("/src/watermark-text.ts");
  const {ensureFontsLoaded} = await import("/src/font-library.ts");
  const row = structuredClone(original);
  row.layers = row.layers.filter(l=>["iso","aperture","shutter"].includes(l.id));
  delete row.alignments;
  row.distributions = [{axis:"x",layerIds:row.layers.map(l=>l.id),range:{reference:"photo",ratio:.8,anchor:.5,gap:10}}];
  const stable = "Stablemeasurement";
  Object.assign(row.layers[0],{source:"custom",customValue:stable,letterSpacing:0});
  Object.assign(row.layers[1],{source:"fileName"});
  await ensureFontsLoaded(row.layers.map(l=>l.fontFamily));
  const expected = photos.slice(0, 8).map(photo=>resolveDocumentLayout(row,photo,layoutWatermarkText));
  const measure = CanvasRenderingContext2D.prototype.measureText;
  let calls = 0;
  CanvasRenderingContext2D.prototype.measureText = function(text) {
    if(text===stable)calls++;
    return measure.call(this,text);
  };
  try {
    resolveBrowserLayout(row, photos[0]);
    const first = calls;
    for (let i=1;i<expected.length;i++) {
      const projected = resolveBrowserLayout(row,photos[i]);
      t.assert(JSON.stringify(projected)===JSON.stringify(expected[i]),"Layer reuse changed the projection");
    }
    t.assert(first>0&&calls===first,"Changing one value remeasured an independent stable label: "+first+" -> "+calls);
    row.layers[0].fontSize+=3;
    resolveBrowserLayout(row,photos[0]);
    t.assert(calls>first,"Resized text incorrectly reused old metrics");
  } finally {
    CanvasRenderingContext2D.prototype.measureText = measure;
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const query = s => host.querySelector(s);
  const apply = () => query("footer .primary");
  const cancel = () => query("footer .secondary");
  let applied = 0, closed = 0, submitted;
  const onApply = plan => { applied++; submitted = plan; };
  const onClose = () => { closed++; root.render(null); };
  const render = input => root.render(React.createElement(BatchSyncDialog, {
    source, design, targets: input, selectedIds: [], hidden: 0, templateId:template.id, onApply, onClose,
  }));
  try {
    render(targets);
    await t.waitFor(apply, "Large batch dialog did not open");
    t.assert(apply().disabled && !cancel().disabled, "First display already ran the full plan");
    await t.waitFor(()=>!apply().disabled,"Initial plan did not settle",10000);
    const toggle = () => query('[aria-label="字体与外观"]').click();
    toggle();
    await Promise.resolve();
    t.assert(apply().disabled, "A previous plan remained applicable during a new trial");
    apply().click();
    toggle();
    await t.waitFor(()=>!apply().disabled,"Returning to initial options did not settle");
    await t.frame();
    apply().click();
    t.assert(applied===1 && submitted.changes.length===0,"Stale options overwrote a later choice");
    toggle();
    await t.waitFor(()=>!apply().disabled,"Changed plan did not settle",10000);
    apply().click();
    t.assert(applied===2 && submitted.changes.length===count,"Not all reviewed rows were committed");
    const locked = structuredClone(original);
    locked.layers[0].locked=true;
    render({...targets,documents:{...targets.documents,0:locked}});
    await t.waitFor(()=>query(".batch-review-summary")?.innerText.includes(`将更新 ${count - 1} 张`),"Changed targets reused an obsolete plan");
    apply().click();
    t.assert(applied===3 && submitted.skipped===1 && submitted.changes[0].photo.id==="1","Skipped lock or lost order");
    root.render(React.createElement(BatchTemplateDialog,{targets,template,hidden:0,onApply,onClose}));
    await t.waitFor(()=>query(".batch-template-dialog"),"Template dialog missing");
    t.assert(apply().disabled && !cancel().disabled,"Cannot stop a large template trial");
    cancel().click();
    await t.waitFor(()=>!query(".batch-template-dialog"),"Template trial did not stop");
    await t.frame();
    t.assert(closed===1 && applied===3, "A cancelled trial was applied");
    return {count, changedTargets:true, abortedTemplate:true, latestOptionsOnly:true};
  } finally {
    root.unmount();
    host.remove();
  }
})();
