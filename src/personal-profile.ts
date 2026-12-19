import { svgDimensions, svgPrefix } from "./static-svg.ts";
import { variants, type BrandAsset } from "./brand-marks.ts";
export const personalProfileKey = "yingkuang-personal-profile-v1";
export type SignatureAsset = { id: string; name: string; dataUrl: string };
export type PersonalProfile = { version: 1; name: string; copyright: string; signatures: SignatureAsset[]; marks?: BrandAsset[]; activeSignatureId: string };
export const emptyPersonalProfile = (): PersonalProfile => ({ version: 1, name: "", copyright: "", signatures: [], activeSignatureId: "" });
export const isProfileSource = (source: string) => ["profileName", "profileCopyright", "signatureImage"].includes(source);

/** Read bounded PNG dimensions before a decoder can allocate its pixel buffer. */
export function pngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || ![137,80,78,71,13,10,26,10].every((value,i) => bytes[i] === value) ||
      String.fromCharCode(...bytes.slice(12,16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function signatureDimensions(dataUrl: string) {
  if (dataUrl.startsWith(svgPrefix)) return svgDimensions(dataUrl);
  if (dataUrl.length > 350_000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) return null;
  try {
    const header = atob(dataUrl.slice(22,54));
    const size = pngDimensions(Uint8Array.from(header, char => char.charCodeAt(0)));
    return size && size.width <= 2048 && size.height <= 2048 ? size : null;
  } catch { return null; }
}

export function signatureLayout(fontSize: number, dataUrl: string) {
  const size = signatureDimensions(dataUrl);
  const width = fontSize * 10;
  return { width, height: width * (size ? size.height / size.width : .25), runs: [] };
}

export function parsePersonalProfile(source: string | null): PersonalProfile {
  if (source === null) return emptyPersonalProfile();
  const value = JSON.parse(source);
  if (!value || value.version !== 1 || typeof value.name !== "string" || value.name.length > 200 ||
      typeof value.copyright !== "string" || value.copyright.length > 2000 || !Array.isArray(value.signatures) || value.signatures.length > 12 ||
      !value.signatures.every((asset: SignatureAsset) => asset && typeof asset.id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(asset.id) &&
        typeof asset.name === "string" && asset.name.length <= 120 && typeof asset.dataUrl === "string" && signatureDimensions(asset.dataUrl)) ||
      new Set(value.signatures.map((asset: SignatureAsset) => asset.id)).size !== value.signatures.length ||
      (value.marks !== undefined && (!Array.isArray(value.marks) || value.marks.length > 48 ||
        !value.marks.every((item: BrandAsset) => item && typeof item.id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(item.id) &&
          typeof item.name === "string" && item.name.length <= 120 && typeof item.match === "string" && item.match.length <= 80 &&
          typeof item.variant === "string" && Object.prototype.hasOwnProperty.call(variants,item.variant) && (item.preferred === undefined || typeof item.preferred === "boolean") &&
          typeof item.dataUrl === "string" && signatureDimensions(item.dataUrl)) ||
        new Set(value.marks.map((item: BrandAsset) => item.id)).size !== value.marks.length)) ||
      typeof value.activeSignatureId !== "string" || (value.activeSignatureId && !value.signatures.some((asset: SignatureAsset) => asset.id === value.activeSignatureId))) throw new Error("个人署名库格式不正确，原记录已保留");
  return value as PersonalProfile;
}

export function profileFields(profile: PersonalProfile) {
  return { marks:profile.marks, name: profile.name, copyright: profile.copyright, signatureDataUrl: profile.signatures.find(asset => asset.id === profile.activeSignatureId)?.dataUrl };
}
