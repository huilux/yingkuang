(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client'));
 const preview=await import('/src/TemplatePreview.tsx'),{builtInTemplates}=await import('/src/editor-model.ts');
 const template=structuredClone(builtInTemplates()[0]);template.cover='/demo.jpg?preview-failure-fixture';
 const decode=HTMLImageElement.prototype.decode;let fail=true;
 HTMLImageElement.prototype.decode=function(){return fail&&this.src.includes('preview-failure-fixture')?Promise.reject(Error('Fixture image unavailable')):decode.call(this);};
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const render=()=>root.render(React.createElement('button',{type:'button'},React.createElement(preview.TemplatePreview,{template})));
 try{
  render();await t.waitFor(()=>host.querySelector('.template-preview-error'),'Preview failure remains an endless loading placeholder',1500);
  t.assert(host.textContent.includes('Fixture image unavailable'),'Preview error reason is hidden');
  t.assert(!host.querySelector('.template-preview-error button'),'Preview nested an interactive retry inside the template button');
  fail=false;preview.retryTemplatePreviews();await t.waitFor(()=>host.querySelector('img')?.complete,'Retry did not regenerate preview');
  t.assert(!host.querySelector('.template-preview-error'),'Successful retry kept old failure');
  const broken=structuredClone(template);broken.layouts.landscape.layers[0].fontFamily='YingkuangFontMissing';broken.layouts.landscape.layers[0].source='custom';broken.layouts.landscape.layers[0].customValue='Visible';broken.layouts.landscape.layers[0].visible=true;
  root.render(React.createElement(preview.TemplatePreview,{template:broken}));await t.waitFor(()=>host.querySelector('.template-preview-error')?.textContent.includes('缺少自定义字体'),'Missing font did not show actionable feedback');
  return {failedImageExplained:true,retryRecovers:true,noNestedRetryButton:true,missingFontExplained:true};
 }finally{HTMLImageElement.prototype.decode=decode;root.unmount();host.remove();}
})();
