// Action labels must fit their buttons at the supported window and text sizes.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const {mockIPC,clearMocks}=await import('/node_modules/@tauri-apps/api/mocks.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const {CloseDialog}=await import('/src/CloseDialog.tsx');
  const keys=['yingkuang-session-v2','yingkuang-ui-preferences-v1','yingkuang-personal-profile-v1','yingkuang-recent-projects-v1'],saved=keys.map(key=>[key,localStorage.getItem(key)]);
  const theme=document.documentElement.getAttribute('data-theme'),failures=[],counts={};
  const photos=Array.from({length:2},(_,i)=>({id:`visibility-${i}`,path:`visibility-${i}.jpg`,fileName:`visibility-${i}.jpg`,width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}}));
  const design=createDefaultDocument();delete design.alignments;delete design.distributions;
  design.layers=Array.from({length:3},(_,i)=>({...design.layers[0],id:`visible-${i}`,name:`元素 ${i+1}`,source:'custom',customValue:`Text ${i+1}`,region:'canvas',x:.25+i*.25,y:.5,locked:false,visible:true}));
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600';document.body.append(host);
  const root=createRoot(host),noop=()=>{};
  mockIPC((command,args)=>{
    if(command==='inspect_images_resilient')return {items:photos.filter(photo=>args.paths.includes(photo.path)),failures:[]};
    if(command==='load_editor_photo')return '/demo.jpg';
    if(command==='list_fonts')return {fonts:[],errors:[]};
  },{shouldMockEvents:true});
  let context='';
  const check=(ok,message)=>{if(!ok)failures.push(`${context}: ${message}`);};
  const button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===text);
  const click=async node=>{t.assert(node,'Missing visibility fixture control');node.click();await t.frame();};
  function scan(area){
    const dialogs=[...host.querySelectorAll('[role="dialog"],[role="alertdialog"]')].filter(node=>!node.closest('[inert]'));
    const scope=dialogs.at(-1)??host;
    for(const name of scope.querySelectorAll('.template-card-copy strong'))check(name.scrollWidth<=name.clientWidth+1&&name.scrollHeight<=name.clientHeight+1,`${area}/${name.textContent}: template name truncated`);
    for(const control of scope.querySelectorAll('button,summary')){
      const box=control.getBoundingClientRect();if(!box.width||!box.height||control.closest('[inert]'))continue;
      const closed=control.closest('details:not([open])');
      if(closed&&control!==closed.querySelector('summary'))continue;
      // User-controlled names, metadata, font names and paths have their own ellipsis + full-name affordances.
      if(control.matches('.select-trigger,.directory-picker,.template-card,.photo-open-button,.layer-main,.recent-project-row > button:first-child,.layer-add-options button')||control.querySelector('img'))continue;
      const label=control.textContent.trim()||control.getAttribute('aria-label')||'icon',rects=[];
      const walker=document.createTreeWalker(control,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode,text=node.textContent,start=text.search(/\S/),end=text.trimEnd().length;
        if(start<0||node.parentElement.closest('svg,.visually-hidden,.sr-only'))continue;
        check(parseFloat(getComputedStyle(node.parentElement).fontSize)>0,`${area}/${label}: action text hidden`);
        const range=document.createRange();range.setStart(node,start);range.setEnd(node,end);
        rects.push(...[...range.getClientRects()].filter(rect=>rect.width&&rect.height));
      }
      rects.push(...[...control.querySelectorAll('svg')].map(icon=>icon.getBoundingClientRect()).filter(rect=>rect.width&&rect.height));
      const fits=rect=>rect.left>=box.left-1&&rect.right<=box.right+1&&rect.top>=box.top-1&&rect.bottom<=box.bottom+1;
      check(rects.every(fits),`${area}/${label}: label or icon extends outside button (${Math.round(box.width)} × ${Math.round(box.height)})`);
      check(control.scrollWidth<=control.clientWidth+1,`${area}/${label}: horizontal overflow`);
      check(control.scrollHeight<=control.clientHeight+1,`${area}/${label}: vertical overflow`);
      let scrollableY=false;
      for(let parent=control.parentElement;parent&&host.contains(parent);parent=parent.parentElement){
        const parentStyle=getComputedStyle(parent),bounds=parent.getBoundingClientRect();
        if(['auto','scroll'].includes(parentStyle.overflowY)&&parent.scrollHeight>parent.clientHeight+1)scrollableY=true;
        if(['hidden','clip'].includes(parentStyle.overflowX))check(rects.every(rect=>rect.left>=bounds.left-1&&rect.right<=bounds.right+1),`${area}/${label}: clipped by ${parent.className}`);
        if(!scrollableY&&['hidden','clip'].includes(parentStyle.overflowY))check(rects.every(rect=>rect.top>=bounds.top-1&&rect.bottom<=bounds.bottom+1),`${area}/${label}: vertically clipped by ${parent.className}`);
        // Fixed popovers escape the side panel's clipping boundary.
        if(parentStyle.position==='fixed')break;
      }
      if(control.closest('.header-actions,.filmstrip-toolbar,.canvas-toolbar,footer,.dialog-footer,.export-dialog-footer')){
        check(box.left>=-1&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1,`${area}/${label}: fixed action outside window`);
      }
      counts[area]=(counts[area]??0)+1;
    }
  }
  try{
    const {default:App}=await import(`/src/App.tsx?button-visibility=${Date.now()}`);
    for(const scale of [1,1.15,1.3])for(const mode of ['dark','light']){
      context=`${innerWidth}×${innerHeight}/${scale}/${mode}`;document.documentElement.dataset.theme=mode;
      // Each combination mounts the full app and visits all secondary windows.
      // Keep the existing watchdog per case, including the original assertions.
      window.webkit?.messageHandlers?.regression?.postMessage(JSON.stringify({
        progress: 'button-visibility-regression.js · ' + context,
      }));
      localStorage.setItem(keys[0],JSON.stringify({paths:photos.map(photo=>photo.path),activePath:photos[0].path,checkedPaths:photos.map(photo=>photo.path),documentsByPath:Object.fromEntries(photos.map(photo=>[photo.path,design])),exportSettings:{directory:'/output',range:'selected'},projectInfo:{id:'visibility-project',name:'当前测试项目',path:'/projects/current.yingkuang.json'}}));
      localStorage.setItem(keys[3],JSON.stringify([{path:'/projects/current.yingkuang.json',name:'当前测试项目',openedAt:2},{path:'/projects/other.yingkuang.json',name:'其他测试项目',openedAt:1}]));
      localStorage.setItem(keys[1],JSON.stringify({version:1,textScale:scale,libraryVisible:true,inspectorVisible:true,libraryWidth:180,inspectorWidth:280}));
      localStorage.removeItem(keys[2]);
      root.render(React.createElement(App,{key:context}));await t.waitFor(()=>host.querySelectorAll('.photo-row').length===2&&!host.querySelector('[aria-label="项目管理"]').disabled,'Visibility app did not restore');
      check(host.querySelector('[aria-label="导出照片"]').textContent.trim()==='导出 2 张','Export label looks truncated');
      check(host.querySelector('.library-batch-button').textContent.trim()==='同步到 1 张','Batch-copy label looks truncated');
      scan('workspace');
      await t.photoActionMenu(host,'更多照片导入方式');scan('import menu');await click(host.querySelector('summary[aria-label="更多照片导入方式"]'));
      await t.photoActionMenu(host,'更多照片移除操作');scan('remove menu');await click(host.querySelector('.library-clear-button'));scan('remove confirmation');await click(button('取消'));
      await click(host.querySelector('.library-batch-button'));scan('batch copy');await click(button('整套画布'));scan('whole canvas');await click(button('取消'));
      await click(host.querySelector('#tab-watermark'));await click(host.querySelector('.selection-toolbar button'));
      scan('watermark common');await t.watermarkPage(host,'排版');scan('watermark layout');
      check(host.querySelector('.basic-alignment-actions').getBoundingClientRect().bottom<=host.querySelector('.selected-layer-panel').getBoundingClientRect().bottom+1,'Frequent alignment buttons require scrolling');
      const distributionStyle=getComputedStyle(host.querySelector('.distribution-controls'));
      check(distributionStyle.backgroundColor==='rgba(0, 0, 0, 0)'&&parseFloat(distributionStyle.borderTopWidth)===0,'Distribution has a separate card background or border');
      await click(host.querySelector('[aria-label="选择图层 元素 1"]'));await t.watermarkPage(host,'排版');scan('single watermark layout');
      check(!host.querySelector('.watermark-more-layout'),'Redundant more-layout disclosure remains');
      for(const count of ['2','3','4','5']){const select=host.querySelector('select[aria-label="等分定位"]');select.value=count;select.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();scan(`fraction positions ${count}`);}
      await click(button('添加水印'));scan('watermark picker');await click(host.querySelector('[aria-label="关闭参数选择"]'));
      await click(button('裁切与旋转'));await t.waitFor(()=>host.querySelector('.crop-dialog'),'Visibility crop missing');scan('crop');await click(host.querySelector('[aria-label="取消裁切"]'));
      await t.openExport(host,'selected');scan('export');await click(button('管理预设'));scan('export preset management');
      await click(host.querySelector('.export-compression summary'));scan('compression');await click(host.querySelector('[data-export-close]'));
      await click(host.querySelector('[aria-label="个人署名与签名库"]'));scan('personal profile');await click(button('取消'));
      await click(host.querySelector('[aria-label="界面设置"]'));scan('interface settings');await click(button('取消'));
      await click(host.querySelector('[aria-label="项目管理"]'));scan('project');
      await click(host.querySelector('summary[aria-label="当前项目更多操作"]'));scan('current project menu');
      await click(host.querySelector('[aria-label="删除当前项目文件"]'));scan('project delete confirmation');await click(button('取消删除'));
      await click(host.querySelector('summary[aria-label="项目操作 当前测试项目"]'));scan('current recent menu');
      await click(host.querySelector('summary[aria-label="项目操作 其他测试项目"]'));scan('recent project menu');
      await click(host.querySelector('[aria-label="关闭项目窗口"]'));
      await click(host.querySelector('#tab-template'));scan('template actions');await click(button('管理模板库'));await t.waitFor(()=>host.querySelector('.template-manager'),'Template library did not load');scan('template manager');
      await click(host.querySelector('.template-manager-toolbar-actions button[aria-expanded]'));scan('template updates');await click(host.querySelector('[aria-label="关闭模板库"]'));
      await click(host.querySelector('[aria-label="拼图"]'));await t.waitFor(()=>host.querySelector('.contact-sheet-dialog'),'Contact sheet did not load');scan('collage layout');await click(host.querySelector('#contact-tab-output'));scan('collage output');await click(host.querySelector('[aria-label="关闭拼图窗口"]'));
      await click(host.querySelector('[aria-label="打开成品预览"]'));scan('result preview');await click(host.querySelector('.result-preview [aria-label="返回编辑"]')??button('返回编辑'));
      for(const kind of ['dirty','busy','recovery']){
        root.render(React.createElement('div',{style:{'--ui-text-scale':scale}},React.createElement(CloseDialog,{kind,busy:false,waiting:false,exporting:true,canSave:true,error:'',onCancel:noop,onDiscard:noop,onSave:noop,onWait:noop})));await t.frame();scan(`close ${kind}`);
      }
    }
    t.assert(!failures.length,JSON.stringify({failures,counts}));
    return {counts,scales:[1,1.15,1.3],bothThemes:true,viewport:[innerWidth,innerHeight],actionLabelsAndIconsContained:true,fixedActionsVisible:true};
  }finally{root.unmount();host.remove();clearMocks();saved.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));theme===null?delete document.documentElement.dataset.theme:document.documentElement.dataset.theme=theme;}
})();
