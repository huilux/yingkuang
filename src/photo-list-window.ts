export const photoRowHeight = 62;
export const virtualPhotoThreshold = 100;

export function photoListWindow(count:number, scrollTop:number, height:number) {
  const first=Math.max(0,Math.min(count,Math.floor(Math.max(0,scrollTop)/photoRowHeight)));
  return {start:Math.max(0,first-4),end:Math.min(count,first+Math.max(1,Math.ceil(height/photoRowHeight))+4)};
}
