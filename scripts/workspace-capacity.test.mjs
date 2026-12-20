import test from "node:test";
import assert from "node:assert/strict";
import {createDefaultDocument} from "../src/editor-model.ts";
import {encodePhotoProject} from "../src/project-files.ts";

const mib=1024*1024;
const bytes=value=>new TextEncoder().encode(value).byteLength;
const api=()=>import("../src/workspace-capacity.ts");

test("capacity thresholds report the exact inclusive project, session and photo limits", async () => {
  const {capacityRisk} = await api();
  for (const [key,limit] of [["project",32*mib],["recovery",64*mib],["count",10000]]) {
    const value=n=>capacityRisk({project:0,recovery:0,count:0,[key]:n});
    assert.equal(value(Math.floor(limit*.8)),undefined);
    assert.equal(value(limit-1),"near");
    assert.equal(value(limit),"near");
    assert.equal(value(limit+1),"over");
  }
});

test("a batch estimate counts UTF-8 document keys and preserves local-only recovery data",async()=>{
  const {batchCapacity}=await api();
  const doc=createDefaultDocument(), path='/a/样张"\\😀.jpg', other='/b/second.jpg';
  const current={
    paths:[path,other],activePath:path,checkedPaths:[path],documentsByPath:{[path]:doc,[other]:doc},
    projectInfo:{id:"a",name:"相册",path:"/album"},sourceRevisionsByPath:{[path]:"r1"},
    templateIdsByPath:{[path]:"old"},overridesByPath:{[path]:{iso:"ISO200"}},
  };
  const update=structuredClone(doc);
  update.layers[0].customValue="中文\nnew";
  const overrides={iso:"ISO800",profileName:"private", "brandMark:maker":"private"};
  const next={...current,documentsByPath:{...current.documentsByPath,[path]:update},
    templateIdsByPath:{[path]:"new"},overridesByPath:{[path]:overrides}};
  const estimate=batchCapacity(current,[{photo:{path,overrides},document:update,templateId:"new"}]);
  assert.equal(estimate.project,bytes(encodePhotoProject(next,"相册","a").content));
  assert.equal(estimate.recovery,bytes(JSON.stringify(next)));
  assert.equal(current.documentsByPath[path],doc);
  assert.equal(current.overridesByPath[path].iso,"ISO200");
});

test("import estimate includes existing edits, counts each path once and uses the larger orientation",async()=>{
  const {importCapacity,capacityRisk}=await api();
  const doc=createDefaultDocument(), big=structuredClone(doc);
  big.layers[0].customValue="大".repeat(900);
  const current={paths:["kept"],checkedPaths:[],documentsByPath:{kept:doc}};
  const photos=Array.from({length:5000},(_,i)=>"/长路径/照片"+i+".jpg");
  const result=importCapacity(current,["kept",...photos,photos[42]],{id:"t",layouts:{landscape:doc,portrait:big}});
  const small=importCapacity(current,photos,{id:"t",layouts:{landscape:doc,portrait:doc}});
  assert.equal(result.count,photos.length+1);
  assert.ok(result.project-small.project>photos.length*2600);
  assert.equal(current.paths.length,1);
  const excess=importCapacity(current,[...photos,...photos.map(s=>s+"b")],{id:"t",layouts:{landscape:doc,portrait:big}});
  assert.equal(capacityRisk(excess),"over");
});

test("the capacity estimate accepts a normalized free-distribution document", async()=>{
  const {batchCapacity}=await api();
  const doc=createDefaultDocument();delete doc.alignments;
  doc.layers=[.13,.42,.77].map((x,i)=>({...doc.layers[0],region:"canvas",source:"shape",
    shapeOptions:{kind:"line",width:17,height:3},id:"s"+i,x,y:.5,visible:true}));
  doc.distributions=[{axis:"x",layerIds:doc.layers.map(l=>l.id),free:{anchor:.45,span:.65}}];
  const photo={id:"p",width:6000,height:4000,metadata:{},path:"/samples/1.jpg"};
  const current={paths:[photo.path],projectInfo:{id:"a",name:"相册",path:""},
    documentsByPath:{},templateIdsByPath:{},overridesByPath:{}};
  const next={...current,documentsByPath:{[photo.path]:doc},templateIdsByPath:{[photo.path]:"t"}};
  const estimate=batchCapacity(current,[{photo,document:doc,templateId:"t"}]);
  assert.equal(estimate.project,bytes(encodePhotoProject(next,"相册","a").content));
  assert.equal(estimate.recovery,bytes(JSON.stringify(next)));
});

test("external output disk warnings use the real output estimate", async()=>{
  const {outputDiskRisk} = await api();
  assert.equal(outputDiskRisk(2 * 1024 * 1024 * 1024, 100_000_000, "jpeg"), undefined);
  const warning = outputDiskRisk(10 * 1024 * 1024, 20_000_000, "jpeg");
  assert.equal(warning?.requiredBytes, 64 * mib);
  assert.equal(warning?.availableBytes, 10 * 1024 * 1024);
  const larger = outputDiskRisk(10 * 1024 * 1024, 100_000_000, "jpeg");
  assert.equal(larger?.requiredBytes, 100_000_000);
  assert.ok(outputDiskRisk(10 * 1024 * 1024, 20_000_000, "png"));
});
