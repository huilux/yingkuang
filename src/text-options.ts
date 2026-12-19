import type { TextOptions } from "./types";

export function isValidTextOptions(value: unknown): value is TextOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const data=value as Record<string,unknown>;
  return (data.variables===undefined || typeof data.variables==='boolean') &&
    (data.missing===undefined || ['hide','fallback','error'].includes(String(data.missing))) &&
    (data.fallback===undefined || typeof data.fallback==='string'&&data.fallback.length<=2000) &&
    (data.maxWidth===undefined || typeof data.maxWidth==='number'&&Number.isFinite(data.maxWidth)&&data.maxWidth>=0&&data.maxWidth<=200) &&
    (data.maxHeight===undefined || typeof data.maxHeight==='number'&&Number.isFinite(data.maxHeight)&&data.maxHeight>=0&&data.maxHeight<=200) &&
    (data.minFontSize===undefined || typeof data.minFontSize==='number'&&Number.isFinite(data.minFontSize)&&data.minFontSize>=1&&data.minFontSize<=1000) &&
    (data.wrap===undefined || typeof data.wrap==='boolean');
}

export function textFitMode(options?: TextOptions) {
  if (options?.maxWidth && options.wrap) return "wrap";
  return options?.maxWidth || options?.maxHeight ? "shrink" : "none";
}

// Both bounds use percentages of the photo short edge (1000 layout units).
// Measure the full block once, keeping line breaks and type proportions.
export function fitTextSize(size: number, width: number, height: number, options?: TextOptions) {
  if (!options || textFitMode(options) !== "shrink") return size;
  const scaleX = options.maxWidth && width > 0 ? options.maxWidth * 10 / width : 1;
  const scaleY = options.maxHeight && height > 0 ? options.maxHeight * 10 / height : 1;
  const minimum = Math.min(size, options.minFontSize ?? 8);
  return Math.max(minimum, size * Math.min(1, scaleX, scaleY));
}

// The browser supplies font metrics and the command-line audit supplies an
// estimate. Both must break the same paragraphs before computing block height.
export function fitTextBlock(
  text: string,
  layer: { fontSize: number; lineHeight?: number; textOptions?: TextOptions },
  measure: (line: string) => number,
) {
  const { fontSize: original, lineHeight = 1, textOptions: options } = layer;
  const maxWidth = (options?.maxWidth ?? 0) * 10;
  const maxHeight = (options?.maxHeight ?? 0) * 10;
  let lines = text.replace(/\r\n?/g, "\n").replace(/[\t\v\f]/g, " ").split("\n");
  if (textFitMode(options) === "wrap") {
    const Segmenter = (Intl as unknown as {
      Segmenter?: new (locale: undefined, options: { granularity: "grapheme" }) => {
        segment: (value: string) => Iterable<{ segment: string }>;
      };
    }).Segmenter;
    const segments = Segmenter && new Segmenter(undefined, { granularity: "grapheme" });
    lines = lines.flatMap(line => {
      if (measure(line) <= maxWidth) return [line];
      const result: string[] = [];
      const characters = segments ? Array.from(segments.segment(line), s => s.segment) : [...line];
      let current = "";
      for (const character of characters) {
        if (current && measure(current + character) > maxWidth) {
          result.push(current);
          current = "";
        }
        current += character;
      }
      result.push(current);
      return result;
    });
  }
  const naturalWidth = Math.max(0, ...lines.map(measure));
  const fontSize = fitTextSize(original, naturalWidth, lines.length * original * lineHeight, options);
  const width = naturalWidth * (fontSize / original);
  const height = lines.length * fontSize * lineHeight;
  const tooTall = maxHeight > 0 && height > maxHeight + 0.05;
  const tooWide = maxWidth > 0 && width > maxWidth + 0.05;
  // The native request counts UTF-16 code units, including soft breaks
  // that become literal newlines in freezeExportText.
  const tooLong = lines.reduce((sum, line) => sum + line.length, lines.length - 1) > 2000;
  const issues = [];
  if (tooWide) issues.push("文字超出限宽，请增加限宽或减小字号");
  if (tooTall) issues.push("超出文字限高，请增加限高或减少行数");
  if (lines.length > 40) issues.push("超过 40 行，请减少换行");
  if (tooLong) issues.push("换行后超过 2000 个字符，请缩短内容");
  return { lines, width, height, fontSize, overflow: issues.length > 0, overflowMessage: issues.join("。") };
}

function formatValue(value: string, format: string, key: string, resolve: (key:string)=>string|undefined) {
  if (!format) return value;
  if (key === 'exposureBias' && format === 'ev') {
    const amount = value.trim().replace(/^EV\s*/i, '').replace(/\s*EV$/i, '').trim();
    return amount ? amount + ' EV' : '';
  }
  if (key === 'model' && format === 'short') {
    const make = resolve('make')?.trim() ?? '';
    const model = value.trim();
    return make && model.toUpperCase().startsWith(make.toUpperCase() + ' ')
      ? model.slice(make.length).trimStart() : model;
  }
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
  if (format==='MMM D, YYYY' || format==='MMM Do, YYYY') {
    const date=value.match(/^(\d{4})[:-](\d{2})[:-](\d{2})/);
    const month=date&&"JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ")[Number(date[2])-1];
    if(!date||!month)throw Error("日期格式无效");
    const day = Number(date[3]);
    const ordinal = day > 10 && day < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][day % 10] ?? 'th';
    return month+" "+day+(format==='MMM Do, YYYY'?ordinal:'')+", "+date[1];
  }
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
        if(extra.length || !/^(?:[A-Za-z][A-Za-z0-9]*|exif:[^{}|\r\n]{1,120})$/.test(key) || key==='signatureImage'||key==='brandMark')issues.push(`无效的文字变量：${key}`);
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
