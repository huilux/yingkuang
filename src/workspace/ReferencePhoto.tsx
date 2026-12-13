import { useLayoutEffect, useRef } from "react";

// The read-only canvas already owns the decoded, oriented original. Draw that
// very image into a viewport-sized buffer, never a second full-size bitmap.
export function ReferencePhoto({
  image,
  label,
}: {
  image: HTMLImageElement | HTMLCanvasElement | null;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !image) return;
    function draw() {
      if (!node || !image) return;
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const density = Math.min(window.devicePixelRatio || 1, 2);
      node.width = Math.max(1, Math.round(box.width * density));
      node.height = Math.max(1, Math.round(box.height * density));
      const context = node.getContext("2d");
      if (!context) return;
      const scale = Math.min(node.width / image.width, node.height / image.height);
      const width = image.width * scale,
        height = image.height * scale;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, (node.width - width) / 2, (node.height - height) / 2, width, height);
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(node);
    return () => observer.disconnect();
  }, [image]);
  return (
    <div className="reference-photo">
      <canvas ref={canvas} role="img" aria-label={label} />
    </div>
  );
}
