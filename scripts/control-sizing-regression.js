// Render real controls with generated data; check desktop typography and long labels.
(async()=>{
  const t=await import('/scripts/konva-test-utils.js');
  const resource=name=>performance.getEntriesByType('resource').find(e=>e.name.includes(`/deps/${name}.js?`)).name;
  const {default:React}=await import(resource('react'));
  const {default:{createRoot}}=await import(resource('react-dom_client'));
  const {LayerInspector}=await import('/src/LayerInspector.tsx');
  const {PersonalProfileDialog}=await import('/src/PersonalProfileDialog.tsx');
  const {ProjectDialog}=await import('/src/ProjectDialog.tsx');
  const {createDefaultDocument}=await import('/src/editor-model.ts');
  const host=document.createElement('div');host.style.cssText='position:fixed;inset:0;z-index:9000;display:flex;justify-content:flex-end;background:var(--bg-app)';document.body.append(host);
  const root=createRoot(host),originalTheme=document.documentElement.getAttribute('data-theme');
  const failures=[],measurements=[],actions=[];
  const check=(condition,message)=>{if(!condition)failures.push(message);};
  const font=(element,size,label)=>{const actual=getComputedStyle(element).fontSize;check(actual===`${size}px`,`${label}: ${actual}, expected ${size}px`);};
  const render=async node=>{root.render(null);await t.frame();root.render(node);await t.frame();};
  const noop=()=>{};
  const longName='LongNameWithoutSpaces'.repeat(5),photo={id:'sizing',path:'',fileName:'fixture.jpg',width:600,height:400,megapixels:.24,thumbnailDataUrl:'/demo.jpg',metadata:{}};
  const design=createDefaultDocument();delete design.distributions;delete design.alignments;
  design.layers=Array.from({length:5},(_,i)=>({...design.layers[0],id:`size-${i}`,name:i?`元素${i}`:longName,source:'custom',customValue:`Item ${i}`,fontFamily:'Space Mono',region:'canvas',x:.15+i*.15,y:.5,visible:true,locked:false}));
  const originalDocument=JSON.stringify(design);
  const inspectorProps={photo,onOpenProfile:noop,onGroup:()=>actions.push('group'),onUngroup:()=>actions.push('ungroup'),onEditGroup:()=>actions.push('edit'),onSelect:noop,onSelectionChange:noop,onPatch:noop,onAdd:noop,onDelete:noop,onStart:noop,onEnd:noop,onOverride:noop,onArrange:noop,onRange:noop,onClearRange:noop};
  try{
    for(const theme of ['dark','light']){
      document.documentElement.dataset.theme=theme;
      // 298px is the inspector width at the application's minimum desktop window.
      for(const width of [298,332])for(const state of ['single','multiple','grouped','editing','locked']){
        const grouped=['grouped','editing','locked'].includes(state),locked=state==='locked';
        const current={...design,layers:design.layers.map(layer=>({...layer,...(grouped?{groupId:'group'}:{}),locked}))};
        const selectedIds=state==='single'?[current.layers[0].id]:current.layers.map(layer=>layer.id);
        await render(React.createElement('aside',{className:'inspector-panel',style:{width,height:'100%',flex:'none'}},React.createElement('div',{className:'inspector-tabs'}),React.createElement(LayerInspector,{...inspectorProps,document:current,selectedIds,editingGroupId:state==='editing'?'group':undefined})));
        const panel=host.querySelector('.selected-layer-panel'),group=panel.querySelector('.group-controls');
        const buttons=[...group?.querySelectorAll('button')??[]],lock=panel.querySelector('.layer-lock-action');
        check(state!=='single'||!group,'Single selection retains an empty group toolbar');
        for(const button of buttons){
          font(button,12,`${theme}/${width}/${state}/${button.textContent}`);
          check(button.scrollWidth<=button.clientWidth+1,'Group label overflows its button');
          const height=button.getBoundingClientRect().height;
          check(height===34,`Unexpected ${state} group button height: ${height}`);
        }
        check(panel.scrollWidth<=panel.clientWidth+1,'Inspector has horizontal overflow');
        const title=panel.querySelector('h2'),remove=panel.querySelector('.danger-action');
        check(title.getBoundingClientRect().right<=remove.getBoundingClientRect().left-6,'Long selection title crowds the delete action');
        const row=host.querySelector('.layer-row'),name=row.querySelector('strong');
        check(name.getBoundingClientRect().right<=row.querySelector('.layer-visibility').getBoundingClientRect().left,'Long layer name overlaps lock/visibility controls');
        check(name.textContent.includes(longName),'Layer name was truncated in the document instead of presentation');
        if(state==='multiple'){buttons[0].click();await t.frame();}
        if(state==='locked')check(buttons[0].disabled&&lock.getAttribute('aria-pressed')==='true'&&!lock.disabled,'Locked selection lost its disabled fields or unlock action');
        const action=buttons[0]??lock;
        measurements.push({theme,width,state,font:getComputedStyle(action).fontSize,height:action.getBoundingClientRect().height});
      }
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=80;canvas.getContext('2d').fillText('Signature',10,40);
      const signature={id:'generated',name:longName,dataUrl:canvas.toDataURL()};
      const profile={version:1,name:'Ming',copyright:'© Ming',activeSignatureId:signature.id,signatures:[signature]};
      const profileBefore=JSON.stringify(profile);
      await render(React.createElement(PersonalProfileDialog,{profile,error:'',onSave:noop,onReset:noop,onClose:noop}));
      font(host.querySelector('h2'),16,'Personal profile title');
      for(const element of host.querySelectorAll('.field,.text-input,.signature-card button'))font(element,12,'Personal profile field/card');
      const card=host.querySelector('.signature-card');check(card.scrollWidth<=card.clientWidth+1,'Signature card overflows horizontally');
      check(card.querySelector('span').textContent===longName&&JSON.stringify(profile)===profileBefore,'Signature display changed stored data');
      const recent=[{name:longName,path:'/projects/'+longName+'.yingkuang.json',updatedAt:1}];
      let opened;
      await render(React.createElement(ProjectDialog,{dependencies:{missingOriginals:0,customFonts:[],personalFields:[]},onLocate:noop,onApplyRelink:noop,onCancelRelink:noop,onPortable:noop,dirty:false,busy:false,reading:false,status:'',error:'',recent,onSave:noop,onOpen:path=>{opened=path;},onNew:noop,onRemoveRecent:noop,onCancelRead:noop,onClose:noop}));
      const recentTitle=host.querySelector('.recent-projects h3'),recentButton=host.querySelector('.recent-projects button'),name=recentButton.querySelector('strong');
      font(recentTitle,14,'Recent projects heading');font(recentButton,13,'Recent project action');
      check(host.querySelector('.compact-dialog-body').scrollWidth<=host.querySelector('.compact-dialog-body').clientWidth+1,'Long project name creates horizontal scrolling');
      check(recentButton.scrollWidth<=recentButton.clientWidth+1,'Long project name overlaps its remove action');
      const remove=host.querySelector('.recent-projects .icon-button').getBoundingClientRect();
      check(remove.width===28&&remove.height===28,'Recent project remove button stretches to the row height');
      check(name.textContent===longName&&name.title===longName,'Truncated project name is not available in full');
      recentButton.click();await t.frame();check(opened===recent[0].path,'Project display changed the path passed to open');
    }
    check(JSON.stringify(design)===originalDocument&&actions.length===4&&actions.every(action=>action==='group'),'Control styling changed layer data or group actions');
    t.assert(!failures.length,JSON.stringify({failures,measurements}));
    return {measurements,consistentGroupSizing:true,singleAndLockedStates:true,profileTypography:true,recentProjectTypography:true,longNamesContained:true,documentAndProjectPathsPreserved:true,bothThemes:true};
  }finally{root.unmount();host.remove();if(originalTheme===null)delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=originalTheme;}
})();
