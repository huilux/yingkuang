(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const {emit}=await import("/node_modules/@tauri-apps/api/event.js");
  const {mockIPC,mockWindows,clearMocks} = await import("/node_modules/@tauri-apps/api/mocks.js");
  const {React,createRoot} = await t.testReact();
  const key = "yingkuang-session-v2", original = localStorage.getItem(key);
  localStorage.setItem(key, '{"paths":[]}');
  mockWindows("main");
  let closed=0;
  let large = true, inspections = 0, stop;
  const gate = new Promise(resolve => {stop=resolve;});
  mockIPC(async (command,args) => {
    if (command==="plugin:window|destroy") { closed++;return; }
    if (command === "plugin:dialog|open") return large ? Array.from({length:10001},(_,i)=>"/synthetic/"+i+".jpg") : ["/fresh.jpg"];
    if (command === "inspect_images_resilient") {
      inspections++;
      if (large) await gate;
      const path=args.paths[0];
      return {items:[{id:path,path,fileName:path,width:600,height:400,megapixels:.24,thumbnailDataUrl:"/demo.jpg",metadata:{}}],failures:[]};
    }
    if (command === "load_editor_photo") return "/demo.jpg";
  },{shouldMockEvents:true});
  const host=document.createElement("div");
  document.body.append(host);
  let root=createRoot(host);
  const query=s=>host.querySelector(s);
  const button=text=>[...host.querySelectorAll("button")].find(el=>el.textContent.trim()===text);
  try {
    const {default:App}=await import("/src/App.tsx?capacity="+Date.now());
    root.render(React.createElement(App));
    await t.waitFor(()=>query('[aria-label="项目管理"]:enabled'),"Empty workspace was not ready");
    button("导入照片").click();
    await t.waitFor(()=>query(".capacity-dialog")||inspections,"No response to large selection",12000);
    const panel=query(".capacity-dialog");
    t.assert(!inspections&&panel,"Started reading an unsaveable album before showing capacity");
    t.assert(["32 MiB","64 MiB","分批"].every(text=>panel.innerText.includes(text)),"Size limits or split guidance missing");
    const gap=parseFloat(getComputedStyle(panel.querySelector(".capacity-warning")).rowGap);
    await emit("tauri://close-requested");
    await t.frame();
    button("完成后退出")?.click();
    await t.waitFor(()=>closed===1,"The close guard was waiting on an inaccessible capacity dialog");
    t.assert(inspections===0&&gap>0&&gap%4===0,"The warning must use the form spacing scale and not inspect after close");
    // The test window mocks destroy. Start a fresh instance for the cancel path.
    root.unmount();root=createRoot(host);
    root.render(React.createElement(App));
    await t.waitFor(()=>query('[aria-label="项目管理"]:enabled'),"Reopen failed");
    button("导入照片").click();
    await t.waitFor(()=>query(".capacity-dialog"),"Missing warning on reopen");
    query(".capacity-dialog footer button.secondary").click();
    await t.waitFor(()=>!query(".capacity-dialog")&&query('[aria-label="项目管理"]:enabled'),"Cancelling left import busy");
    t.assert(inspections===0&&!JSON.parse(localStorage.getItem(key)).paths.length,"Cancel changed the previous workspace");
    large=false;
    button("导入照片").click();
    await t.waitFor(()=>query(".photo-row")&&!query(".import-progress"),"Normal import blocked after returning");
    t.assert(inspections===1,"An abandoned album was inspected later");
    return {excessBeforeRead:true,existingWorkspacePreserved:true,importAgain:true};
  } finally {
    root.unmount(); stop(); host.remove(); clearMocks();
    if (original===null) localStorage.removeItem(key);else localStorage.setItem(key,original);
  }
})();
