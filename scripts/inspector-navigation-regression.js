(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const key='yingkuang-session-v2',saved=localStorage.getItem(key),design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=Array.from({length:18},(_,i)=>({...design.layers[0],id:`nav-${i}`,name:`导航${i}`,source:'custom',customValue:`Text ${i}`,fontFamily:'Space Mono',fontSize:22,region:'canvas',x:.15+i*.03,y:.6,visible:true,locked:false}));
  const photo={id:'nav',path:'nav.jpg',fileName:'nav.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  localStorage.setItem(key,JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:design}}));
  mockIPC(command=>{
    if(command==='inspect_images_resilient')return {items:[photo],failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);const root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const nav=()=>host.querySelector('.inspector-property-nav');
  const jump=async(label)=>{const trigger=[...nav().querySelectorAll('button')].find(item=>item.textContent===label);trigger.focus();trigger.click();await t.frame();
    const heading=host.querySelector(`[id="${trigger.getAttribute('aria-controls')}"]`),bounds=heading.getBoundingClientRect(),panel=host.querySelector('.selected-layer-panel').getBoundingClientRect();
    t.assert(document.activeElement===heading&&bounds.top>=nav().getBoundingClientRect().bottom-1&&bounds.bottom<=panel.bottom,'Property jump hides the heading or loses keyboard focus');return heading;};
  const stored=()=>JSON.stringify(JSON.parse(localStorage.getItem(key)).documentsByPath[photo.path]);
  try{
    const {default:App}=await import(`/src/App.tsx?inspector-navigation=${Date.now()}`);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Navigation editor missing');host.querySelector('#tab-watermark').click();await t.frame();host.querySelector('[aria-label="选择图层 导航17"]').click();await t.frame();
    const ctx=await t.context(host);await document.fonts.ready;await t.fit(ctx);
    const initial=stored(),camera={x:ctx.world.x(),y:ctx.world.y(),scale:ctx.world.scaleX()},list=host.querySelector('.layer-list'),listTop=list.scrollTop;
    await jump('样式');t.assert(host.querySelector('.selected-layer-panel').scrollTop>0,'Style jump did not scroll properties');
    await jump('排版');const coords=host.querySelector('.coordinate-inputs'),style=await jump('样式');
    t.assert(!!(coords.compareDocumentPosition(style)&Node.DOCUMENT_POSITION_FOLLOWING),'Coordinates are not in the layout section');
    await jump('内容');t.assert(list.scrollTop===listTop,'Jumping properties moved the layer list');
    t.near(ctx.world.x(),camera.x,'Property navigation panned the canvas X',.01);t.near(ctx.world.y(),camera.y,'Property navigation panned the canvas Y',.01);t.near(ctx.world.scaleX(),camera.scale,'Property navigation zoomed the canvas',.00001);
    t.assert(stored()===initial&&host.querySelector('[aria-label="撤销"]').disabled,'Property navigation changed document or history');
    host.querySelector('[aria-label="收起图层列表"]').click();await t.frame();await jump('样式');
    t.assert(!list.getClientRects().length,'Property jump expanded the collapsed layer list');
    const input=host.querySelector('[aria-label="字号数值"]');input.focus();t.change(input,35.3);await t.frame();await jump('排版');
    t.assert(JSON.parse(stored()).layers[17].fontSize===35.3,'Jumping away from a numeric draft lost the input');host.querySelector('[aria-label="撤销"]').click();await t.frame();
    t.assert(stored()===initial&&host.querySelector('[aria-label="撤销"]').disabled,'Jumping away from a draft created extra undo entries');
    await jump('内容');button('锁定所选').click();await t.frame();const locked=stored();await jump('样式');
    t.assert(!nav().querySelector('button:disabled')&&host.querySelector('[aria-label="字号数值"]').matches(':disabled')&&stored()===locked,'Navigation changed or unlocked a locked selection');
    return {localScrollOnly:true,stickyHeadingVisible:true,keyboardFocusOnSection:true,coordinatesGroupedWithLayout:true,collapsedListPreserved:true,documentAndHistoryUnchanged:true,draftCommitsOnce:true,lockedSelectionNavigation:true};
  }finally{root.unmount();host.remove();clearMocks();saved===null?localStorage.removeItem(key):localStorage.setItem(key,saved);}
})();
