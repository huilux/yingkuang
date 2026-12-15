import { blurFrame, type FrameBlur } from "./frame-blur";

self.onmessage = ({ data }: MessageEvent<FrameBlur>) => {
  const pixels = blurFrame(data);
  self.postMessage(pixels, { transfer: [pixels.buffer] });
};
