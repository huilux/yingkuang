import type { PhotoAsset } from "./types";

// Keep unchanged photo identities so the layout cache does not remeasure every
// existing document whenever another photo finishes loading.
export function createProfiledPhotos() {
  const cache=new WeakMap<PhotoAsset,{profile:PhotoAsset["profile"];photo:PhotoAsset}>();
  return (photos:PhotoAsset[],profile:PhotoAsset["profile"])=>photos.map(source=>{
    let entry=cache.get(source);
    if(!entry || entry.profile!==profile){entry={profile,photo:{...source,profile}};cache.set(source,entry);}
    return entry.photo;
  });
}
