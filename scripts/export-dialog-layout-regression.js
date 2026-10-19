(async()=>{
 const t=await import('/scripts/konva-test-utils.js'),resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const {ContactSheetDialog}=await import('/src/ContactSheetDialog.tsx'),{ExportHistoryDialog}=await import('/src/ExportHistoryDialog.tsx');
 const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600;--ui-text-scale:1.3';document.body.append(host);const root=createRoot(host),theme=document.documentElement.dataset.theme;
 const fit=selector=>{const dialog=host.querySelector(selector),bounds=dialog.getBoundingClientRect(),footer=dialog.querySelector('footer').getBoundingClientRect(),body=dialog.querySelector('.compact-dialog-body');t.assert(bounds.top>=12&&bounds.bottom<=innerHeight-12,`${selector} clipped at 130% text: ${bounds.top}..${bounds.bottom} of ${innerHeight}`);t.assert(footer.bottom<=innerHeight-12&&footer.top>=bounds.top,'Footer actions outside viewport');t.assert(body.clientHeight>120,'Dialog content has no usable scroll area');return body.scrollHeight>body.clientHeight;};
 const tasks=Array.from({length:20},(_,i)=>({version:1,id:`layout-${i}`,createdAt:Date.now(),updatedAt:Date.now(),status:'paused',names:['联系表'],paths:[['a']],outcomes:[['pending']]}));const reports=[];
 try{
  for(const value of ['dark','light']){document.documentElement.dataset.theme=value;
   root.render(React.createElement(ContactSheetDialog,{selected:5,total:5,missing:0,directory:'/layout/output',format:'png',quality:92,onDirectory:()=>{},onFormat:()=>{},onQuality:()=>{},onPreview:async()=>'',onExport:async()=>{},onClose:()=>{}}));await t.frame();const contactScroll=fit('.contact-sheet-dialog');if(innerHeight<=760)t.assert(contactScroll,'Contact form did not scroll within its viewport');
   root.render(React.createElement(ExportHistoryDialog,{history:{open:true,setOpen:()=>{},tasks,error:'',loading:false,refresh:()=>{},remove:()=>{},clear:()=>{}},busy:false,onResume:()=>{}}));await t.frame();t.assert(fit('.export-history-dialog'),'Long history did not scroll');reports.push({theme:value,largeText:true,contactFits:true,historyScrolls:true,footerVisible:true});
  }return reports;
 }finally{root.unmount();host.remove();theme===undefined?delete document.documentElement.dataset.theme:document.documentElement.dataset.theme=theme;}
})();
