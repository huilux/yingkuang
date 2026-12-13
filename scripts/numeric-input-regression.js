(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const resource=name=>performance.getEntriesByType('resource').find(entry=>entry.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {NumericInput}=await import('/src/NumericInput.tsx');
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2500;background:var(--bg-panel);padding:30px';document.body.append(host);const root=createRoot(host);
  const commits=[],previews=[];
  const input=()=>host.querySelector('input');
  const render=(value,extra={})=>root.render(React.createElement(NumericInput,{label:'参数数值',value,min:0,max:100,normalize:next=>Math.round(next*10)/10,onCommit:next=>{commits.push(next);render(next,extra);},...extra}));
  const key=key=>input().dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  try{
    render(21.375);await t.waitFor(input,'Numeric input missing');input().focus();input().blur();await t.frame();
    t.assert(commits.length===0&&input().value==='21.375','Focusing an untouched imported value rounded and rewrote it');
    render(130);await t.frame();input().focus();input().blur();await t.frame();
    t.assert(commits.length===0&&input().value==='130','Focusing an untouched value outside the UI range clamped the document');
    render(10);await t.frame();input().focus();render(20);await t.frame();
    t.assert(input().value==='10','External update changed the focused draft');
    input().blur();await t.frame();
    t.assert(commits.length===0&&input().value==='20','An untouched old draft overwrote a newer external value');
    input().focus();t.change(input(),8.64);await t.frame();key('Enter');await t.frame();
    t.assert(commits.length===1&&commits[0]===8.6&&input().value==='8.6','Explicit numeric edit was not normalized and committed once');
    input().focus();t.change(input(),50);await t.frame();key('Escape');await t.frame();
    t.assert(commits.length===1&&input().value==='8.6','Escape committed a numeric draft');
    input().focus();t.change(input(),'');await t.frame();input().blur();await t.frame();
    t.assert(commits.length===1&&input().value==='8.6','Empty numeric draft changed the stored value');
    render(8.6,{isValid:next=>next<=90});await t.frame();input().focus();t.change(input(),99);await t.frame();input().blur();await t.frame();
    t.assert(commits.length===1&&input().value==='8.6','Rejected numeric input changed the stored value');
    const live=next=>{previews.push(next);render(next,{onPreview:live});};
    render(8.6,{onPreview:live});await t.frame();input().focus();t.change(input(),30);await t.frame();
    t.assert(previews.at(-1)===30,'Live preview no longer updates');key('Escape');await t.frame();
    t.assert(previews.at(-1)===8.6&&commits.length===1,'Cancelling a live preview did not restore its initial value');
    return {untouchedFractionPreserved:true,untouchedLegacyRangePreserved:true,externalUpdatePreserved:true,explicitEditCommittedOnce:true,cancelDraft:true,emptyDraft:true,invalidDraft:true,livePreviewRollback:true};
  }finally{root.unmount();host.remove();}
})();
