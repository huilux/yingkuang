import {
  Aperture, CalendarBlank, Camera, Clock, ImageSquare,
  Minus, Palette, Ruler, Signature, Sun, Tag, TextT, User,
} from "@phosphor-icons/react";

export function layerIcon(source: string) {
  if (source === "signatureImage" || source === "brandMark") return ImageSquare;
  if (source === "shape") return Minus;
  if (source === "paletteStrip") return Palette;
  if (source === "vectorMark") return Aperture;
  if (source === "custom") return TextT;
  if (source === "camera" || source === "lens" || source === "model" || source === "make") return Camera;
  if (source === "aperture") return Aperture;
  if (source === "shutter") return Clock;
  if (source === "iso") return Sun;
  if (source === "capturedTime") return Clock;
  if (source === "profileCopyright" || source === "copyright") return Signature;
  if (source === "artist") return User;
  if (source === "fileName") return ImageSquare;
  if (source.startsWith("captured")) return CalendarBlank;
  if (source.startsWith("profile")) return Signature;
  if (source.startsWith("focalLength")) return Ruler;
  return Tag;
}
