// The composition must never paint editor-only missing-value hints.
(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const resource = name => performance.getEntriesByType('resource').find(e => e.name.includes(`/deps/${name}.js?`)).name;
  const {default: React} = await import(resource('react'));
  const {default: {createRoot}} = await import(resource('react-dom_client'));
  const {EditorWorkspace} = await import('/src/EditorWorkspace.tsx');
  const {EditorCanvas} = await import('/src/EditorCanvas.tsx');
  const {createDefaultDocument} = await import('/src/editor-model.ts');
  const design = createDefaultDocument(), base = design.layers[0];
  delete design.distributions; delete design.alignments;
  design.layers = [
    {...base,id:'missing',source:'lens',name:'镜头',region:'canvas',x:.5,y:.3},
    {...base,id:'graphic',source:'shape',name:'装饰线',region:'canvas',visible:true},
    {...base,id:'literal',source:'custom',customValue:'未读取到是用户文字',region:'canvas',x:.5,y:.7,opacity:1},
  ];
  const photo = {id:'missing-fixture',path:'',fileName:'missing.png',width:600,height:400,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  const host = document.createElement('div'); host.style.cssText='position:fixed;inset:0;z-index:2500'; document.body.append(host);
  const root = createRoot(host);
  const editorRef=React.createRef();
  const render = readOnly => root.render(React.createElement(readOnly ? EditorCanvas : EditorWorkspace,
    {photo,document:design,editorRef,selectedLayerIds:[],snapEnabled:false,onZoomChange(){},onSelectionChange(){},onLayersCommit(){},...(readOnly?{readOnly:true}:{onRenderStrip:controls=>controls})}));
  try {
    render(false); let ctx=await t.context(host);
    await t.waitFor(()=>ctx.world.findOne('#literal'),'Text nodes missing');
    t.assert(ctx.world.findOne('#missing').findOne('Text').text()==='', 'Missing metadata painted a placeholder');
    t.assert(ctx.world.findOne('#literal').findOne('Text').opacity()===1, 'A user caption beginning with the old hint was dimmed');
    t.assert(host.querySelector('.canvas-metadata-status')?.textContent.includes('镜头'),'Missing metadata is not explained outside the image');
    t.assert(!host.querySelector('.canvas-metadata-status').textContent.includes('装饰线'),'Graphic layer reported as missing EXIF');
    t.assert(!ctx.viewport.contains(host.querySelector('.canvas-metadata-status')),'Missing value notice covers the photo');
    render(true);
    await t.waitFor(()=>host.querySelector('.result-preview-canvas canvas'),'Read-only proof did not mount');
    ctx=await t.context(host);
    t.assert(!host.querySelector('.canvas-metadata-status'),'Read-only result preview still shows editor diagnostics');
    t.assert(ctx.world.findOne('#missing').findOne('Text').width()===0,'Missing value still occupies text width');
    return {missingPixelsOmitted:true,editorHintOutsideComposition:true,resultPreviewHasNoHint:true,literalCaptionUnmodified:true};
  } finally {root.unmount();host.remove();}
})();
