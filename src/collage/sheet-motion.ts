import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionFor } from "../workspace/motion";

type Rect = { x: number; y: number; width: number; height: number };
export type Tile = { id: string; frame: Rect; image: Rect };
export const animatedTileLimit = 48;
export type Paper = { width: number; height: number; tiles: Tile[]; count: number };
type Snapshot = { board: Rect; tiles: Tile[] };

function project(rect: Rect, view: DOMMatrix) {
  return {
    x: rect.x * view.a + view.e,
    y: rect.y * view.d + view.f,
    width: rect.width * view.a,
    height: rect.height * view.d,
  };
}

function position(view: DOMMatrix, paper: Paper): Snapshot {
  return {
    board: project({ x: 0, y: 0, width: paper.width, height: paper.height }, view),
    tiles: paper.tiles.map(({ id, frame, image }) => ({
      id,
      frame: project(frame, view),
      image: project(image, view),
    })),
  };
}
function same(a: Rect, b: Rect) {
  return (
    Math.abs(a.x - b.x) < 0.1 &&
    Math.abs(a.y - b.y) < 0.1 &&
    Math.abs(a.width - b.width) < 0.1 &&
    Math.abs(a.height - b.height) < 0.1
  );
}
function interpolate(a: Rect, b: Rect, t: number): Rect {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    width: a.width + (b.width - a.width) * t,
    height: a.height + (b.height - a.height) * t,
  };
}

// Screen-space endpoints also cover a changed viewBox (portrait ↔ landscape).
// The photo always gets one uniform scale. Its crop rectangle moves independently.
function transform(node: SVGElement, local: Rect, screen: Rect, view: DOMMatrix, uniform = false) {
  const sx = screen.width / (local.width * view.a);
  const sy = uniform ? sx : screen.height / (local.height * view.d);
  const x = (screen.x - view.e) / view.a - local.x * sx;
  const y = (screen.y - view.f) / view.d - local.y * sy;
  node.setAttribute("transform", `matrix(${sx} 0 0 ${sy} ${x} ${y})`);
}

