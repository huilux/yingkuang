(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const preview=await import('/src/TemplatePreview.tsx'),{builtInTemplates}=await import('/src/editor-model.ts');
 const template=structuredClone(builtInTemplates()[0]);template.cover='/demo.jpg?preview-failure-fixture';
 const decode=HTMLImageElement.prototype.decode;let fail=true;
 HTMLImageElement.prototype.decode=function(){return fail&&this.src.includes('preview-failure-fixture')?Promise.reject(Error('Fixture image unavailable')):decode.call(this);};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const render=()=>root.render(React.createElement(preview.TemplatePreviewScope,null,
  React.createElement(preview.TemplatePreviewRetry),
  React.createElement('button',{type:'button','data-template-card':true},React.createElement(preview.TemplatePreview,{template}))));
 try{
  render();await t.waitFor(()=>host.querySelector('.template-preview-error'),'Preview failure remains an endless loading placeholder',1500);
  t.assert(host.textContent.includes('Fixture image unavailable'),'Preview error reason is hidden');
  t.assert(!host.querySelector('[data-template-card] button'),'Preview nested an interactive retry inside the template button');
  await t.waitFor(()=>host.querySelector('[aria-label="重新加载模板预览"]'),'Failed preview has no retry control');
  fail=false;host.querySelector('[aria-label="重新加载模板预览"]').click();await t.waitFor(()=>host.querySelector('img')?.complete,'Retry did not regenerate preview');
  await t.waitFor(()=>!host.querySelector('.template-preview-error')&&!host.querySelector('[aria-label="重新加载模板预览"]'),'Successful retry kept old failure or retry control');
  const broken=structuredClone(template);broken.layouts.landscape.layers[0].fontFamily='YingkuangFontMissing';broken.layouts.landscape.layers[0].source='custom';broken.layouts.landscape.layers[0].customValue='Visible';broken.layouts.landscape.layers[0].visible=true;
  root.render(React.createElement(preview.TemplatePreviewScope,null,React.createElement(preview.TemplatePreviewRetry),React.createElement(preview.TemplatePreview,{template:broken})));await t.waitFor(()=>host.querySelector('.template-preview-error')?.textContent.includes('缺少自定义字体'),'Missing font did not show actionable feedback');
  // Exercise a long, scrollable library instead of mounting every thumbnail.
  host.style.cssText="position:fixed;inset:0;z-index:2500";
  const list=()=>host.querySelector('[data-preview-scroll]');
  const gallery=(count)=>root.render(React.createElement("div",{
    "data-preview-scroll":"", style:{height:"210px",width:"340px",overflowY:"auto"}
  },Array.from({length:count},(_,index)=>React.createElement("div",{key:index,style:{height:"88px"}},
    React.createElement(preview.TemplatePreview,{template,defer:count>12})))));
  gallery(48);
  await t.waitFor(()=>list()?.querySelector(':scope > div:first-child img')?.naturalWidth,'First gallery thumbnail missing');
  t.assert(list().querySelectorAll('img').length<=7&&!list().querySelector(':scope > div:last-child img'),'Offscreen work was not limited');
  list().scrollTop=list().scrollHeight;
  await t.waitFor(()=>list().querySelector(':scope > div:last-child img')?.naturalWidth&&!list().querySelector(':scope > div:first-child img'),'Last thumbnail did not replace offscreen work');
  t.assert(list().querySelectorAll('img').length<=7,'Gallery retained previous viewport bitmaps');
  gallery(5);
  await t.waitFor(()=>list().querySelectorAll('img').length===5,'Returning to a small category lost previews');
  return {failedImageExplained:true,retryRecovers:true,retryHiddenAfterSuccess:true,noNestedRetryButton:true,missingFontExplained:true,largeGalleryBounded:true};
 }finally{HTMLImageElement.prototype.decode=decode;root.unmount();host.remove();}
})();
