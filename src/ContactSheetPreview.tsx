import { useId, useMemo, useRef, useLayoutEffect } from "react";
import { ArrowsLeftRight, ArrowUUpLeft } from "@phosphor-icons/react";
import { animatedTileLimit, useSheetMotion, type Tile } from "./collage/sheet-motion";
import { useSheetImages } from "./collage/useSheetImages";
import { useCellDrag, type Interaction } from "./collage/useCellDrag";
import { previewFontFamily } from "./font-library";
import { contactSheetDocument, type ContactSheetLayout } from "./contact-sheet";
import { calculateGeometry } from "./editor-model";
import { planSheet } from "./collage/source-layout";
import { MarkPreview } from "./collage/MarkPreview";
import { swapCells, captionHeight, isPrintableMark, pageCells, photoBounds } from "./collage/geometry";
import type { EditorDocument, PhotoAsset } from "./types";

let captionContext: CanvasRenderingContext2D | null;
function captionLayout(photo: PhotoAsset, index: number, width: number, size: number) {
  const name = photo.path.replace(/\\/g, "/").split("/").pop() || photo.fileName;
  let text = `${String(index + 1).padStart(3, "0")} ${[...name.replace(/\p{Cc}/gu, " ")].slice(0, 60).join("")}`;
  captionContext ??= document.createElement("canvas").getContext("2d");
  if (captionContext) captionContext.font = `${size}px ${previewFontFamily("Space Mono")}`;
  const measure = (value: string) => captionContext?.measureText(value).width ?? [...value].length * size;
  let measured = measure(text),
    fontSize = Math.min(size, (size * width) / Math.max(1, measured));
  if (fontSize < 6) {
    const characters = [...text];
    while (characters.length > 4 && (measured * 6) / size > width) {
      characters.pop();
      measured = measure(characters.join("") + "...");
    }
    text = characters.join("") + "...";
    fontSize = 6;
  }
  return { text, fontSize };
}

type Props = {
  layout: ContactSheetLayout;
  photos: PhotoAsset[];
  documents: Record<string, EditorDocument>;
  startIndex: number;
  interaction?: Interaction;
  live?: boolean;
  onReady?: () => void;
  onExchangePreview?: (preview?: { width: number; height: number; to: number }) => void;
};

