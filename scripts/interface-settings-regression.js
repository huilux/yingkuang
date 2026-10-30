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
  const before=JSON.stringify(JSON.parse(localStorage.getItem(keys[1])).documentsByPath),font=parseFloat(getComputedStyle(button('导出')).fontSize);
  host.querySelector('.frame-section summary').click();await t.frame();
  t.assert(!host.querySelector('.frame-section').open&&JSON.parse(localStorage.getItem(keys[0])).collapsedFrameSections.includes('appearance'),'Frame section collapse was not saved');
  await open();await setScale(1.3);check('显示左侧面板').click();check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();
  t.assert(getComputedStyle(host.querySelector('.watermark-panel')).display==='none'&&getComputedStyle(host.querySelector('.photo-filmstrip')).display!=='none'&&getComputedStyle(host.querySelector('.inspector-panel')).display==='none','Sidebars did not collapse');
  t.assert(parseFloat(getComputedStyle(button('导出')).fontSize)>font,'UI font size did not increase');
  await open();check('显示属性侧栏').click();t.change(host.querySelector('[aria-label="属性侧栏宽度"]'),280);await t.frame();button('保存界面设置').click();await t.frame();
  t.near(host.querySelector('.inspector-panel').getBoundingClientRect().width,280,'Small inspector width setting was ignored',1);
  await open();check('显示属性侧栏').click();button('保存界面设置').click();await t.frame();
  await open();check('显示左侧面板').click();check('显示属性侧栏').click();t.change(host.querySelector('[aria-label="左侧面板宽度"]'),360);t.change(host.querySelector('[aria-label="属性侧栏宽度"]'),420);await t.frame();button('保存界面设置').click();await t.frame();
  const shell=host.querySelector('.app-shell'),workbench=host.querySelector('.workbench');t.assert(shell.scrollWidth<=shell.clientWidth+1&&workbench.scrollWidth<=workbench.clientWidth+1,'Large text or wide sidebars overflow the window');
  t.assert(host.querySelector('.canvas-viewport').clientWidth>=400,'Sidebars starved the canvas');
  t.assert(JSON.stringify(JSON.parse(localStorage.getItem(keys[1])).documentsByPath)===before,'Interface settings changed photo or watermark data');
  const stored=localStorage.getItem(keys[0]);root.unmount();root=createRoot(host);root.render(React.createElement(App));await t.waitFor(()=>host.querySelector('.app-shell.large-ui-text'),'Settings were not restored after restart');
  t.assert(!host.querySelector('.frame-section').open,'Restart forgot frame section collapse');
  await open();t.change(host.querySelector('[aria-label="左侧面板宽度"]'),1);await t.frame();button('保存界面设置').click();await t.waitFor(()=>host.querySelector('.interface-settings-dialog [role="alert"]'),'Invalid width was not explained');t.assert(localStorage.getItem(keys[0])===stored,'Invalid draft replaced valid settings');button('取消').click();await t.frame();
  return {largeTextWorks:true,sidebarsHideAndRestore:true,widePanelsFit:true,photoDocumentUnchanged:true,restartRemembers:true,invalidDraftSafe:true,viewportWidth:innerWidth};
 }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));}
})();
