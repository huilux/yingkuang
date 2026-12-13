(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const {ContactSheetDialog}=await import('/src/ContactSheetDialog.tsx'),{createDefaultDocument}=await import('/src/editor-model.ts');
 const photos=Array.from({length:5},(_,i)=>({id:`layout-sheet-${i}`,path:`/sheet/${i}.jpg`,fileName:`照片-${i}.jpg`,width:i%2?400:600,height:i%2?600:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}})),documents=Object.fromEntries(photos.map(photo=>[photo.id,createDefaultDocument()]));
 const original=JSON.stringify(documents),host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600;--ui-text-scale:1.3';document.body.append(host);let root;const theme=document.documentElement.dataset.theme,reports=[];
 const button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===text),inside=(node,parent,label)=>{const a=node.getBoundingClientRect(),b=parent.getBoundingClientRect();t.assert(a.width>0&&a.top>=b.top-1&&a.bottom<=b.bottom+1&&a.left>=b.left-1&&a.right<=b.right+1,`${label} is clipped`);};
 const select=async(label,value)=>{const node=host.querySelector(`select[aria-label="${label}"]`);node.value=String(value);node.dispatchEvent(new Event('change',{bubbles:true}));await t.frame();};
 let previewCalls=[],finishPreview,directoryCalls=0,exported;
 function Demo(){const [directory,setDirectory]=React.useState(''),[library,onLibrary]=React.useState({entries:[]}),flush=React.useRef();return React.createElement(ContactSheetDialog,{library,onLibrary,flush,saving:false,onExportDrafts:async()=>{},sets:{all:photos,selected:[],hiddenSelected:0},documents,missing:1,directory,format:'png',quality:92,onDirectory:async()=>{directoryCalls++;setDirectory('/layout/output');},onFormat:()=>{},onQuality:()=>{},onPreview:async(layout,range,page)=>{previewCalls.push({layout,range,page});return new Promise((resolve,reject)=>{finishPreview=(fail=false)=>fail?reject(Error('Old native preview failed')):resolve('/demo.jpg');});},onExport:async(layout,range)=>{exported={layout,range};},onClose:()=>{}});}
 try{
  for(const value of ['dark','light']){document.documentElement.dataset.theme=value;root=createRoot(host);root.render(React.createElement(Demo));await t.waitFor(()=>host.querySelector('.contact-sheet-dialog'),'Contact dialog did not mount');await t.frame();
   const dialog=host.querySelector('.contact-sheet-dialog'),stage=host.querySelector('.contact-sheet-stage'),settings=host.querySelector('.contact-settings-scroll'),footer=dialog.querySelector('footer');
   inside(dialog,host,'Contact dialog at 130% text');inside(footer,dialog,'Fixed contact actions');inside(stage,dialog,'Preview workspace');
   t.assert(stage.clientWidth>=500&&stage.clientHeight>=250,'Settings leave no usable preview workspace');
   await t.waitFor(()=>stage.querySelectorAll('svg image').length===5,'Automatic layout did not include five photos');
   t.assert(host.querySelector('select[aria-label="拼图照片样式"]').value==='template','New drafts must follow the edits');
   await select('拼图照片样式','photo');
   host.querySelector('.contact-custom-grid summary').click();await t.frame();
   await select("常用拼图布局",0);
   await t.waitFor(()=>stage.querySelectorAll('svg image').length===4,'Opening contact sheets did not generate a quick preview');
   t.assert(host.querySelector('select[aria-label="拼图照片范围"]').value==='all','No checked photos incorrectly opens an empty selected range');
   t.assert(previewCalls.length===0,'Opening the dialog automatically starts a full-resolution native job');
   t.assert(host.querySelector('button[aria-label="拼图照片范围"]').textContent==='全部 5 张照片'&&host.querySelector('button[aria-label="拼图输出清晰度"]').textContent==='长边 2400 px','Preset labels contain array commas');
   t.assert(stage.querySelector('svg image').getAttribute('preserveAspectRatio')==='xMidYMid slice','Mixed photo orientations do not fill uniform cells');
   await select('拼图照片填充','contain');t.assert(stage.querySelector('svg image').getAttribute('preserveAspectRatio')==='xMidYMid meet','Full photo option still crops content');
   await select('拼图照片样式','template');await t.waitFor(()=>stage.querySelectorAll('svg image').length===4,'Template quick preview missing');t.assert(!host.querySelector('[aria-label="拼图照片填充"]')&&stage.querySelector('svg image').getAttribute('preserveAspectRatio')==='xMidYMid meet','Template decoration can be cut off by fill');
   await select('拼图照片样式','photo');await t.waitFor(()=>stage.querySelectorAll('svg image').length===4,'Photo-only quick preview missing');
   await select('拼图画布比例',1);await select('拼图输出清晰度',3600);t.assert(host.querySelector('[aria-label="拼图宽度"]').value==='3600'&&host.querySelector('[aria-label="拼图高度"]').value==='3600','Canvas presets did not calculate square output');
   await select('拼图画布比例',6);t.assert(host.querySelector('[aria-label="拼图宽度"]').value==='2025'&&host.querySelector('[aria-label="拼图高度"]').value==='3600','Portrait preset did not keep selected resolution');
   await select('拼图画布比例',0);await select('拼图输出清晰度',2400);

   settings.scrollTop=settings.scrollHeight;await t.frame();inside(stage,dialog,'Preview after scrolling settings');inside(footer,dialog,'Actions after scrolling settings');
   host.querySelector('[aria-label="拼图显示文件名"]').click();await t.frame();
   host.querySelector('[aria-label="下一页拼图"]').click();await t.waitFor(()=>stage.querySelectorAll('svg image').length===1,'Last page quick preview missing');
   t.assert(stage.querySelector('svg text').textContent.startsWith('005'),'Page captions restart at one');
   button('高清预览此页').click();await t.waitFor(()=>finishPreview,'High-resolution preview missing');
   t.assert(previewCalls[0].page===1&&previewCalls[0].range==='all','High-resolution preview always renders the first page');
   t.change(host.querySelector('[aria-label="拼图间隔"]'),40);await t.frame();finishPreview();await t.frame();
   t.assert(!stage.querySelector('.contact-sheet-preview img')&&stage.querySelector('svg'),'An old high-resolution result replaced updated layout');
   finishPreview=undefined;button('高清预览此页').click();await t.waitFor(()=>finishPreview,'Preview cannot regenerate');finishPreview();await t.frame();
   t.assert(stage.querySelector('.contact-sheet-preview img')?.alt.includes('2'),'High-resolution page does not appear in the preview workspace');
   finishPreview=undefined;button('高清预览此页').click();await t.waitFor(()=>finishPreview,'Preview error fixture missing');
   t.assert(host.querySelector('.directory-picker').disabled,'Directory picker overlaps an active native preview');
   t.change(host.querySelector('[aria-label="拼图间隔"]'),41);await t.frame();finishPreview(true);await t.frame();
   t.assert(!host.querySelector('[role="alert"]')?.textContent.includes('Old native preview failed'),'An obsolete preview failure replaced current settings');
   button('选择输出目录').click();await t.waitFor(()=>directoryCalls&&host.querySelector('.directory-picker').textContent.includes('/layout/output'),'Directory selection is blocked by missing output settings');
   t.assert(host.querySelector('#contact-tab-output').getAttribute('aria-selected')==='true','Directory action did not reveal output settings');
   button('预检并导出拼图').click();await t.waitFor(()=>exported,'Export action not reachable');t.assert(exported.range==='all'&&exported.layout.gap===41&&exported.layout.useTemplate===false&&exported.layout.fit==='cover'&&exported.layout.width===2400&&exported.layout.height===1800,'Export did not use current settings');
   t.assert(JSON.stringify(documents)===original,'Preview modified photo documents');
   reports.push({theme:value,largeText:true,automaticPreview:true,lastPage:true,stalePreviewIgnored:true,directoryRecoverable:true,footerVisible:true,independentScroll:true});
   root.unmount();root=undefined;previewCalls=[];finishPreview=undefined;directoryCalls=0;exported=undefined;
  }
  const {ContactSheetPreview}=await import('/src/ContactSheetPreview.tsx'),{defaultContactSheet}=await import('/src/contact-sheet.ts'),recoverable={};
  root=createRoot(host);root.render(React.createElement(ContactSheetPreview,{layout:defaultContactSheet(),photos:[photos[0]],documents:recoverable,startIndex:0}));
  await t.waitFor(()=>host.querySelector('[role="alert"]')?.textContent.includes('编辑记录不可用'),'Quick preview failure is silent');
  recoverable[photos[0].id]=documents[photos[0].id];button('重新加载预览').click();await t.waitFor(()=>host.querySelector('svg image')&&!host.querySelector('[role="alert"]'),'Quick preview failure cannot recover');
  const longPhoto={...photos[0],id:'long-caption',path:'/sheet/'+ 'LongFileName'.repeat(20)+'.jpg'};
  root.render(React.createElement(ContactSheetPreview,{layout:{...defaultContactSheet(),columns:6,rows:6,width:800,height:800,margin:0,gap:0,caption:true},photos:[longPhoto],documents:{[longPhoto.id]:documents[photos[0].id]},startIndex:4}));
  await t.waitFor(()=>host.querySelector('svg image')&&host.querySelector('svg text')?.textContent.endsWith('...'),'Long caption was clipped instead of fitted');
  t.assert(host.querySelector('svg text').textContent.startsWith('005')&&host.querySelector('svg text').getBBox().width<=134,'Caption lost its number or exceeds the cell');
  reports.push({quickPreviewRetry:true,longCaptionsFit:true});return reports;
 }finally{root?.unmount();host.remove();theme===undefined?delete document.documentElement.dataset.theme:document.documentElement.dataset.theme=theme;}
})();
