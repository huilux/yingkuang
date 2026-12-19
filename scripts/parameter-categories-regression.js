// Real app: discover configured personal fields, add references, undo and export.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const keys=['yingkuang-session-v2','yingkuang-personal-profile-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]),theme=document.documentElement.getAttribute('data-theme');
  const png=document.createElement('canvas');png.width=320;png.height=80;const paint=png.getContext('2d');paint.fillStyle='#fff';paint.font='36px serif';paint.fillText('Ming',20,50);const signature=png.toDataURL();
  localStorage.setItem(keys[1],JSON.stringify({version:1,name:'Ming',copyright:'© Ming',activeSignatureId:'test',signatures:[{id:'test',name:'Generated signature',dataUrl:signature}]}));
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;design.layers=[{...design.layers[0],id:'original-text',name:'原有文字',source:'custom',customValue:'Existing text',region:'canvas',x:.5,y:.5}];
  const photos=['a','b'].map(id=>({id,path:`picker-${id}.jpg`,fileName:`picker-${id}.jpg`,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:id==='a'?{camera:'Camera',artist:'EXIF author','exif:LongCustomField':'VALUE'.repeat(100)}:{}}));
  localStorage.setItem(keys[0],JSON.stringify({paths:photos.map(photo=>photo.path),activePath:photos[0].path,documentsByPath:Object.fromEntries(photos.map(photo=>[photo.path,design])),exportSettings:{directory:'/tmp/picker',range:'current',format:'jpeg',quality:92}}));
  let exported;
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:photos.filter(photo=>args.paths.includes(photo.path)),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
    if(command==='preflight_export')return {ready:true,total:1,errors:[],warnings:[]};
    if(command==='export_images'){exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/tmp/picker',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const session=()=>JSON.parse(localStorage.getItem(keys[0]));
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const picker=()=>host.querySelector('.layer-add-menu');
  const option=source=>picker()?.querySelector(`[data-parameter-source="${source}"]`);
  const open=async()=>{button('添加水印').click();await t.waitFor(picker,'Category picker missing');return picker().querySelector('input');};
  const key=async(target,key,extra={})=>{const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});target.dispatchEvent(event);await t.frame();return event;};
  try{
    const {default:App}=await import(`/src/App.tsx?parameter-categories=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelectorAll('.photo-row').length===2&&host.querySelector('.design-canvas'),'Category editor missing');
    // Keep panel entrance in flight when the fixed-position picker opens.
    // Its position must be relative to the viewport even during a fast click.
    const shell=host.querySelector('.app-shell');
    shell.style.setProperty('--surface-time','3s');
    host.querySelector('#tab-watermark').click();await t.frame();
    host.querySelector('[aria-label="选择图层 原有文字"]').click();await t.frame();
    const before=session(),original=JSON.stringify(before.documentsByPath);
    for(const [value,scale] of [['dark',1],['light',1.15],['dark',1.3]]){
      document.documentElement.dataset.theme=value;
      shell.style.setProperty('--ui-text-scale',scale);
      const field=await open();await t.frame();
      const menu=picker().getBoundingClientRect(),list=picker().querySelector('.layer-add-options').getBoundingClientRect();
      t.assert(menu.left>=0&&menu.top>=0&&menu.bottom<=innerHeight&&menu.right<=innerWidth&&picker().scrollWidth<=picker().clientWidth+1,'Category picker exceeds the desktop window');
      const nav=picker().querySelector('.parameter-categories').getBoundingClientRect();
      t.assert(nav.right<=list.left+1 && nav.top>=menu.top,'Category navigation overlaps the options');
      t.assert(option('capturedDate').getBoundingClientRect().bottom<=list.bottom+1,'Last common option is hidden behind the footer');
      for(const source of ['custom','profileName','profileCopyright','signatureImage']){
        const node=option(source),box=node.getBoundingClientRect();
        t.assert(box.top>=list.top-1&&box.bottom<=list.bottom+1,`${source} is not visible without scrolling`);
        t.near(parseFloat(getComputedStyle(node).fontSize),12*scale,'Quick option ignored the interface scale',.1);
        t.assert(box.height<=80,'Quick option inherited oversized typography');
      }
      await key(field,'Escape');
    }
    shell.style.removeProperty('--surface-time');
    shell.style.setProperty('--ui-text-scale',1);
    const input=await open();
    // Two thumbnails can share length, header and suffix while their pixels differ.
    const {extractPhotoPalette}=await import('/src/photo-colors.ts');
    const swatch=color=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect fill="${color}" width="64" height="64"/></svg>`);
    for(const color of ['#FF0000','#0000FF']){
      const colors=await extractPhotoPalette({...photos[0],thumbnailDataUrl:swatch(color)});
      t.assert(colors[0]===color,'Color sample reused another thumbnail');
    }
    t.assert(option('profileName').textContent.includes('Ming')&&option('profileName').textContent.includes('已设置'),'Configured name is not shown');
    t.assert(option('signatureImage').querySelector('img')?.src===signature&&!picker().textContent.includes('base64'),'Configured signature lacks a safe thumbnail');
    await t.waitFor(()=>option('paletteStrip').querySelectorAll('.parameter-swatches span').length===5,'Missing default five-color sample');
    button('装饰图形').click();await t.frame();
    t.assert(picker().querySelectorAll('.parameter-graphic-sample').length===3&&!option('camera'),'Graphics lost their visual samples');
    button('相机镜头').click();await t.frame();t.assert(option('camera')&&!option('profileName'),'Category did not filter its options');
    await key(button('相机镜头'),'ArrowDown');
    t.assert(JSON.stringify(session().documentsByPath)===original,'Category navigation moved the selected watermark');
    t.assert(document.activeElement===option('camera'),'Category ArrowDown did not reach its options');
    await key(option('camera'),'Delete');await key(option('camera'),'ArrowRight');
    t.assert(JSON.stringify(session().documentsByPath)===original,'Picker keyboard shortcuts changed the canvas behind the popup');
    input.focus();t.change(input,'logo');await t.frame();t.assert(option('signatureImage')&&option('brandMark')&&picker().querySelectorAll('[data-parameter-source]').length===2,'Search is still confined to the selected category');
    t.assert(option('signatureImage').getBoundingClientRect().height<=100,'One search result stretched to fill the popup');
    const trigger=button('添加水印');
    trigger.focus();await key(trigger,'ArrowDown');
    t.assert(document.activeElement===input && input.value==='logo','ArrowDown from the trigger lost focus or search while open');
    picker().querySelector('[aria-label="清除搜索"]').click();await t.frame();
    t.assert(input.value==='' && document.activeElement===input && option('camera'),'Clearing search did not restore the last category');
    t.change(input,'logo');await t.frame();
    const composing=await key(input,'Escape',{isComposing:true});t.assert(picker()&&document.activeElement===input&&!composing.defaultPrevented,'IME Escape closed the picker or suppressed its native default');
    await key(input,'Enter',{isComposing:true});t.assert(picker()&&JSON.stringify(session().documentsByPath)===original,'IME confirmation added a layer');
    button('署名文字').click();await t.frame();t.assert(input.value===''&&option('profileName')&&!option('camera'),'Category click did not clear global search');
    button('管理个人署名').click();await t.waitFor(()=>host.querySelector('.personal-profile-dialog'),'Profile management shortcut failed');
    t.assert(!picker()&&JSON.stringify(session().documentsByPath)===original,'Opening profile management added a layer');
    const name=host.querySelector('.personal-profile-dialog .text-input');t.change(name,'Grace');await t.frame();button('保存个人署名').click();await t.waitFor(()=>!host.querySelector('.personal-profile-dialog'),'Saving personal profile failed');
    await open();t.assert(option('profileName').textContent.includes('Grace'),'Saved personal name did not refresh in the picker');
    await key(picker().querySelector('input'),'Escape');
    for(const source of ['profileName','profileCopyright','signatureImage']){
      await open();option(source).click();await t.waitFor(()=>!picker(),'Adding personal reference left the picker open');
      t.assert(document.activeElement===button('添加水印'),'Adding a personal reference lost focus');
    }
    let state=session(),layers=state.documentsByPath[photos[0].path].layers;
    t.assert(layers.length===4&&['profileName','profileCopyright','signatureImage'].every(source=>layers.some(layer=>layer.source===source)),'Wrong personal sources were added');
    t.assert(JSON.stringify(layers[0])===JSON.stringify(before.documentsByPath[photos[0].path].layers[0])&&JSON.stringify(state.documentsByPath[photos[1].path])===JSON.stringify(before.documentsByPath[photos[1].path]),'Adding references changed existing text or another photo');
    t.assert(!JSON.stringify(layers).includes(signature)&&!JSON.stringify(layers).includes('Grace'),'Local profile data was embedded in the document');
    host.querySelector('[aria-label="撤销"]').click();await t.frame();t.assert(session().documentsByPath[photos[0].path].layers.length===3,'Personal addition undo failed');
    host.querySelector('[aria-label="重做"]').click();await t.frame();t.assert(session().documentsByPath[photos[0].path].layers.length===4,'Personal addition redo failed');
    await open();host.querySelector(`[aria-label="预览 ${photos[1].fileName}"]`).click();await t.waitFor(()=>!picker(),'Photo change did not dismiss picker');
    await open();button('其他 EXIF').click();await t.frame();t.assert(picker().querySelector('.parameter-picker-empty')&&!picker().querySelector('[data-parameter-source]'),'No-EXIF category has no useful empty state');
    button('查看常用元素').click();await t.frame();t.assert(option('signatureImage'),'Empty category cannot recover to common choices');await key(picker().querySelector('input'),'Escape');
    host.querySelector(`[aria-label="预览 ${photos[0].fileName}"]`).click();await t.frame();
    await t.openExport(host, 'current');await t.waitFor(()=>host.querySelector('.export-dialog'),'Export after parameter additions missing');button('预检并开始导出').click();await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Export after parameter additions failed');
    t.assert(exported.items[0].overrides.profileName==='Grace'&&exported.items[0].overrides.signatureImage===signature&&exported.items[0].overrides.artist===undefined,'Export used a photo author instead of personal references');
    return {personalChoicesVisibleWithoutScroll:true,bothThemes:true,categoriesAndGlobalSearch:true,safeSignaturePreview:true,pickerKeysDoNotEditCanvas:true,compositionKeysSafe:true,managementShortcutAndRefresh:true,referenceAdditionUndoRedo:true,otherPhotoAndOriginalTextPreserved:true,privateDataNotEmbedded:true,photoChangeDismisses:true,emptyCategoryRecovers:true,exportUsesLocalProfile:true};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));if(theme===null)delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=theme;}
})();
