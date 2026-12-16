import type { TextOptions } from "./types";

export function isValidTextOptions(value: unknown): value is TextOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data=value as Record<string,unknown>;
  return (data.variables===undefined || typeof data.variables==='boolean') &&
    (data.missing===undefined || ['hide','fallback','error'].includes(String(data.missing))) &&
    (data.fallback===undefined || typeof data.fallback==='string'&&data.fallback.length<=2000) &&
    (data.maxWidth===undefined || typeof data.maxWidth==='number'&&Number.isFinite(data.maxWidth)&&data.maxWidth>=0&&data.maxWidth<=200) &&
    (data.minFontSize===undefined || typeof data.minFontSize==='number'&&Number.isFinite(data.minFontSize)&&data.minFontSize>=1&&data.minFontSize<=1000) &&
    (data.wrap===undefined || typeof data.wrap==='boolean');
}

function formatValue(value: string, format: string, key: string, resolve: (key:string)=>string|undefined) {
  if (!format) return value;
  // Display the camera line without rewriting EXIF or unrelated manufacturer fields.
  if (format === 'brand') {
    if (key === 'camera') return value.replace(/^Panasonic\s+(?=(?:DMC|DC)-)/i, 'LUMIX ');
    if (key === 'make') {
      const lumix = /^panasonic$/i.test(value.trim()) && /^(?:DMC|DC)-/i.test(resolve('model')?.trim() ?? '');
      return lumix ? 'LUMIX' : value.trim().toUpperCase();
    }
    throw new Error('brand 格式仅适用于 make 和 camera');
  }
  if (format==='upper') return value.toLocaleUpperCase();
  if (format==='lower') return value.toLocaleLowerCase();
  if (!['YYYY-MM-DD','YYYY/MM/DD','DD/MM/YYYY','YYYY-MM','YYYY','HH:mm','HH:mm:ss'].includes(format)) throw new Error(`不支持的文字格式：${format}`);
  const date=value.match(/^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  const time=value.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if ((format.startsWith('HH')&&!date?.[4]&&!time) || (!format.startsWith('HH')&&!date)) throw new Error(`无法将“${value}”格式化为 ${format}`);
  const parts:Record<string,string>={YYYY:date?.[1]??'',MM:date?.[2]??'',DD:date?.[3]??'',HH:date?.[4]??time?.[1]??'',mm:date?.[5]??time?.[2]??'',ss:date?.[6]??time?.[3]??'00'};
  return format.replace(/YYYY|MM|DD|HH|mm|ss/g,token=>parts[token]);
}

/** A small data formatter, with no evaluation or recursive expansion of metadata. */
export function expandTextPattern(pattern: string, resolve: (key:string, format?: string)=>string|undefined, options: TextOptions={}) {
  const issues:string[]=[],missing=new Set<string>();
  function section(text:string,optional=false): {text:string;absent:boolean} {
    let output='',absent=false;
    for(let index=0;index<text.length;) {
      if(text.startsWith('[[',index)) {
        const end=text.indexOf(']]',index+2);
        if(end<0){issues.push('条件片段需要成对的 [[ 和 ]]');break;}
        const inner=text.slice(index+2,end);
        if(inner.includes('[[')){issues.push('条件片段不能嵌套');index=end+2;continue;}
        const result=section(inner,true);if(!result.absent)output+=result.text;
        index=end+2;continue;
      }
      if(text.startsWith('{{',index)){output+='{';index+=2;continue;}
      if(text.startsWith('}}',index)){output+='}';index+=2;continue;}
      if(text[index]==='{') {
        const end=text.indexOf('}',index+1);if(end<0){issues.push('变量缺少右花括号');break;}
        const [key,format='',...extra]=text.slice(index+1,end).split('|').map(part=>part.trim());
        if(extra.length || !/^(?:[A-Za-z][A-Za-z0-9]*|exif:[^{}|\r\n]{1,120})$/.test(key) || key==='signatureImage')issues.push(`无效的文字变量：${key}`);
        else {
          try {
            const value=resolve(key, format);
            if(!value?.trim()) {
              absent=true;if(!optional)missing.add(key);
              if(!optional&&options.missing==='fallback')output+=options.fallback??'';
            } else output+=formatValue(value,format,key,resolve);
          }catch(error){issues.push(error instanceof Error?error.message:String(error));}
        }
        index=end+1;continue;
      }
      if(text[index]==='}'||text.startsWith(']]',index)){issues.push('文字模板中有未配对的括号');index++;continue;}
      output+=text[index++];
    }
    return {text:output,absent};
  }
  const result=section(pattern);
  if(missing.size && options.missing==='error')issues.push(`缺少参数：${[...missing].join('、')}`);
  if(result.text.length>2000)issues.push('展开后的文字超过 2000 个字符');
  return {text:issues.length || missing.size && options.missing!=='fallback'?'':result.text,issues,missing:[...missing]};
}