export function ContactSheetPreview({
  layout,
  photos,
  documents,
  startIndex,
  interaction,
  live = false,
  onReady,
  onExchangePreview,
}: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const { images, error, retry, revision } = useSheetImages(photos, documents, layout.useTemplate !== false);
  const ready = images.size === photos.length;
  const id = useId();
  const cells =
    interaction?.cells ??
    pageCells(
      layout,
      photos.map(() => undefined),
    );
  const initialCaption = captionHeight(layout);

  const dimensions = useMemo(
    () =>
      new Map(
        photos.flatMap((photo) => {
          const document = documents[photo.id];
          return document
            ? [
                [
                  photo.id,
                  calculateGeometry(photo, contactSheetDocument(document, layout.useTemplate)),
                ] as const,
              ]
            : [];
        }),
      ),
    [photos, documents, layout.useTemplate, revision],
  );
  const motion = useRef<() => void>(() => {});
  const { start, move, finish, abort, hover, badge, panning } = useCellDrag({
    ref,
    interaction,
    bounds: layout,
    settle: () => motion.current(),
    measure: (i) => {
      const size = dimensions.get(photos[i].id);
      return size ? photoBounds(cells[i], initialCaption, size) : null;
    },
  });
  const candidate = hover && hover.to >= 0 && hover.to !== hover.from ? hover : undefined;
  const proposed = useMemo(() => {
    if (!candidate || !layout.sourceLayout) return;
    return planSheet(layout, swapCells(photos, candidate.from, candidate.to), documents);
  }, [candidate, layout, photos, documents]);
  const over = proposed?.issue ? undefined : candidate;
  const paper = over && proposed ? proposed.layout : layout;
  const caption = captionHeight(paper);
  const focus = over?.to ?? interaction?.selected;
  useLayoutEffect(() => {
    onExchangePreview?.(
      over ? { width: paper.width, height: paper.height, to: over.to + startIndex } : undefined,
    );
  }, [over, startIndex, paper.width, paper.height, onExchangePreview]);
  useLayoutEffect(() => () => onExchangePreview?.(), [onExchangePreview]);
  const tiles: Tile[] = [];
  // Show the actual destination crop. Source-driven arrangements can change
  // the row breaks, so use the export planner before committing the exchange.
  const slots = photos.map((_, index) => {
    const origin = over ? (index === over.from ? over.to : index === over.to ? over.from : index) : index;
    const photo = photos[origin],
      size = dimensions.get(photo.id),
      source = cells[origin];
    const frame = (over && proposed?.boxes?.[index]) ?? cells[index];
    const cell = { ...source, left: frame.left, top: frame.top, width: frame.width, height: frame.height };
    const box = size ? photoBounds(cell, caption, size) : null;
    if (box && photos.length <= animatedTileLimit)
      tiles.push({
        id: photo.id,
        frame: { x: cell.left, y: cell.top, width: cell.width, height: cell.height - caption },
        image: box,
      });
    return { photo, cell, box, image: images.get(photo.id) };
  });
  const selected = focus === undefined ? undefined : slots[focus]?.cell;
  const settle = useSheetMotion(
    ref,
    { width: paper.width, height: paper.height, tiles, count: photos.length },
    live || panning,
    `${startIndex}/${layout.useTemplate !== false}`,
    ready,
  );
  useLayoutEffect(() => {
    motion.current = settle;
    if (ready || error) onReady?.();
  });
  const dark =
    parseInt(layout.background.slice(1, 3), 16) * 299 +
      parseInt(layout.background.slice(3, 5), 16) * 587 +
      parseInt(layout.background.slice(5, 7), 16) * 114 <
    128000;
  return (
    <>
      <svg
        className="contact-sheet-paper"
        ref={ref}
        data-ready={ready}
        data-carry={hover ? "true" : undefined}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={abort}
        onLostPointerCapture={abort}
        viewBox={`0 0 ${paper.width} ${paper.height}`}
        role="img"
        aria-label={`拼图快速预览，${layout.useTemplate !== false ? "保留当前相框与水印" : "仅使用照片"}`}
      >
        <rect
          className="collage-sheet-fill"
          width={paper.width}
          height={paper.height}
          fill={paper.background}
        />
        {slots.map(({ photo, cell, image, box }, index) => {
          const { left: x, top: y, width, height } = cell;
          const label = layout.caption ? captionLayout(photo, startIndex + index, width, caption - 12) : null;
          return (
            <g
              key={photo.id}
              data-slot={index}
              className="collage-slot"
              data-selected={focus === index || undefined}
            >
              <clipPath id={`${id}-photo-${index}`}>
                <rect x={x} y={y} width={width} height={height - caption} />
              </clipPath>
              {box && image && (
                <g clipPath={`url(#${id}-photo-${index})`}>
                  <image
                    href={image}
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    preserveAspectRatio={cell.fit === "cover" ? "xMidYMid slice" : "xMidYMid meet"}
                  />
                </g>
              )}
              <rect
                x={x + 1}
                y={y + 1}
                width={width - 2}
                height={height - caption - 2}
                fill="transparent"
                stroke="none"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
              {label && (
                <>
                  <clipPath id={`${id}-${index}`}>
                    <rect x={x} y={y + height - caption} width={width} height={caption} />
                  </clipPath>
                  <text
                    x={x + width / 2}
                    y={y + height - caption / 2}
                    dominantBaseline="central"
                    textAnchor="middle"
                    fontFamily={previewFontFamily("Space Mono")}
                    fontSize={label.fontSize}
                    fill={dark ? "#f5f5f5" : "#202522"}
                    clipPath={`url(#${id}-${index})`}
                  >
                    {label.text}
                  </text>
                </>
              )}
            </g>
          );
        })}
        {selected && (
          <rect
            className="collage-focus-ring"
            x={selected.left + 1}
            y={selected.top + 1}
            width={selected.width - 2}
            height={selected.height - caption - 2}
            stroke="#549ef5"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            fill="none"
            pointerEvents="none"
          />
        )}
        {interaction?.marks.filter(isPrintableMark).map((mark) => (
          <g key={mark.id} className="collage-mark-motion" data-anchor-x={mark.x} data-anchor-y={mark.y}>
            <MarkPreview
              layout={paper}
              mark={mark}
              signature={interaction.signature}
              selected={mark.id === interaction.markId}
            />
          </g>
        ))}
      </svg>
      {interaction && (
        <div
          className="collage-drop-hint"
          ref={badge}
          aria-live="polite"
          aria-atomic="true"
          hidden={!hover}
          data-lift={(hover && hover.from === hover.to) || undefined}
        >
          {hover && hover.from === hover.to ? (
            <img
              alt="拖至另一格交换"
              src={images.get(photos[hover.from].id) ?? photos[hover.from].thumbnailDataUrl}
              draggable={false}
            />
          ) : (
            hover &&
            (over ? (
              <>
                <ArrowsLeftRight aria-hidden />
                松开交换 · 第 {startIndex + over.to + 1} 张
              </>
            ) : (
              <>
                <ArrowUUpLeft aria-hidden />
                {proposed?.issue ? "格子过小" : "松开取消"}
              </>
            ))
          )}
        </div>
      )}
      {error ? (
        <div className="contact-preview-message" role="alert">
          <p>快速预览加载失败：{error}</p>
          <button className="button secondary" type="button" onClick={retry}>
            重新加载预览
          </button>
        </div>
      ) : (
        !ready && (
          <p className="contact-preview-message" role="status">
            正在加载照片预览…
          </p>
        )
      )}
    </>
  );
}
