(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
 const {default:React}=await import(resource('react')),{default:{createRoot}}=await import(resource('react-dom_client')),{ColorControl}=await import('/src/ColorControl.tsx');
 const source=document.createElement('canvas');source.width=100;source.height=60;const ctx=source.getContext('2d');ctx.fillStyle='#FF0000';ctx.fillRect(0,0,100,60);ctx.fillStyle='#0000FF';ctx.fillRect(60,0,40,60);
 const photo={id:'colors',thumbnailDataUrl:source.toDataURL()},host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:2600;padding:30px;background:var(--bg-panel)';document.body.append(host);const root=createRoot(host);let color='#FFFFFF',changes=0;
 function Demo(){const [value,setValue]=React.useState(color);return React.createElement('div',{className:'watermark-style-pair',style:{width:'300px'}},React.createElement('label',{className:'field'},'字重'),React.createElement(ColorControl,{label:'测试颜色',photo,value,onChange:value=>{color=value;changes++;setValue(value);}}));}
 try{
  root.render(React.createElement(Demo));await t.waitFor(()=>host.querySelector('.color-hex'),'Color input missing');await t.frame();const input=host.querySelector('.color-hex');
  t.assert(input.getBoundingClientRect().width>=75,'HEX colour is clipped by compact inspector styles');
  input.focus();t.change(input,'#abc');await t.frame();input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await t.frame();t.assert(color==='#AABBCC'&&changes===1,`HEX was not committed once: ${color}, ${changes}, ${input.value}`);
  input.focus();t.change(input,'#123');await t.frame();input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();t.assert(color==='#AABBCC'&&changes===1&&input.value==='#AABBCC','Escape changed the colour');
  input.focus();t.change(input,'#xyz');await t.frame();input.blur();await t.frame();t.assert(color==='#AABBCC'&&host.querySelector('[role="alert"]'),'Invalid HEX changed colour or lacks feedback');
  host.querySelector('.photo-color-picker summary').click();await t.waitFor(()=>host.querySelectorAll('.photo-palette button').length===2,'Photo palette did not generate');
  host.querySelector('[aria-label="使用照片配色 #FF0000"]').click();await t.frame();t.assert(color==='#FF0000','Palette selection did not apply');
  const canvas=host.querySelector('.photo-color-sample canvas');canvas.focus();canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));await t.frame();canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await t.frame();t.assert(color==='#FF0000','Keyboard colour sampling failed');
  const bounds=canvas.getBoundingClientRect();canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:bounds.left+bounds.width*.8,clientY:bounds.top+bounds.height*.5}));await t.frame();t.assert(color==='#0000FF','Photo-point sampling chose the wrong colour');
  const before=changes;root.render(React.createElement(ColorControl,{label:'多选颜色',value:'#FF0000',mixed:true,onChange:()=>{changes++;}}));await t.frame();const mixed=host.querySelector('.color-hex');mixed.focus();t.change(mixed,'#123');await t.frame();mixed.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await t.frame();mixed.focus();mixed.blur();await t.frame();
  t.assert(changes===before&&mixed.value==='','Cancelling a mixed colour unified the original colours');
  return {hexValidation:true,cancelSafe:true,palette:true,pointerSampling:true,keyboardSampling:true};
 }finally{root.unmount();host.remove();}
})();
