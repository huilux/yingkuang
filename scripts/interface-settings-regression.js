(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const {createDefaultDocument}=await import('/src/editor-model.ts');
 const keys=['yingkuang-ui-preferences-v1','yingkuang-session-v2'],saved=keys.map(key=>[key,localStorage.getItem(key)]);localStorage.removeItem(keys[0]);
 const design=createDefaultDocument();localStorage.setItem(keys[1],JSON.stringify({paths:['ui-settings.jpg'],activePath:'ui-settings.jpg',checkedPaths:['ui-settings.jpg'],documentsByPath:{'ui-settings.jpg':design}}));
 mockIPC((command,args)=>command==='inspect_images_resilient'?{items:args.paths.map(path=>({id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),failures:[]}:command==='load_editor_photo'?'/demo.jpg':undefined,{shouldMockEvents:true});
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500';document.body.append(host);let root=createRoot(host);
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent.trim()===text),open=async()=>{host.querySelector('[aria-label="界面设置"]').click();await t.waitFor(()=>host.querySelector('.interface-settings-dialog'),'Settings dialog unavailable');};
 const check=text=>[...host.querySelectorAll('.interface-settings-dialog label')].find(label=>label.textContent.trim()===text).querySelector('input');
 const setScale=async value=>{const select=host.querySelector('select[aria-label="界面字号"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,String(value));select.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();};
 try{
  const {default:App}=await import(`/src/App.tsx?interface-settings=${Date.now()}`);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.design-canvas')&&!host.querySelector('[aria-label="项目管理"]').disabled,'Workspace did not restore');
  const before=JSON.stringify(JSON.parse(localStorage.getItem(keys[1])).documentsByPath),font=parseFloat(getComputedStyle(host.querySelector('[aria-label="导出照片"]')).fontSize);
  const initialTheme=document.documentElement.dataset.theme;
  const persistedTheme=localStorage.getItem('yingkuang-theme-v1');
  await open();button(initialTheme==='dark'?'浅色':'深色').click();await t.frame();
  t.assert(document.documentElement.dataset.theme!==initialTheme,'Theme selection was not previewed');
  button('取消').click();await t.frame();
  t.assert(document.documentElement.dataset.theme===initialTheme && localStorage.getItem('yingkuang-theme-v1')===persistedTheme,'Cancelling settings committed a theme preview');
  host.querySelector('.frame-section summary').click();await t.frame();
  t.assert(!host.querySelector('.frame-section').open&&JSON.parse(localStorage.getItem(keys[0])).collapsedFrameSections.includes('spacing'),'Frame section collapse was not saved');
  await open();await setScale(1.3);check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();
  t.assert(!host.querySelector('.watermark-panel')&&getComputedStyle(host.querySelector('.photo-filmstrip')).display!=='none'&&!host.querySelector('.inspector-panel'),'Sidebars did not collapse');
  t.assert(parseFloat(getComputedStyle(host.querySelector('[aria-label="导出照片"]')).fontSize)>font,'UI font size did not increase');
  const resize=async(name,key)=>{
    const bar=host.querySelector('[role=separator][aria-label="'+name+'"]');bar.focus();
    bar.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));await t.frame();
  };
  await open(); t.assert(!host.querySelector('.interface-settings-dialog input[type="number"]'), "Side widths still require a settings form");
  check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();await resize('属性侧栏宽度','Home');
  t.near(host.querySelector('.inspector-panel').getBoundingClientRect().width,280,'Small inspector width setting was ignored',1);
  await open();check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();
  await open();check('独立显示左侧模板与图层').click();check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();
  await resize('左侧面板宽度','End');await resize('属性侧栏宽度','End');
  const widths=JSON.parse(localStorage.getItem(keys[0])); t.assert(widths.libraryWidth===360&&widths.inspectorWidth===420,'Side drag handles do not persist bounded widths');
  const shell=host.querySelector('.app-shell'),workbench=host.querySelector('.workbench');t.assert(shell.scrollWidth<=shell.clientWidth+1&&workbench.scrollWidth<=workbench.clientWidth+1,'Large text or wide sidebars overflow the window');
  t.assert(host.querySelector('.canvas-viewport').clientWidth>=400,'Sidebars starved the canvas');
  t.assert(JSON.stringify(JSON.parse(localStorage.getItem(keys[1])).documentsByPath)===before,'Interface settings changed photo or watermark data');
  const stored=localStorage.getItem(keys[0]);root.unmount();root=createRoot(host);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.app-shell.large-ui-text .frame-section'),'Settings were not restored after restart');
  t.assert(!host.querySelector('.frame-section').open,'Restart forgot frame section collapse');
  await open();button('Vim').click();await t.frame();button('取消').click();await t.frame();t.assert(localStorage.getItem(keys[0])===stored,'Cancelling a keymap change saved the draft');
  for (const name of ['左侧面板宽度','属性侧栏宽度']){
    host.querySelector('[role=separator][aria-label="'+name+'"]').dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));await t.frame();
  }
  const reset=JSON.parse(localStorage.getItem(keys[0]));
  t.assert(reset.libraryWidth===240&&reset.inspectorWidth===332,'Double-click did not reset sidebar widths');
  return {largeTextWorks:true,sidebarsHideAndRestore:true,widePanelsFit:true,photoDocumentUnchanged:true,restartRemembers:true,cancelSafe:true,widthsReset:true,viewportWidth:innerWidth};
 }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
