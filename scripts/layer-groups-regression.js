(async () => {
  const t = await import('/scripts/konva-test-utils.js');
  const {mockIPC, clearMocks} = await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource = name => performance.getEntriesByType('resource').find(e => e.name.includes(`/deps/${name}.js?`)).name;
  const {default: React} = await import(resource('react'));
  const {default: {createRoot}} = await import(resource('react-dom_client'));
  const {createDefaultDocument, calculateGeometry, layerPosition} = await import('/src/editor-model.ts');
  const keys = ['yingkuang-session-v2', 'yingkuang-templates-v3', 'yingkuang-default-template-v1'];
  const saved = keys.map(key => [key, localStorage.getItem(key)]);
  const photo = {id:'groups',path:'groups.jpg',fileName:'groups.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  const design = createDefaultDocument(), base = design.layers[0];
  delete design.distributions; delete design.alignments;
  design.layers = [0,1,2,3].map(i => ({...base,id:`g${i}`,name:`组合${i}`,source:'custom',customValue:`test ${i}`,fontFamily:'Space Mono',fontSize:24,region:'canvas',x:.2+i*.18,y:.7,visible:true}));
  localStorage.setItem(keys[0],JSON.stringify({paths:[photo.path],activePath:photo.path,documentsByPath:{[photo.path]:design},exportSettings:{directory:'/tmp/groups',range:'current'}}));
  let exported;
  mockIPC((command,args) => {
    if(command==='inspect_images_resilient') return {items:[photo],failures:[]};
    if(command==='list_fonts') return {fonts:[],errors:[]};
    if(command==='preflight_export') return {ready:true,total:1,estimatedPixels:1000000,largestWidth:1200,largestHeight:900,largestFileName:photo.fileName,errors:[],warnings:[]};
    if(command==='export_images') {exported=args.request;return {total:1,succeeded:1,failed:0,skipped:0,cancelled:false,outputDirectory:'/tmp/groups',failures:[],warnings:[]};}
  },{shouldMockEvents:true});
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);
  let root=createRoot(host);
  const button=text=>[...host.querySelectorAll('button')].find(item=>item.textContent.trim()===text);
  const stored=()=>JSON.parse(localStorage.getItem(keys[0])).documentsByPath[photo.path];
  const select=async(i,shift=false)=>{host.querySelector(`[aria-label="选择图层 组合${i}"]`).dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:shift}));await t.frame();};
  const key=(element,key)=>element.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  try {
    const {default:App}=await import(`/src/App.tsx?groups=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Group editor not ready');
    host.querySelector('#tab-watermark').click();await t.frame();
    let ctx=await t.context(host);await t.disableSnap(ctx);await t.fit(ctx);
    await select(0);await select(1,true);await select(2,true);
    const before=JSON.stringify(stored().layers), originalPositions=design.layers.map(layer=>ctx.world.findOne(`#${layer.id}`).position());
    const objectsBefore=ctx.stage.getLayers()[1].toDataURL();
    button('组成组合').click();await t.frame();
    t.assert(stored().layers.slice(0,3).every(layer=>layer.groupId===stored().layers[0].groupId),'Group was not persisted');
    t.assert(ctx.stage.getLayers()[1].toDataURL()===objectsBefore,'Grouping changed rendered pixels');
    host.querySelector('[aria-label="撤销"]').click();await t.frame();
    t.assert(JSON.stringify(stored().layers)===before,'Grouping undo changed original layers');
    host.querySelector('[aria-label="重做"]').click();await t.frame();
    await select(3);await select(1);
    t.assert(host.querySelectorAll('.layer-row.selected').length===3,'Clicking a member did not select the group');
    ctx.viewport.focus();key(ctx.viewport,'ArrowRight');await t.frame();
    for(let i=0;i<4;i++)t.near(ctx.world.findOne(`#g${i}`).x(),originalPositions[i].x+(i<3?1:0),'Group keyboard move',.001);
    const node=ctx.world.findOne('#g0'), grab=t.screen(ctx,node), dragBefore=ctx.world.findOne('#g1').position();
    t.mouse(ctx.content,'mousedown',grab);t.mouse(document,'mousemove',{x:grab.x+32,y:grab.y+12});await t.frame();
    t.mouse(document,'mouseup',{x:grab.x+32,y:grab.y+12},0);await t.frame();
    t.assert(ctx.world.findOne('#g1').x()>dragBefore.x,'Dragging a member did not move the group');
    button('进入组内编辑').click();await t.frame();await select(1);
    t.assert(host.querySelectorAll('.layer-row.selected').length===1,'Inside editing still expands selection');
    const prior=stored().layers.map(layer=>({x:layer.x,y:layer.y}));
    ctx.viewport.focus();key(ctx.viewport,'ArrowDown');await t.frame();
    t.assert(stored().layers[1].y!==prior[1].y&&stored().layers[0].y===prior[0].y,'Inside edit moved the other group members');
    button('退出组内编辑').click();await t.frame();
    host.querySelector('[aria-label="锁定组合1"]').click();await t.frame();
    const partialPositions=[0,1,2].map(i=>ctx.world.findOne(`#g${i}`).position());
    const partialNode=ctx.world.findOne('#g0'),partialGrab=t.screen(ctx,partialNode);
    t.mouse(ctx.content,'mousedown',partialGrab);t.mouse(document,'mousemove',{x:partialGrab.x+48,y:partialGrab.y+20});await t.frame();
    t.mouse(document,'mouseup',{x:partialGrab.x+48,y:partialGrab.y+20},0);await t.frame();
    for(let i=0;i<3;i++){t.near(ctx.world.findOne(`#g${i}`).x(),partialPositions[i].x,'Partially locked group moved on canvas',.001);t.near(ctx.world.findOne(`#g${i}`).y(),partialPositions[i].y,'Partially locked group moved on canvas',.001);}
    button('解锁所选').click();await t.frame();
    button('锁定所选').click();await t.frame();
    const locked=JSON.stringify(stored());
    t.assert(host.querySelector('.layer-edit-fields').disabled,'Locked inspector remains editable');
    ctx.viewport.focus();key(ctx.viewport,'ArrowRight');key(ctx.viewport,'Delete');await t.frame();
    key(host,'ArrowDown');key(host,'Backspace');await t.frame();
    const lockedNode=ctx.world.findOne('#g0'), lockedGrab=t.screen(ctx,lockedNode);
    t.mouse(ctx.content,'mousedown',lockedGrab);t.mouse(document,'mousemove',{x:lockedGrab.x+40,y:lockedGrab.y+20});await t.frame();
    t.mouse(document,'mouseup',{x:lockedGrab.x+40,y:lockedGrab.y+20},0);await t.frame();
    t.assert(JSON.stringify(stored())===locked,'A locked group was changed by pointer or keyboard');
    root.unmount();root=createRoot(host);root.render(React.createElement(App));
    await t.waitFor(()=>host.querySelector('.design-canvas'),'Restored group editor missing');
    host.querySelector('#tab-watermark').click();await t.frame();await select(0);
    t.assert(host.querySelectorAll('.layer-row.selected').length===3&&button('解锁所选'),'Group and locks did not survive restart');
    ctx=await t.context(host);const geometry=calculateGeometry(photo,stored());
    [...host.querySelectorAll('button')].find(item=>item.textContent.includes('导出当前')).click();
    await t.waitFor(()=>host.querySelector('[role="dialog"]'),'Group export dialog missing');
    [...host.querySelectorAll('[role="dialog"] button')].find(item=>item.textContent.includes('开始导出')).click();
    await t.waitFor(()=>exported&&host.querySelector('.result-dialog'),'Group export did not start');
    for(const layer of exported.items[0].document.layers){const point=layerPosition(layer,geometry),node=ctx.world.findOne(`#${layer.id}`);t.near(point.x,node.x(),'Group export x',.001);t.near(point.y,node.y(),'Group export y',.001);}
    t.assert(host.scrollWidth<=host.clientWidth,'Group controls overflow the window');
    return {groupSelection:true,insideEditing:true,keyboardAndPointerMove:true,lockGuards:true,partialLockCanvasGuard:true,undoRedo:true,restart:true,pixelsUnchanged:true,exportCoordinates:true};
  } finally {
    root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));
  }
})();
