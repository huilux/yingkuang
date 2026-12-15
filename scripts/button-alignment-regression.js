// Exercise real controls in both themes; measure content, not just button boxes.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const keys=['yingkuang-session-v2','yingkuang-recent-projects-v1','yingkuang-personal-profile-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]),theme=document.documentElement.getAttribute('data-theme');
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=Array.from({length:3},(_,i)=>({...design.layers[0],id:`alignment-${i}`,name:`元素 ${i+1}`,source:'custom',customValue:`Text ${i+1}`,fontFamily:'Space Mono',fontSize:22,region:'canvas',x:.25+i*.25,y:.5,visible:true,locked:false}));
  const photo={id:'alignment',path:'alignment.jpg',fileName:'alignment.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  const png=document.createElement('canvas');png.width=160;png.height=40;png.getContext('2d').fillText('Generated',10,25);
  localStorage.setItem(keys[0],JSON.stringify({paths:[photo.path],activePath:photo.path,checkedPaths:[photo.path],documentsByPath:{[photo.path]:design},exportSettings:{directory:'/tmp',range:'current'}}));
  localStorage.setItem(keys[1],JSON.stringify([{name:'Generated project',path:'/projects/alignment.yingkuang.json',openedAt:1}]));
  localStorage.setItem(keys[2],JSON.stringify({version:1,name:'Ming',copyright:'© Ming',activeSignatureId:'generated',signatures:[{id:'generated',name:'Generated signature',dataUrl:png.toDataURL()}]}));
  mockIPC(command=>{
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const click=async target=>{t.assert(target,'Missing button');target.click();await t.frame();};
  const session=()=>JSON.parse(localStorage.getItem(keys[0]));
  const failures=[],counts={},offsets=[],inkOffsets=[];
  const check=(value,message)=>{if(!value)failures.push(message);};
  async function audit(selector,area){
    // WebKit may sample a text range and the enclosing button on different
    // animation frames. Measure settled controls without disabling transitions.
    await t.waitFor(() => !host.getAnimations({subtree:true}).some(animation =>
      ['lift-tools','panel-arrive','unfold-menu'].includes(animation.animationName)
      && animation.playState === 'running'), `Entrance did not settle: ${area}`);
    const buttons=[...host.querySelectorAll(selector)].filter(b=>b.getBoundingClientRect().width>0);
    check(buttons.length>0,`${area}: no controls measured`);
    for(const control of buttons){
      const box=control.getBoundingClientRect(),style=getComputedStyle(control),label=control.textContent.trim()||control.getAttribute('aria-label');
      // A shared layout must not depend on platform-specific native button defaults.
      check(['flex','inline-flex','grid','inline-grid'].includes(style.display),`${area}/${label}: native content layout ${style.display}`);
      check(style.textAlign==='center',`${area}/${label}: text alignment ${style.textAlign}`);
      const rects=[];
      const walker=document.createTreeWalker(control,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode,text=node.textContent,start=text.search(/\S/),end=text.trimEnd().length;
        if(start<0||node.parentElement.closest('svg,.visually-hidden'))continue;
        const range=document.createRange();range.setStart(node,start);range.setEnd(node,end);
        rects.push(...[...range.getClientRects()].filter(r=>r.width&&r.height));
      }
      rects.push(...[...control.querySelectorAll('svg')].map(svg=>svg.getBoundingClientRect()).filter(r=>r.width&&r.height));
      if(!rects.length)continue;
      const x=(Math.min(...rects.map(r=>r.left))+Math.max(...rects.map(r=>r.right)))/2-box.left-box.width/2;
      const y=(Math.min(...rects.map(r=>r.top))+Math.max(...rects.map(r=>r.bottom)))/2-box.top-box.height/2;
      if (control.closest('.parameter-categories')) {
        const inset = Math.min(...rects.map(r => r.left)) - box.left;
        check(Math.abs(inset - parseFloat(style.paddingLeft) - parseFloat(style.borderLeftWidth)) <= 1,
          `${area}/${label}: category icon misaligned by ${inset}px from the left edge`);
      } else check(Math.abs(x)<=1,`${area}/${label}: horizontal offset ${x}`);
      // Font fallback and device-pixel rounding can move the text range by 1px.
      check(Math.abs(y)<=1,`${area}/${label}: vertical offset ${y}`);
      check(control.scrollWidth<=control.clientWidth+1,`${area}/${label}: horizontal overflow`);
      offsets.push({area,label,x,y});counts[area]=(counts[area]||0)+1;
    }
  }
  function contentAligned(selector,area,alignment='left'){
    const controls=[...host.querySelectorAll(selector)];check(controls.length>0,`${area}: missing content controls`);
    for(const control of controls){
      check(getComputedStyle(control).textAlign===alignment,`${area}: content alignment changed`);
      check(getComputedStyle(control).fontFamily===getComputedStyle(document.documentElement).fontFamily,`${area}: action font leaked into content`);
    }
  }
  function auditProjectInk(){
    for(const control of host.querySelectorAll('.project-actions button')){
      const box=control.getBoundingClientRect(),style=getComputedStyle(control),range=document.createRange();
      const textNode=[...control.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim());
      t.assert(textNode,'Project action is missing its text label');range.selectNodeContents(textNode);
      const text=range.getBoundingClientRect(),label=control.textContent;
      for(const scale of [1,2]){
        const canvas=document.createElement('canvas');canvas.width=Math.ceil(box.width*scale);canvas.height=Math.ceil(box.height*scale);
        const paint=canvas.getContext('2d');paint.scale(scale,scale);paint.font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;paint.fillStyle='#fff';paint.textAlign='center';
        const metrics=paint.measureText(label);
        paint.fillText(label,box.width/2,text.top-box.top+metrics.fontBoundingBoxAscent);
        const pixels=paint.getImageData(0,0,canvas.width,canvas.height).data;let top=canvas.height,bottom=-1;
        for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)if(pixels[(y*canvas.width+x)*4+3]>=128){top=Math.min(top,y);bottom=Math.max(bottom,y);}
        check(bottom>=top,`${label}: no visible glyph pixels`);
        const offset=(top+bottom+1)/2/scale-box.height/2;
        // The original Noto-first action font passed the Range checks above,
        // but painted all four project labels 1 CSS px below the button center.
        check(Math.abs(offset)<=.5,`${label}/${scale}x: visible glyph offset ${offset}`);
        inkOffsets.push({label,scale,offset});
      }
    }
  }
  try{
    const {default:App}=await import(`/src/App.tsx?button-alignment=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Alignment editor missing');await document.fonts.ready;
    for(const currentTheme of ['dark','light']){
      document.documentElement.dataset.theme=currentTheme;
      const before=JSON.stringify(session().documentsByPath);
      await audit('.header-actions button,.library-import-actions button,.photo-selection-actions button,.library-footer button,.canvas-toolbar button,.inspector-tabs button,.resource-tabs button,.resource-heading > button,.filmstrip-actions > button','workspace');
      // Filenames now start after the check mark. Verify the visible caption
      // and the independently centered image instead of the old button centering.
      const expand = host.querySelector('[aria-label="展开胶片栏"]');
      if (expand) await click(expand);
      contentAligned('.photo-open-button','filmstrip captions','left');
      const thumbnail = host.querySelector('.strip-thumbnail img');
      const caption = host.querySelector('.photo-row-copy strong').getBoundingClientRect();
      const mark = host.querySelector('.photo-check-button .check-control').getBoundingClientRect();
      const imageStyle = getComputedStyle(thumbnail);
      check(imageStyle.objectFit === 'contain' && imageStyle.objectPosition === '50% 50%', 'Filmstrip photo is cropped or off center');
      check(caption.width > 0 && caption.left >= mark.right && caption.top >= thumbnail.getBoundingClientRect().bottom,
        'Filmstrip caption overlaps its check mark or photo');
      if (expand) await click(host.querySelector('[aria-label="收起胶片栏"]'));
      await click(host.querySelector('#tab-template'));contentAligned('.template-card','template cards');
      await click(host.querySelector('#tab-frame'));
      await audit('.segmented button,.region-grid button','frame');
      await click(host.querySelector('#tab-watermark'));await click(host.querySelector('.selection-toolbar button'));
      await audit('.inspector-property-nav button,.group-controls button,.align-grid button,.segmented button,.selection-toolbar button,.selected-layer-panel .danger-action,.font-import-button,.layer-heading-actions button,.layer-visibility','watermark');
      await t.watermarkPage(host,'排版');
      await audit('.align-grid button,.segmented button','watermark layout');
      contentAligned('.layer-main','layers');
      await click(button('添加水印'));
      await audit('.parameter-categories button,.parameter-picker-heading button,.parameter-profile-link','parameter picker');
      contentAligned('.parameter-quick-options button,.parameter-common button','parameter text options');
      contentAligned('.parameter-graphic-options button','parameter graphic options','center');
      t.change(host.querySelector('input[aria-label="搜索水印元素"]'),'no-matching-parameter');await t.frame();
      await audit('.parameter-picker-empty button','empty parameter search');
      await click(button('清除搜索'));
      await click(host.querySelector('[aria-label="关闭参数选择"]'));
      await click(button('裁切与旋转'));await t.waitFor(()=>host.querySelector('.crop-dialog'),'Crop missing');
      await audit('.crop-dialog button:not(.select-trigger)','crop');await click(host.querySelector('.crop-dialog [aria-label="关闭裁切窗口"]')??button('取消'));
      await t.openExport(host, 'current');await t.waitFor(()=>host.querySelector('.export-dialog'),'Export missing');
      await audit('.export-dialog .button,.export-dialog .icon-button,.export-dialog .segmented button','export');
      await click(host.querySelector('.export-dialog [aria-label="关闭"]'));
      await click(host.querySelector('#tab-template'));
      await click(button('管理模板库'));await t.waitFor(()=>host.querySelector('.template-manager'),'Template manager missing');
      await audit('.template-manager .button,.template-library-filters button,.template-manager .icon-button','template manager');
      await click(host.querySelector('.template-manager [aria-label="关闭模板库"]'));
      await click(host.querySelector('[aria-label="个人署名与签名库"]'));
      await audit('.personal-profile-dialog .button,.personal-profile-dialog .icon-button,.signature-card > button:last-child','personal profile');
      await click(button('取消'));
      await click(host.querySelector('[aria-label="项目管理"]'));
      await audit('.project-dialog .button,.project-dialog .icon-button','project');contentAligned('.recent-projects > div > button:first-child','recent projects');
      auditProjectInk();
      await click(host.querySelector('[aria-label="关闭项目窗口"]'));
      check(JSON.stringify(session().documentsByPath)===before,'Inspecting controls changed document data');
    }
    t.assert(!failures.length,JSON.stringify({failures,counts,offsets,inkOffsets}));
    return {counts,maxHorizontalOffset:Math.max(...offsets.map(o=>Math.abs(o.x))),maxVerticalOffset:Math.max(...offsets.map(o=>Math.abs(o.y))),maxProjectGlyphOffset:Math.max(...inkOffsets.map(o=>Math.abs(o.offset))),bothThemes:true,contentCardsRemainLeftAligned:true,documentsUnchanged:true};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));if(theme===null)delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=theme;}
})();
