export const photoCardWidth = 136;
export const virtualPhotoThreshold = 100;

export function photoListWindow(count:number, scrollLeft:number, width:number) {
  const first=Math.max(0,Math.min(count,Math.floor(Math.max(0,scrollLeft)/photoCardWidth)));
  return {start:Math.max(0,first-4),end:Math.min(count,first+Math.max(1,Math.ceil(width/photoCardWidth))+4)};
}
