export function hexColor(value:string):string|null {
  const text=value.trim().replace(/^#/,"");
  if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(text))return null;
  return `#${(text.length===3?[...text].map(char=>char+char).join(""):text).toUpperCase()}`;
}

/** Frequent colours, with nearby shades merged so one sky does not fill every swatch. */
export function photoPalette(pixels:Uint8ClampedArray):string[] {
  const buckets=new Map<number,{count:number;r:number;g:number;b:number}>();
  for(let i=0;i+3<pixels.length;i+=4){
    if(pixels[i+3]<128)continue;
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2],key=(r>>5)*64+(g>>5)*8+(b>>5);
    const bucket=buckets.get(key)??{count:0,r:0,g:0,b:0};bucket.count++;bucket.r+=r;bucket.g+=g;bucket.b+=b;buckets.set(key,bucket);
  }
  const colors:number[][]=[];
  for(const bucket of [...buckets.values()].sort((a,b)=>b.count-a.count)){
    const color=[bucket.r,bucket.g,bucket.b].map(value=>Math.round(value/bucket.count));
    if(colors.every(other=>color.reduce((sum,value,i)=>sum+(value-other[i])**2,0)>=48**2))colors.push(color);
    if(colors.length===5)break;
  }
  return colors.map(color=>`#${color.map(value=>value.toString(16).padStart(2,"0")).join("").toUpperCase()}`);
}
