(async()=>{
 const t=await import('/scripts/konva-test-utils.js');
 const {removeRetiredExportRecords}=await import('/src/retired-storage.ts');
 const legacyName='yingkuang-export-history-v1',otherName='yingkuang-retired-storage-check';
 const session=localStorage.getItem('yingkuang-session-v2'),databases=[];
 const open=(name,upgrade)=>new Promise((resolve,reject)=>{
  const request=indexedDB.open(name,1);
  request.onupgradeneeded=()=>upgrade?.(request.result);
  request.onsuccess=()=>{databases.push(request.result);resolve(request.result);};request.onerror=()=>reject(request.error);
 });
 const transaction=(db,mode,operation)=>new Promise((resolve,reject)=>{
  const tx=db.transaction('records',mode);let result;
  const request=operation(tx.objectStore('records'));request.onsuccess=()=>{result=request.result;};
  tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error);
 });
 try{
  const legacy=await open(legacyName,db=>db.createObjectStore('records'));
  await transaction(legacy,'readwrite',store=>store.put('old export snapshot','task'));
  const other=await open(otherName,db=>db.createObjectStore('records'));
  await transaction(other,'readwrite',store=>store.put('keep this data','sentinel'));
  let deletionRequested=false;legacy.onversionchange=()=>{deletionRequested=true;};
  removeRetiredExportRecords();
  await t.waitFor(()=>deletionRequested,'Retired database deletion was not requested');
  t.assert(await transaction(other,'readonly',store=>store.get('sentinel'))==='keep this data','Blocked cleanup affected unrelated storage');
  legacy.close();let recreated=false;
  const empty=await open(legacyName,()=>{recreated=true;});
  t.assert(recreated&&empty.objectStoreNames.length===0,'Old export snapshots were not removed');
  t.assert(localStorage.getItem('yingkuang-session-v2')===session,'Cleanup changed the editing session');
  const original=indexedDB.deleteDatabase;
  try{indexedDB.deleteDatabase=()=>{throw Error('Storage unavailable');};removeRetiredExportRecords();}
  finally{indexedDB.deleteDatabase=original;}
  return {oldRecordsRemoved:true,blockedCleanupDoesNotBlockOtherStorage:true,editingSessionPreserved:true,unrelatedStoragePreserved:true,unavailableStorageTolerated:true};
 }finally{
  databases.forEach(db=>db.close());indexedDB.deleteDatabase(legacyName);indexedDB.deleteDatabase(otherName);
 }
})();
