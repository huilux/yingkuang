// Only inert vector geometry enters the local library. Never attach imported
// markup to the page. Rebuild presentation attributes from an allow-list.
export const svgPrefix = "data:image/svg+xml;base64,";
const namespace = "http://www.w3.org/2000/svg";
const tags = new Set(
  "svg g defs rect circle ellipse path polygon polyline line linearGradient radialGradient stop clipPath".split(
    " ",
  ),
);
const properties = new Set(
  "fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit opacity color stop-color stop-opacity clip-path clip-rule display visibility".split(
    " ",
  ),
);
const attributes = new Set(
  "id transform d points x y x1 y1 x2 y2 cx cy r rx ry fx fy width height viewBox preserveAspectRatio gradientUnits gradientTransform spreadMethod offset clipPathUnits".split(
    " ",
  ),
);
const cache = new Map<string, { width: number; height: number }>();

function staticSvg(source: string) {
  if (!source || source.length > 255000 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source))
    throw Error("SVG 文件过大或包含外部声明");
  const xml = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = xml.documentElement;
  if (root.localName !== "svg" || (root.namespaceURI && root.namespaceURI !== namespace))
    throw Error("无法解析 SVG 文件");
  const output = document.implementation.createDocument(namespace, "svg");
  let count = 0;
  function copy(node: Element, target: Element, depth: number) {
    if (depth > 32 || ++count > 2048) throw Error("SVG 结构过于复杂");
    if (node.localName === "text" || node.localName === "tspan")
      throw Error("SVG 含有文字，请先将文字转为路径");
    if (
      !tags.has(node.localName) ||
      node.namespaceURI !== root.namespaceURI ||
      (depth && node.localName === "svg")
    ) {
      throw Error("SVG 包含不支持的元素 " + node.localName + "，请导出静态路径图形");
    }
    const apply = (key: string, value: string) => {
      if (!attributes.has(key) && !properties.has(key)) return;
      if (/[\\@"'<>]|\/\*|:|;/.test(value) || (/url/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)))
        throw Error("SVG 仅支持文件内部的绘图资源");
      target.setAttribute(key, value);
    };
    for (const attr of Array.from(node.attributes)) {
      if (/^on|^href$/i.test(attr.localName)) throw Error("SVG 不允许脚本或外部引用");
      if (!attr.namespaceURI) apply(attr.name, attr.value.trim());
    }
    for (const declaration of (node.getAttribute("style") || "").split(";")) {
      const split = declaration.indexOf(":");
      if (split < 0) continue;
      const name = declaration.slice(0, split).trim();
      if (properties.has(name)) apply(name, declaration.slice(split + 1).trim());
    }
    for (const child of Array.from(node.children)) {
      if (["title", "desc", "metadata"].includes(child.localName)) continue;
      const result = output.createElementNS(namespace, child.localName);
      copy(child, result, depth + 1);
      target.appendChild(result);
    }
  }
  const svg = output.documentElement;
  copy(root, svg, 0);
  const box = svg
    .getAttribute("viewBox")
    ?.split(/[\s,]+/)
    .map(Number);
  if (box && (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0))
    throw Error("SVG 视区无效");
  const length = (key: string) => {
    const raw = svg.getAttribute(key) ?? "";
    return /^(?:\d*\.)?\d+(?:px)?$/.test(raw) ? parseFloat(raw) : 0;
  };
  const w = length("width"),
    h = length("height");
  const width = w && h ? w : (box?.[2] ?? 0),
    height = w && h ? h : (box?.[3] ?? 0);
  if (
    Math.min(width, height) <= 0 ||
    Math.max(width, height) > 100000 ||
    Math.max(width / height, height / width) > 100
  )
    throw Error("请为 SVG 提供合理的宽高或 viewBox");
  if (!box) svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  if (!svg.querySelector("path,rect,circle,ellipse,polygon,polyline,line")) throw Error("SVG 中没有可用图形");
  return { source: new XMLSerializer().serializeToString(svg), width, height };
}

function remember(url: string, width: number, height: number) {
  if (cache.size >= 48) cache.delete(cache.keys().next().value!);
  cache.set(url, { width, height });
}

export function importSvg(source: string) {
  const svg = staticSvg(source);
  const bytes = new TextEncoder().encode(svg.source);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const url = svgPrefix + btoa(binary);
  if (url.length > 350000) throw Error("SVG 文件过大，请简化路径");
  remember(url, svg.width, svg.height);
  return url;
}

export function svgDimensions(url: string) {
  const previous = cache.get(url);
  if (previous) return previous;
  if (url.length > 350000 || !url.startsWith(svgPrefix)) return null;
  try {
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(url.slice(svgPrefix.length)), (c) => c.charCodeAt(0)),
    );
    const svg = staticSvg(xml);
    // Never display an unvalidated original, even if local storage was edited.
    if (svg.source !== xml) return null;
    remember(url, svg.width, svg.height);
    return { width: svg.width, height: svg.height };
  } catch {
    return null;
  }
}
