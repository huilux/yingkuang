export async function pngSignatureParity(fixtures) {
  const t=await import('/scripts/konva-test-utils.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {EditorCanvas}=await import('/src/EditorCanvas.tsx');
  const {TemplatePreview}=await import('/src/TemplatePreview.tsx');
  const {createDefaultDocument,nextLayer}=await import('/src/editor-model.ts');
  const photoCanvas=document.createElement('canvas');photoCanvas.width=600;photoCanvas.height=400;photoCanvas.getContext('2d').fillRect(0,0,600,400);
  const photo={id:'signature-parity',path:'',fileName:'parity.png',width:600,height:400,megapixels:.24,metadata:{},thumbnailDataUrl:photoCanvas.toDataURL(),profile:{name:'Test',copyright:'Test',signatureDataUrl:fixtures.png_signature_source}};
  function pixels(source) {const canvas=document.createElement('canvas');canvas.width=600;canvas.height=400;const c=canvas.getContext('2d');c.fillRect(0,0,600,400);c.drawImage(source,0,0,600,400);return c.getImageData(0,0,600,400).data;}
  function bounds(p) {let left=600,right=-1,top=400,bottom=-1;for(let y=0;y<400;y++)for(let x=0;x<600;x++)if(p[(y*600+x)*4+2]>16){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}if(right<left)throw Error('Signature missing from rendering');return {left,right,top,bottom};}
  const results=[];
  for(const rotation of [-90,0,90]) {
    const documentModel=createDefaultDocument();Object.assign(documentModel.frame,{type:'solid',color:'#000000',paddingX:0,paddingY:0,radius:0,shadow:0});
    for(const region of Object.values(documentModel.regions)){region.enabled=false;region.extra=0;}
    delete documentModel.distributions;delete documentModel.alignments;
    documentModel.layers=[{...nextLayer('signatureImage',0),id:'png-signature',fontSize:50,region:'canvas',x:.5,y:.5,opacity:.65,rotation}];
    const host=document.createElement('div');host.style.cssText='position:fixed;left:-10000px;top:0;width:600px;height:400px;display:grid;grid-template-rows:minmax(0,1fr)';window.document.body.append(host);
    const cardHost=document.createElement('div');window.document.body.append(cardHost);
    const root=createRoot(host),cardRoot=createRoot(cardHost),noop=()=>{};
    try {
      root.render(React.createElement(EditorCanvas,{photo,document:documentModel,selectedLayerIds:[],snapEnabled:false,onZoomChange:noop,onSelectionChange:noop,onLayersCommit:noop,readOnly:true,imageOnly:true}));
      cardRoot.render(React.createElement(TemplatePreview,{photo,template:{id:'png-parity',name:'PNG',cover:photo.thumbnailDataUrl,layouts:{landscape:documentModel}}}));
      const ctx=await t.context(host);
      await t.waitFor(()=>cardHost.querySelector('img')?.complete,'PNG template preview did not load');
      await t.waitFor(()=>{try{return pixels(ctx.stage.toCanvas({pixelRatio:1}))[(200*600+300)*4+2]>40;}catch{return false;}},'PNG signature missing from actual EditorCanvas').catch(error=>{throw Error(String(error)+' '+JSON.stringify({stage:ctx.stage.size(),world:ctx.world.getAttrs(),shape:ctx.world.findOne('#png-signature')?.findOne('Text')?.getAttrs(),viewport:{width:ctx.viewport.clientWidth,height:ctx.viewport.clientHeight},host:{width:host.clientWidth,height:host.clientHeight}}));});
      const native=new Image();native.src=fixtures[`png_signature_${rotation}`];await native.decode();
      const exported=bounds(pixels(native)),canvas=bounds(pixels(ctx.stage.toCanvas({pixelRatio:1}))),thumbnail=bounds(pixels(cardHost.querySelector('img')));
      for(const [label,actual] of [['canvas',canvas],['thumbnail',thumbnail]])for(const key of Object.keys(exported))t.near(actual[key],exported[key],`PNG ${label} vs Rust ${rotation} ${key}`,3);
      results.push({rotation,canvas,thumbnail,export:exported});
    } finally {root.unmount();cardRoot.unmount();host.remove();cardHost.remove();}
  }
  return results;
}
