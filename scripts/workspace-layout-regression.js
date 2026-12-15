(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',prefs='yingkuang-ui-preferences-v1',saved=[key,prefs].map(k=>[k,localStorage.getItem(k)]);
  localStorage.removeItem(prefs);
  const design=createDefaultDocument();delete design.alignments;delete design.distributions;
  design.layers=Array.from({length:40},(_,i)=>({...design.layers[0],id:`workspace-${i}`,name:i===39?'LongElementNameWithoutSpaces'.repeat(3):`元素${i}`,source:'custom',customValue:`Text ${i}`,fontFamily:'Space Mono',fontSize:22,region:'canvas',x:.2+(i%8)*.08,y:.5,visible:true,locked:false}));
  const photos=Array.from({length:20},(_,i)=>({id:`layout-${i}`,path:`layout-${i}.jpg`,fileName:`layout-${i}.jpg`,width:i%2?400:600,height:i%2?600:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}}));
  localStorage.setItem(key,JSON.stringify({paths:photos.map(p=>p.path),activePath:photos[0].path,checkedPaths:[photos[0].path],documentsByPath:Object.fromEntries(photos.map(p=>[p.path,design]))}));
  let cancelChooser;
  mockIPC((command,args)=>{
    if(command==='plugin:dialog|save')return new Promise(resolve=>{cancelChooser=()=>resolve(null);});
    if(command==='inspect_images_resilient')return {items:photos.filter(p=>args.paths.includes(p.path)),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';if(command==='list_fonts')return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const documents=()=>JSON.stringify(JSON.parse(localStorage.getItem(key)).documentsByPath);
  const rect=selector=>host.querySelector(selector).getBoundingClientRect();
  try{
    const {default:App}=await import(`/src/App.tsx?workspace-layout=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelectorAll('.photo-row').length===20&&!host.querySelector('[aria-label="项目管理"]').disabled,'Workspace fixture did not restore',15000).catch(error=>{throw new Error(String(error)+' rows='+host.querySelectorAll('.photo-row').length+' '+host.innerText.slice(0,1000));});
    t.assert(host.querySelectorAll('.header-actions [aria-label="导出照片"]').length===1&&!/导出当前|批量导出/.test(host.querySelector('.header-actions').textContent),'Export still has duplicate toolbar entries');
    const action=text=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()===text);
    const exportRange=()=>[...host.querySelectorAll('.export-dialog fieldset')].find(field=>field.querySelector('legend')?.textContent==='导出范围');
    for(const range of ['selected','all','current']){
      host.querySelector('[aria-label="导出照片"]').click();await t.frame();
      t.assert(exportRange().querySelector('button[aria-pressed="true"]').textContent===(range==='selected'?'已选 1':range==='all'?'全部 20':'当前'),'Unified export lost its remembered range');
      exportRange().querySelectorAll('button')[range==='selected'?2:0].click();await t.frame();host.querySelector('[data-export-close]').click();await t.frame();
    }
    await t.openExport(host,'selected');host.querySelector('[data-export-close]').click();await t.frame();action('取消选择').click();await t.frame();
    host.querySelector('[aria-label="导出照片"]').click();await t.frame();t.assert(exportRange().querySelector('button[aria-pressed="true"]').textContent==='当前','Empty selected range opens an unusable export');host.querySelector('[data-export-close]').click();await t.frame();
    host.querySelector('.photo-check-button').click();await t.frame();
    for(const label of ['更多照片导入方式','更多照片移除操作']){
      const trigger=host.querySelector(`summary[aria-label="${label}"]`);trigger.focus();trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));await t.frame();
      const menu=trigger.parentElement,panel=menu.querySelector('.photo-action-options'),bounds=panel.getBoundingClientRect();
      t.assert(menu.open&&panel.contains(document.activeElement)&&bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight,'Photo menu cannot be reached by keyboard or escapes viewport');
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();t.assert(!menu.open&&document.activeElement===trigger,'Escape does not close the photo menu and restore focus');
    }
    await t.photoActionMenu(host,'更多照片移除操作');await t.photoFilters(host);t.assert(!host.querySelector('.library-footer details').open,'Photo menus overlap each other');
    host.querySelector('.canvas-toolbar button').focus();await t.frame();t.assert(!host.querySelector('.photo-filters').open,'Leaving the toolbar leaves its menu open');
    const beforeRemoval=localStorage.getItem(key);await t.photoActionMenu(host,'更多照片移除操作');host.querySelector('.library-clear-button').focus();host.querySelector('.library-clear-button').click();await t.frame();
    t.assert(!host.querySelector('.library-footer details').open&&host.querySelector('[aria-labelledby="remove-title"]'),'Clear bypasses confirmation or leaves its menu open');action('取消').click();await t.frame();t.assert(localStorage.getItem(key)===beforeRemoval,'Cancelling clear changed the batch');
    t.assert(document.activeElement===host.querySelector('summary[aria-label="更多照片移除操作"]'),'Cancelling clear lost keyboard focus');
    for(const command of [{ctrlKey:true},{metaKey:true}]){
      const trigger=host.querySelector('summary[aria-label="更多照片移除操作"]');trigger.focus();
      const beforeSave=localStorage.getItem(key);
      trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'s',...command,bubbles:true,cancelable:true}));
      await t.waitFor(()=>cancelChooser,'Photo menu swallowed the save shortcut');
      await t.frame();
      t.assert(!host.querySelector('.project-dialog'),'First save opened the manager behind the file chooser');
      cancelChooser();cancelChooser=undefined;
      await t.waitFor(()=>!host.querySelector('.project-save-action').disabled,'Save cancellation did not finish');
      t.assert(document.activeElement===trigger && localStorage.getItem(key)===beforeSave,'Cancelling the first save changed focus or work');
    }
    t.assert(host.querySelector('.inspector-panel #tab-template')&&!host.querySelector('.watermark-panel'),'Initial workspace did not use a single inspector');
    host.querySelector('[aria-label="展开左侧面板"]').click();await t.frame();
    t.assert(host.querySelector('.watermark-panel #tab-template')&&!host.querySelector('.inspector-panel #tab-template'),'Templates are not in the left panel');
    host.querySelector('#tab-template').focus();
    host.querySelector('#tab-template').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));await t.frame();
    t.assert(host.querySelector('#tab-elements').getAttribute('aria-selected')==='true'&&host.querySelector('#panel-elements').getClientRects().length&&!host.querySelector('#panel-template')?.getClientRects().length,'Left-panel tabs do not switch independently');
    const longRow=host.querySelector('[data-layer-id="workspace-39"]'),longLabel=longRow.querySelector('strong');
    t.assert(longLabel.getBoundingClientRect().right<=longRow.querySelector('.layer-visibility').getBoundingClientRect().left,'Long element name overlaps visibility controls');
    t.assert(longLabel.textContent===design.layers[39].name,'Element name was truncated in the document instead of presentation');
    host.querySelector('[aria-label="选择图层 元素0"]').click();await t.frame();
    const original=documents(),left=rect('.watermark-panel'),canvas=rect('.editor-panel'),right=rect('.inspector-panel'),film=rect('.photo-filmstrip');
    await t.photoActionMenu(host,'更多照片移除操作');
    const removalTrigger=host.querySelector('summary[aria-label="更多照片移除操作"]');removalTrigger.focus();
    for(const key of ['ArrowLeft','ArrowRight','Delete','Backspace'])removalTrigger.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    await t.frame();t.assert(documents()===original,'Photo action menu keys edited the selected watermark');
    removalTrigger.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();
    host.querySelector('#tab-template').click();await t.frame();
    t.assert(host.querySelector('#tab-watermark').getAttribute('aria-selected')==='true'&&host.querySelector('.selected-layer-panel').getClientRects().length,'Browsing templates replaced the right-side properties');
    host.querySelector('#tab-elements').click();await t.frame();
    t.assert(left.right<=canvas.left+1&&canvas.right<=right.left+1,'Element, canvas and property columns overlap');
    t.assert(film.top>=canvas.bottom-1&&film.right<=right.left+1&&film.left>=left.right-1&&film.bottom<=innerHeight+1,'Photo strip is not below the editing workspace');
    t.assert(host.querySelector('.layer-list').clientHeight>left.height*.6,'Element list still shares height with properties');
    t.assert(rect('[aria-label="字号数值"]').bottom<=right.bottom,'Frequent properties are below the viewport');
    if(innerHeight>=900)t.assert(rect('[aria-label="透明度"]').bottom<=right.bottom,'Opacity is not visible in a full-height inspector');
    host.querySelector('[aria-label="收起左侧面板"]').click();await t.frame();
    t.assert(rect('.editor-panel').width>canvas.width+100&&rect('.inspector-panel').height===right.height,'Collapsing elements did not free canvas width independently');
    host.querySelector('[aria-label="展开左侧面板"]').click();await t.frame();
    host.querySelector('[aria-label="收起胶片栏"]').click();await t.frame();
    t.assert(rect('.editor-panel').height>=canvas.height+50&&!host.querySelector('.filmstrip-body').getClientRects().length,'Collapsing photos did not free canvas height');
    host.querySelector('[aria-label="展开胶片栏"]').click();await t.frame();
    await t.photoFilters(host);
    const menu=rect('.photo-filter-popover');t.assert(menu.top>=0&&menu.bottom<=innerHeight&&menu.right<=innerWidth,'Photo controls escape the viewport');
    host.querySelector('.photo-filters summary').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();
    t.assert(!host.querySelector('.photo-filters').open&&host.querySelector('.layer-row.selected'),'Closing photo controls changed watermark selection');
    t.assert(documents()===original&&host.querySelector('[aria-label="撤销"]').disabled,'Workspace layout changed edits/history');
    const list=host.querySelector('.photo-list');list.dispatchEvent(new WheelEvent('wheel',{deltaY:250,bubbles:true,cancelable:true}));await t.frame();
    const thumbnail=host.querySelector('.photo-row img'),filename=host.querySelector('.photo-row-copy strong');
    t.assert(getComputedStyle(thumbnail).objectFit==='contain'&&thumbnail.getBoundingClientRect().bottom<=filename.getBoundingClientRect().top,'Filmstrip does not show the full image above its filename');
    t.assert(filename.getBoundingClientRect().bottom<=list.getBoundingClientRect().top+list.clientHeight,'Horizontal scrollbar clips the filename');
    const choices=host.querySelector('.filmstrip-toolbar .photo-selection-actions');
    if (!choices.getClientRects().length) {
      await t.photoActionMenu(host,'照片选择操作');
      t.assert(host.querySelector('.selection-menu .photo-action-options button').getClientRects().length, 'Compact bulk selection inaccessible');
      host.querySelector('.selection-menu summary').click(); await t.frame();
    }
    t.assert(list.scrollLeft>0,'Mouse wheel cannot scroll the horizontal photo strip');
    const open=host.querySelector('[aria-label="预览 layout-0.jpg"]');open.focus();
    open.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true,cancelable:true}));await t.frame();
    t.assert(JSON.parse(localStorage.getItem(key)).activePath===photos.at(-1).path&&list.scrollLeft>0,'Keyboard photo navigation did not activate/reveal the last photo');
    t.assert(JSON.parse(localStorage.getItem(key)).checkedPaths.length===1&&documents()===original,'Photo navigation changed batch checks or edits');
    const last=host.querySelector('[aria-label="预览 layout-19.jpg"]'),lastBounds=last.closest('.photo-row').getBoundingClientRect();
    t.assert(lastBounds.right<=list.getBoundingClientRect().right+1,'Keyboard navigation leaves the last photo partially clipped');
    last.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));await t.frame();
    const check=host.querySelector('.photo-check-button');check.focus();check.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));await t.frame();
    t.assert(document.activeElement===host.querySelector('.photo-open-button'),'Home on the first card failed to focus its preview');
    t.assert(host.querySelector('.photo-row').getBoundingClientRect().left>=list.getBoundingClientRect().left,'Home leaves the first photo partially clipped');
    t.assert(host.scrollWidth<=host.clientWidth+1,'Workspace overflows horizontally');
    return {independentColumns:true,fullHeightProperties:true,collapsibleElementsAndPhotos:true,directPhotoActionsAccessible:true,horizontalMouseAndKeyboard:true,editsAndChecksPreserved:true,viewport:[innerWidth,innerHeight]};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v));}
})();
