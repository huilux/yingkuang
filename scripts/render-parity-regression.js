// Injected fixtures come from the actual Rust renderer, not copied JS formulas.
(async () => {
  const fixtures = __FIXTURES__;
  const libraryUrl=performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname==='/src/font-library.ts').name;
  const fontLibrary=await import(libraryUrl);
  const { rasterize } = await import('/src/use-preview-backdrop.ts');
  async function compare(name, geometry, frame, sample, maximum=1600) {
    const actual = await rasterize(fixtures.source, frame, geometry, new AbortController().signal,true,maximum);
    const ref = new Image(); ref.src = fixtures[name]; await ref.decode();
    const canvas = document.createElement('canvas'); canvas.width = actual.width; canvas.height = actual.height;
    const context = canvas.getContext('2d'); context.drawImage(ref, 0, 0, canvas.width, canvas.height);
    const a = actual.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const b = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0, max = 0, n = 0;
    for (let y = 0; y < canvas.height; y += 2) for (let x = 0; x < canvas.width; x += 2) {
      if (!sample(x, y)) continue;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(a[(y * canvas.width + x) * 4 + c] - b[(y * canvas.width + x) * 4 + c]);
        sum += d; max = Math.max(max, d); n++;
      }
    }
    const result = { name, meanDifference: sum / n, maxDifference: max, samples: n };
    // Allow small differences in resampling and SVG shadow edges.
    if (!n || sum / n > 3 || max > 12) throw Error(JSON.stringify(result));
    return result;
  }
  const {createDefaultDocument,calculateGeometry}=await import('/src/editor-model.ts');
  async function checkBlurredFrame(name, source, width, height) {
    const t = await import('/scripts/konva-test-utils.js');
    const moduleUrl = name => performance.getEntriesByType('resource').find(e => e.name.includes('/deps/' + name + '.js?')).name;
    const {default: React} = await import(moduleUrl('react'));
    const {default: {createRoot}} = await import(moduleUrl('react-dom_client'));
    const {EditorCanvas} = await import('/src/EditorCanvas.tsx');
    const photo = {id:name,path:'',fileName:name,width,height,thumbnailDataUrl:source,metadata:{}};
    const design = createDefaultDocument();
    Object.assign(design.frame, {type:'blur',color:'#ffffff',paddingX:4,paddingY:4,blur:40,brightness:55,radius:0,shadow:0});
    for (const [id,region] of Object.entries(design.regions)) {
      region.enabled = id === 'bottom';
      region.extra = id === 'bottom' ? 13 : 0;
    }
    design.layers = [];
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:2400';
    document.body.append(host);
    const root = createRoot(host);
    try {
      root.render(React.createElement(EditorCanvas, {
        photo,document:design,selectedLayerIds:[],snapEnabled:false,onZoomChange(){},onSelectionChange(){},onLayersCommit(){},
      }));
      const {stage} = await t.context(host);
      await t.waitFor(() => stage.findOne('.preview-backdrop') && stage.findOne('.preview-photo'), 'Blur image missing');
      const ref = new Image();
      ref.src = fixtures[name];
      await ref.decode();
      const canvas = document.createElement('canvas');
      canvas.width = ref.width;
      canvas.height = ref.height;
      const ctx = canvas.getContext('2d');
      function pixels(source) {
        ctx.drawImage(source, 0, 0, ref.width, ref.height);
        return ctx.getImageData(20, ref.height - 48, ref.width - 40, 32);
      }
      const reference = pixels(ref);
      function stats(source) {
        const actual = pixels(source);
        let max = 0, sum = 0, step = 0;
        const levels = new Set();
        for (let i = 0; i < actual.data.length; i += 4) {
          levels.add(actual.data[i]);
          for (let c = i; c < i + 3; c++) {
            const d = Math.abs(actual.data[c] - reference.data[c]);
            max = Math.max(max, d);
            sum += d;
            if ((i/4) % actual.width) step = Math.max(step, Math.abs(actual.data[c] - actual.data[c-4]));
          }
        }
        return {max, mean:sum/(actual.width*actual.height*3), step, levels:levels.size};
      }
      // Compare the actual composited canvas at the export scale. A low
      // average error alone can hide abrupt jumps between adjacent pixels.
      const scale = ref.width / calculateGeometry(photo,design).width;
      const layer = stage.findOne('.background-world').clone({x:0,y:0,scaleX:scale,scaleY:scale});
      const rendered = layer.toCanvas({width:ref.width,height:ref.height,pixelRatio:1});
      layer.destroy();
      return {exported:stats(ref), editor:stats(rendered)};
    } finally {
      root.unmount();
      host.remove();
    }
  }
  const darkFrame = await checkBlurredFrame('dark_frame', fixtures.dark_ramp, 600, 400);
  if (darkFrame.editor.max > 3 || darkFrame.editor.step > darkFrame.exported.step + 1)
    throw Error('Posterized dark frame: ' + JSON.stringify(darkFrame));
  const photoFrame = await checkBlurredFrame('photo_frame', '/demo.jpg', 1920, 1280);
  if (photoFrame.editor.mean > 2 || photoFrame.editor.max > 10)
    throw Error('Photo frame drift: ' + JSON.stringify(photoFrame));
  const fixedDocument=createDefaultDocument();Object.assign(fixedDocument.frame,{type:'solid',color:'#ffffff',paddingX:4,paddingY:4,canvasRatio:.8,radius:0,shadow:0});for(const [id,region]of Object.entries(fixedDocument.regions)){region.enabled=id==='bottom';region.extra=id==='bottom'?13:0;}
  const fixedCanvas=await compare('fixed_canvas',calculateGeometry({width:600,height:400},fixedDocument),fixedDocument.frame,(x,y)=>x>50&&x<180&&y>160&&y<300||x>270&&x<360&&y>160&&y<230,560);
  const common = { color: '#ffffff', blur: 32, brightness: 75, radius: 0, shadow: 0 };
  const background = await compare('background', { width: 680, height: 580, photo: { x: 40, y: 40, width: 600, height: 400 } },
    { ...common, type: 'blur' }, (x, y) => x >= 80 && x < 600 && y >= 480 && y < 560);
  const shadow = await compare('shadow', { width: 680, height: 580, photo: { x: 80, y: 80, width: 520, height: 360 } },
    { ...common, type: 'solid', radius: 12, shadow: 40 }, (x, y) => x >= 80 && x < 600 && y >= 444 && y < 480);
  const strongShadow = await compare('strong_shadow', { width: 680, height: 580, photo: { x: 80, y: 80, width: 520, height: 360 } },
    { ...common, type: 'solid', radius: 12, shadow: 100 }, (x, y) => x >= 80 && x < 600 && y >= 444 && y < 540);
  const scaled = await compare('scaled_background', { width: 680, height: 580, photo: { x: 40, y: 40, width: 600, height: 400 } },
    { ...common, type: 'blur' }, (x, y) => x >= 80 && x < 600 && y >= 480 && y < 560);
  async function textBounds({
    name, rotation = 0, family: fontFamily = 'Noto Sans SC, sans-serif',
    weight: fontWeight = 400, text: textValue = '映框　50mm f/2.8', size: fontSize = 32,
    canvasWidth = 600, threshold = 16, opacity = 1, expectedSize, ...options
  }) {
    const { ensureFontsLoaded, previewFontFamily } = fontLibrary;
    await ensureFontsLoaded([fontFamily]);
    await document.fonts.ready;
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;left:-10000px;top:-10000px;width:600px;height:400px';
    document.body.append(container);
    const stage = new window.Konva.Stage({ container, width: canvasWidth, height: 400 });
    const layer = new window.Konva.Layer();
    const {layoutWatermarkText,paintWatermarkText}=await import('/src/watermark-text.ts');
    const layout=layoutWatermarkText({fontFamily,fontSize,fontWeight,...options},textValue);
    if (expectedSize && Math.abs(layout.fontSize-expectedSize) > 0.001)
      throw Error(name+' applied a different font size from the native fixture');
    const node = new window.Konva.Text({ x: canvasWidth / 2, y: 200, text: textValue,
      fontFamily: previewFontFamily(fontFamily), fontSize, fontStyle: String(fontWeight), fill: '#000', rotation, opacity,
      width:layout.width,height:layout.height,sceneFunc:ctx=>paintWatermarkText(ctx,layout,'#000') });
    node.offset({ x: node.width() / 2, y: node.height() / 2 });
    layer.add(node); stage.add(layer); stage.draw();
    const preview = stage.toCanvas({ pixelRatio: 1 });
    const exported = new Image(); exported.src = fixtures[name]; await exported.decode();
    function alphaBounds(source,start=0,end=canvasWidth,opaque=false) {
      const canvas = document.createElement('canvas'); canvas.width = canvasWidth; canvas.height = 400;
      const context = canvas.getContext('2d'); context.drawImage(source, 0, 0);
      const pixels = context.getImageData(0, 0, canvasWidth, 400).data;
      let left = canvasWidth, top = 400, right = -1, bottom = -1;
      for (let y = 0; y < 400; y++) for (let x = Math.ceil(start); x < Math.floor(end); x++) {
        if (pixels[(y * canvasWidth + x) * 4 + (opaque ? 0 : 3)] <= threshold) continue;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
      if (right < left || bottom < top) throw Error(`Missing ink: ${name}`);
      return { left, top, right, bottom, width: right - left + 1, height: bottom - top + 1,
        centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
    }
    const result = { name, preview: alphaBounds(preview), export: alphaBounds(exported) };
    if (textValue === '名字 ming 123' && fontSize === 48) {
      // Exercise the real thumbnail component, including logical geometry,
      // downscaling and JPEG encoding, alongside the Konva and Rust painters.
      const resource = path => performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname===path).name;
      const {default:React}=await import(resource('/node_modules/.vite/deps/react.js'));
      const {default:{createRoot}}=await import(resource('/node_modules/.vite/deps/react-dom_client.js'));
      const {TemplatePreview}=await import('/src/TemplatePreview.tsx');
      const {createDefaultDocument}=await import('/src/editor-model.ts');
      const {waitFor}=await import('/scripts/konva-test-utils.js');
      const source=document.createElement('canvas');source.width=600;source.height=400;source.getContext('2d').fillRect(0,0,600,400);
      const photo={id:'parity-card',path:'',fileName:'fixture.png',width:600,height:400,megapixels:.24,thumbnailDataUrl:source.toDataURL(),metadata:{}};
      // Match the full-bleed black photo used by the mixed-font test. Frame
      // effects have separate pixel comparisons above and must not count as ink.
      const design=createDefaultDocument();
      Object.assign(design.frame,{type:'solid',color:'#ffffff',paddingX:0,paddingY:0,radius:0,shadow:0});
      for(const region of Object.values(design.regions)){region.enabled=false;region.extra=0;}
      delete design.distributions;delete design.alignments;
      design.layers=[{...design.layers[0],id:'signature',source:'custom',customValue:textValue,region:'canvas',x:.5,y:.5,fontFamily,fontWeight,fontSize:fontSize*2.5,rotation,color:'#fff',opacity,visible:true}];
      const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
      try{
        root.render(React.createElement(TemplatePreview,{template:{id:name,cover:photo.thumbnailDataUrl,layouts:{landscape:design}},photo}));
        await waitFor(()=>host.querySelector('img')?.complete,'Parity thumbnail missing');
        const card=document.createElement('canvas');card.width=600;card.height=400;
        card.getContext('2d').drawImage(host.querySelector('img'),0,0,600,400);
        result.thumbnail=alphaBounds(card,0,600,true);
        if(['left','top','right','bottom'].some(key=>Math.abs(result.thumbnail[key]-result.export[key])>3))throw Error(JSON.stringify(result));
      }finally{root.unmount();host.remove();}
    }
    if(textValue==='名字 ming 123' && rotation===0){
      const origin=300-layout.width/2;
      const prefix=value=>layoutWatermarkText({fontFamily,fontSize,fontWeight},value).width;
      const edges=[0,origin+prefix('名字 '),origin+prefix('名字 ming '),600];
      result.segmentCenters=edges.slice(0,-1).map((left,i)=>({preview:alphaBounds(preview,left,edges[i+1]).centerY,export:alphaBounds(exported,left,edges[i+1]).centerY}));
      if(result.segmentCenters.some(pair=>Math.abs(pair.preview-200)>1.5||Math.abs(pair.export-200)>1.5))throw Error(JSON.stringify(result));
    }
    if(name==='longcang_long') {
      const origin=canvasWidth/2-layout.width/2, edge=origin+layout.runs[1].x;
      result.segmentCenters=[alphaBounds(preview,origin,edge),alphaBounds(preview,edge,canvasWidth)].map(b=>b.centerY);
      result.exportSegmentCenters=[alphaBounds(exported,origin,edge),alphaBounds(exported,edge,canvasWidth)].map(b=>b.centerY);
      if([...result.segmentCenters,...result.exportSegmentCenters].some(y=>Math.abs(y-200)>1.5))throw Error(JSON.stringify(result));
    }
    stage.destroy(); container.remove();
    const widthError = Math.abs(result.preview.width - result.export.width);
    const heightError = Math.abs(result.preview.height - result.export.height);
    const centerError = Math.hypot(result.preview.centerX - result.export.centerX, result.preview.centerY - result.export.centerY);
    if (widthError > 4 || heightError > 4 || centerError > 3) throw Error(JSON.stringify({ ...result, widthError, heightError, centerError }));
    return result;
  }
  const multiline = [];
  for (const rotation of [-90, 0, 90]) {
    multiline.push(await textBounds({ name: `multiline_${rotation}`, rotation, family: 'Space Mono', text: 'Camera A\n名字 50mm\nISO100' }));
  }
  const text = await textBounds({ name: 'text' });
  const textRotated = await textBounds({ name: 'text_rotated', rotation: 90 });
  const interChinese = await textBounds({ name: 'inter_chinese', family: 'Inter, Noto Sans SC, sans-serif' });
  const systemMono = await textBounds({ name: 'system_mono', family: 'monospace' });
  const jetbrains = await textBounds({ name: 'jetbrains_mixed', family: 'JetBrains Mono, Noto Sans SC, monospace' });
  const interBold = await textBounds({ name: 'inter_bold', family: 'Inter, Noto Sans SC, sans-serif', weight: 700 });
  const serif = await textBounds({ name: 'serif_mixed', family: 'Cormorant Garamond, Noto Serif SC, serif', weight: 600 });
  const song = await textBounds({ name: 'song_mixed', family: 'Noto Serif SC, serif', weight: 500 });
  const condensed = await textBounds({ name: 'condensed_mixed', family: 'Roboto Condensed, Noto Sans SC, sans-serif', weight: 600 });
  const { importFont } = fontLibrary;
  const fontBytes = await (await fetch('/fonts/spacemono/SpaceMono-Regular.ttf')).arrayBuffer();
  const imported = await importFont(new File([fontBytes], 'SpaceMono.ttf'));
  const importedText = await textBounds({ name: 'imported_mixed', family: imported.value });
  const signatures=[];
  const samples = (await import('/scripts/fixtures/handwriting.json')).default;
  for (const item of samples) {
    const result = await textBounds(item);
    const limit = item.textOptions?.maxWidth;
    if (limit && result.export.width > limit*10+1) throw Error(item.name+' exceeds its width in native output');
    signatures.push(result);
  }
  const edgeCases=[];
  const {pngSignatureParity}=await import('/scripts/png-signature-parity.js');
  const pngComponentParity=await pngSignatureParity(fixtures);
  const pngSignatures=[];
  for(const rotation of [-90,0,90]) {
    const {loadSignatureImage}=await import('/src/signature-image.ts');
    const {signatureLayout}=await import('/src/personal-profile.ts');
    const image=await loadSignatureImage(fixtures.png_signature_source),layout=signatureLayout(20,fixtures.png_signature_source);
    const canvas=document.createElement('canvas');canvas.width=600;canvas.height=400;
    const context=canvas.getContext('2d');context.translate(300,200);context.rotate(rotation*Math.PI/180);context.globalAlpha=.65;
    context.drawImage(image,-layout.width/2,-layout.height/2,layout.width,layout.height);
    const ref=new Image();ref.src=fixtures[`png_signature_${rotation}`];await ref.decode();
    const reference=document.createElement('canvas');reference.width=600;reference.height=400;reference.getContext('2d').drawImage(ref,0,0);
    const a=context.getImageData(0,0,600,400).data,b=reference.getContext('2d').getImageData(0,0,600,400).data;
    const bounds=pixels=>{let left=600,top=400,right=-1,bottom=-1;for(let y=0;y<400;y++)for(let x=0;x<600;x++)if(pixels[(y*600+x)*4+3]>16){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}return {left,right,top,bottom};};
    const preview=bounds(a),exported=bounds(b);
    if(Object.keys(preview).some(key=>Math.abs(preview[key]-exported[key])>2))throw Error(`PNG signature geometry mismatch ${rotation}: ${JSON.stringify({preview,exported})}`);
    for(let channel=0;channel<4;channel++)if(Math.abs(a[(200*600+300)*4+channel]-b[(200*600+300)*4+channel])>2)throw Error(`PNG signature center/opacity mismatch ${rotation}`);
    pngSignatures.push({rotation,preview,export:exported,centerAndOpacity:true});
  }
  for(const [name,family] of [['cinzel_alternating','Cinzel'],['allura_alternating','Allura'],['spacemono_alternating','Space Mono']])edgeCases.push(await textBounds({name, family, text: 'A1'.repeat(12)}));
  edgeCases.push(await textBounds({name:'allura_faint', family:'Allura', text:'.', size:8, threshold:0}));
  edgeCases.push(await textBounds({name:'longcang_long', family:'Long Cang', text:'名字'+'123'.repeat(100), size:80, canvasWidth:9000}));

  // Phase 3 parity: photo inner border, tracking/lineHeight/align, shapes/paletteStrip/vectorMark.
  const borderDoc = createDefaultDocument();
  Object.assign(borderDoc.frame, { type: 'solid', color: '#1A1C1E', paddingX: 4, paddingY: 4, radius: 12, shadow: 0, photoBorderWidth: 6, photoBorderColor: '#F5F2EB' });
  delete borderDoc.frame.canvasRatio;
  for (const [id, region] of Object.entries(borderDoc.regions)) { region.enabled = id === 'bottom'; region.extra = id === 'bottom' ? 13 : 0; }
  const borderGeom = calculateGeometry({ width: 600, height: 400 }, borderDoc);
  const photoBorder = await compare('photo_border', borderGeom, borderDoc.frame, (x, y) => {
    const px = borderGeom.photo.x, py = borderGeom.photo.y, pw = borderGeom.photo.width;
    return x >= px + 30 && x <= px + pw - 30 && y >= py && y <= py + 12;
  }, 1600);

  // Tracking + lineHeight + center alignment with Outfit variable font
  await fontLibrary.ensureFontsLoaded(['Outfit, Long Cang, sans-serif']);
  await document.fonts.ready;
  const { layoutWatermarkText, paintWatermarkText } = await import('/src/watermark-text.ts');
  const typoLayout = layoutWatermarkText(
    { fontFamily: 'Outfit, Long Cang, sans-serif', fontSize: 32, fontWeight: 600, letterSpacing: 0.18, lineHeight: 1.45, textAlign: 'center' },
    'CAMERA A\n50mm f/1.4',
  );
  const typoCanvas = document.createElement('canvas'); typoCanvas.width = 600; typoCanvas.height = 400;
  const typoCtx = typoCanvas.getContext('2d');
  typoCtx.save();
  typoCtx.translate(300 - typoLayout.width / 2, 200 - typoLayout.height / 2);
  paintWatermarkText(typoCtx, typoLayout, '#000000');
  typoCtx.restore();
  const typoRef = new Image(); typoRef.src = fixtures.text_tracking_align; await typoRef.decode();
  const typoRefCanvas = document.createElement('canvas'); typoRefCanvas.width = 600; typoRefCanvas.height = 400;
  typoRefCanvas.getContext('2d').drawImage(typoRef, 0, 0);
  const alphaBounds600 = (canvasEl) => {
    const d = canvasEl.getContext('2d').getImageData(0, 0, 600, 400).data;
    let left = 600, top = 400, right = -1, bottom = -1;
    for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) if (d[(y * 600 + x) * 4 + 3] > 16) {
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return { left, top, right, bottom, width: right - left + 1, height: bottom - top + 1, centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
  };
  const typoPreview = alphaBounds600(typoCanvas), typoExport = alphaBounds600(typoRefCanvas);
  if (Math.abs(typoPreview.width - typoExport.width) > 6 || Math.abs(typoPreview.height - typoExport.height) > 5 || Math.hypot(typoPreview.centerX - typoExport.centerX, typoPreview.centerY - typoExport.centerY) > 4) {
    throw Error(`Phase 3 typography parity mismatch: ${JSON.stringify({ typoPreview, typoExport })}`);
  }

  // Phase 3 graphics parity: shape frame + auto-extracted photo palette strip + vector mark
  const { paintGraphicLayer, graphicLayerDimensions } = await import('/src/layer-graphics.ts');
  const { extractPhotoPalette } = await import('/src/photo-colors.ts');
  const extracted = await extractPhotoPalette({ thumbnailDataUrl: fixtures.source, width: 600, height: 400 }, 3);
  const gLayers = [
    { source: 'shape', x: 0.5, y: 0.25, color: '#111111', shapeOptions: { kind: 'frame', width: 240, height: 60, strokeWidth: 4, cornerRadius: 8 } },
    { source: 'paletteStrip', x: 0.5, y: 0.55, color: '#222222', paletteOptions: { count: 3, swatchWidth: 48, swatchHeight: 20, gap: 10, cornerRadius: 3, borderWidth: 0 } },
    { source: 'vectorMark', x: 0.5, y: 0.8, color: '#111111', markOptions: { preset: 'aperture', width: 64 } },
  ];
  const gCanvas = document.createElement('canvas'); gCanvas.width = 600; gCanvas.height = 400;
  const gCtx = gCanvas.getContext('2d');
  for (const gl of gLayers) {
    const dims = graphicLayerDimensions(gl);
    gCtx.save();
    gCtx.translate(gl.x * 600 - dims.width / 2, gl.y * 400 - dims.height / 2);
    paintGraphicLayer(gCtx, gl, extracted);
    gCtx.restore();
  }
  const gRef = new Image(); gRef.src = fixtures.phase3_graphics; await gRef.decode();
  const gRefCanvas = document.createElement('canvas'); gRefCanvas.width = 600; gRefCanvas.height = 400;
  gRefCanvas.getContext('2d').drawImage(gRef, 0, 0);
  const gPreviewBounds = alphaBounds600(gCanvas), gExportBounds = alphaBounds600(gRefCanvas);
  if (['left', 'top', 'right', 'bottom'].some(k => Math.abs(gPreviewBounds[k] - gExportBounds[k]) > 3)) {
    throw Error(`Phase 3 graphics bounds mismatch: ${JSON.stringify({ gPreviewBounds, gExportBounds })}`);
  }
  // Verify the 3 movie palette swatches match exact dominant colors between JS and Rust
  const gA = gCanvas.getContext('2d').getImageData(0, 0, 600, 400).data;
  const gB = gRefCanvas.getContext('2d').getImageData(0, 0, 600, 400).data;
  for (const sx of [242, 300, 358]) {
    const idx = (220 * 600 + sx) * 4;
    for (let c = 0; c < 3; c++) {
      if (Math.abs(gA[idx + c] - gB[idx + c]) > 4) {
        throw Error(`Palette swatch mismatch at x=${sx}: JS=${[gA[idx],gA[idx+1],gA[idx+2]]} Rust=${[gB[idx],gB[idx+1],gB[idx+2]]}`);
      }
    }
  }
  const phase3Parity = { photoBorder, typoPreview, typoExport, gPreviewBounds, gExportBounds, extracted };

  return { darkFrame, photoFrame, fixedCanvas, multiline, pngComponentParity, pngSignatures, edgeCases, signatures, background, shadow, strongShadow, scaled, text, textRotated, interChinese, systemMono, jetbrains, interBold, serif, song, condensed, importedText, phase3Parity };
})();