// Only the visible geometry is interpolated. Pointer coordinates, history,
// HD proofs and export jobs always use the final layout immediately.
export function useSheetMotion(
  ref: RefObject<SVGSVGElement | null>,
  paper: Paper,
  live: boolean,
  sceneKey: string,
  ready: boolean,
) {
  const last = useRef<{ key: string; target: Snapshot; visible: Snapshot } | undefined>(undefined);
  const stopFrame = useRef<(() => void) | undefined>(undefined);
  const previousLarge = useRef<string | undefined>(undefined);
  function settle() {
    stopFrame.current?.();
    if (last.current) last.current.visible = last.current.target;
  }

  function fade(node: SVGSVGElement) {
    const animation = node.animate?.([{ opacity: 0.68 }, { opacity: 1 }], {
      duration: 112,
      easing: "ease-out",
    });
    if (animation)
      stopFrame.current = () => {
        animation.cancel();
        stopFrame.current = undefined;
      };
  }
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !ready) {
      settle();
      last.current = undefined;
      return;
    }
    const large = paper.count > animatedTileLimit;
    const previous = previousLarge.current;
    previousLarge.current = large ? `${sceneKey}:${paper.width}:${paper.height}:${paper.count}` : undefined;
    if (large) {
      if (previous === previousLarge.current) return;
      const changing = previous || last.current;
      settle();
      last.current = undefined;
      if (
        changing &&
        !live &&
        motionFor(node) !== "off" &&
        !node.parentElement?.hasAttribute("data-changing-sheet")
      ) {
        fade(node);
      }
      return;
    }
    if (!paper.tiles.length) return;
    const old = last.current;
    const view = node.getScreenCTM();
    if (!view || !view.a || !view.d) return;
    const target = position(view, paper);
    if (
      old &&
      sceneKey === old.key &&
      same(old.target.board, target.board) &&
      old.target.tiles.length === target.tiles.length &&
      old.target.tiles.every(
        (t, i) =>
          t.id === target.tiles[i].id &&
          same(t.frame, target.tiles[i].frame) &&
          same(t.image, target.tiles[i].image),
      )
    )
      return;
    const before = old?.visible;
    settle();
    const record = { key: sceneKey, visible: target, target };
    last.current = record;
    if (!before || live || old?.key !== sceneKey || node.parentElement?.hasAttribute("data-changing-sheet"))
      return;
    const mode = motionFor(node);
    if (mode === "off") return;
    const start = new Map(before.tiles.map((t) => [t.id, t]));
    const sameSet = before.tiles.length === target.tiles.length && target.tiles.every((t) => start.has(t.id));
    if (!sameSet) {
      fade(node);
      return;
    }
    // A pan, zoom or keyboard nudge inside one unchanged slot is always direct.
    const swap = target.tiles.some((t, i) => t.id !== before.tiles[i].id);
    if (
      !swap &&
      same(target.board, before.board) &&
      target.tiles.every((t) => same(start.get(t.id)!.frame, t.frame))
    )
      return;

    if (mode === "quiet") {
      fade(node);
      return;
    }
    const groups = node.querySelectorAll<SVGGElement>(".collage-slot");
    const board = node.querySelector<SVGRectElement>(".collage-sheet-fill")!;
    const moves = target.tiles.map((tile, i) => {
      const from = start.get(tile.id)!;
      const group = groups[i];
      const image = group.querySelector<SVGImageElement>("image")!;
      const clip = group.querySelector<SVGRectElement>("clipPath rect")!;
      const local = paper.tiles[i];
      const still = same(tile.frame, from.frame) && same(tile.image, from.image);
      return { from, tile, image, clip, local, still };
    });
    if (moves.some((m) => !m.image || !m.clip)) return;
    const localBoard = { x: 0, y: 0, width: paper.width, height: paper.height };
    const duration = swap ? 208 : 268;
    let frame = 0;
    const startTime = performance.now();
    const resized = !same(before.board, target.board);
    const marks = resized
      ? Array.from(node.querySelectorAll<SVGGElement>(".collage-mark-motion"), (el) => ({
          el,
          x: Number(el.dataset.anchorX),
          y: Number(el.dataset.anchorY),
        }))
      : [];
    function stop() {
      cancelAnimationFrame(frame);
      board.removeAttribute("transform");
      for (const mark of marks) mark.el.removeAttribute("transform");
      for (const m of moves) {
        m.image.removeAttribute("transform");
        m.clip.removeAttribute("transform");
      }
      node!.removeAttribute("data-reflow");
      stopFrame.current = undefined;
      record.visible = target;
    }
    function draw(time: number) {
      const elapsed = Math.min(1, Math.max(0, (time - startTime) / duration));
      if (elapsed >= 1) {
        stop();
        return;
      }
      const t = 1 - Math.pow(1 - elapsed, 3);
      const boardAt = interpolate(before!.board, target.board, t);
      if (resized) transform(board, localBoard, boardAt, view!);
      // The printed type size is relative to the short edge. Move the
      // normalized anchor with the page but never stretch the lettering.
      if (marks.length) {
        const scale =
          Math.min(boardAt.width, boardAt.height) / Math.min(target.board.width, target.board.height);
        for (const { el, x, y } of marks) {
          const dx = (boardAt.x + boardAt.width * x - view!.e) / view!.a - paper.width * x * scale;
          const dy = (boardAt.y + boardAt.height * y - view!.f) / view!.d - paper.height * y * scale;
          el.setAttribute("transform", `matrix(${scale} 0 0 ${scale} ${dx} ${dy})`);
        }
      }
      const tiles = moves.map(({ from, tile, image, clip, local, still }) => {
        if (still) return tile;
        const f = interpolate(from.frame, tile.frame, t);
        const b = interpolate(from.image, tile.image, t);
        if (swap) {
          // Separate the two paths gently as the images pass one another.
          const dx = tile.frame.x - from.frame.x,
            dy = tile.frame.y - from.frame.y;
          const arc = 4 * t * (1 - t) * Math.min(0.065, 16 / Math.max(1, Math.hypot(dx, dy)));
          f.x -= dy * arc;
          b.x -= dy * arc;
          f.y += dx * arc;
          b.y += dx * arc;
        }
        transform(clip, local.frame, f, view!);
        transform(image, local.image, b, view!, true);
        return { id: tile.id, frame: f, image: b };
      });
      record.visible = { board: boardAt, tiles };
      frame = requestAnimationFrame(draw);
    }
    node.dataset.reflow = swap ? "exchange" : "layout";
    stopFrame.current = stop;
    draw(startTime);
  });
  useLayoutEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    function cancel() {
      settle();
      last.current = undefined;
      previousLarge.current = undefined;
    }
    media.addEventListener("change", cancel);
    window.addEventListener("resize", cancel);
    return () => {
      media.removeEventListener("change", cancel);
      window.removeEventListener("resize", cancel);
      cancel();
    };
  }, []);
  return settle;
}
