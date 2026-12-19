import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { motionFor } from "./workspace/motion";
import { reveal, stopReveal, useSelectionMotion } from "./workspace/navigation-motion";
import type { PhotoAsset } from "./types";
import { filmstripOffsets, photoListWindow, filmstripTarget, numberedSeries, virtualPhotoThreshold, type FilmstripSide } from "./photo-list-window";

/** Only cards in the viewport own image elements; the complete photo data stays in App. */
export function PhotoList({
  photos,
  activeId,
  textScale,
  locateRequest,
  onPositionChange,
  renderPhoto,
  empty,
  onActivate,
  onExtend,
  onCheck,
}: {
  photos: PhotoAsset[];
  activeId?: string;
  textScale: number;
  locateRequest: number;
  onPositionChange: (side: FilmstripSide) => void;
  renderPhoto: (photo: PhotoAsset, width: number) => ReactNode;
  empty: ReactNode;
  onActivate: (id: string) => void;
  onExtend: (from: string, to: string) => void;
  onCheck: (id: string, extend: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const scrollbar = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const lastSyncedLeft = useRef(0);
  const [view, setView] = useState({ left: 0, width: 0, height: 0 });
  const [focusedId, setFocusedId] = useState<string>();
  const inset = useRef(0);
  const pendingFocus = useRef<{ id: string; part: string; locate?: boolean } | undefined>(undefined);
  const virtual = photos.length > virtualPhotoThreshold;
  const hasPhotos = photos.length > 0;
  const numbered = useMemo(() => numberedSeries(photos), [photos]);
  const edges = useMemo(
    () => filmstripOffsets(photos, view.height, view.width, textScale),
    [photos, view.height, view.width, textScale],
  );
  const slotWidth = (index: number) => edges[index + 1] - edges[index];
  const activeIndex = useMemo(() => photos.findIndex(photo => photo.id === activeId), [photos, activeId]);
  const lastLocate = useRef(locateRequest);
  const range = photoListWindow(edges, view.left, view.width);
  const indexes = Array.from({ length: range.end - range.start }, (_, i) => range.start + i);
  const focusedIndex = useMemo(
    () => (virtual && focusedId ? photos.findIndex((photo) => photo.id === focusedId) : -1),
    [virtual, focusedId, photos],
  );
  if (virtual && focusedIndex >= 0 && !indexes.includes(focusedIndex)) indexes.push(focusedIndex);
  indexes.sort((a, b) => a - b);

  function updateView() {
    const node = list.current;
    if (!node) return;
    const { scrollLeft: left, clientWidth: width } = node;
    const height = node.parentElement!.clientHeight;
    setView((previous) =>
      previous.left === left && previous.width === width && previous.height === height
        ? previous
        : { left, width, height },
    );
  }
  // WebKit's overlay scrollbar can intercept clicks well above its visible
  // thumb. Keep the native scrollbar in a separate row. Mirror offsets in
  // the DOM so dragging it never requires a React render per pixel.
  useLayoutEffect(() => {
    const node = list.current!;
    const rail = scrollbar.current!;
    track.current!.style.width = `${node.scrollWidth}px`;
    lastSyncedLeft.current = node.scrollLeft;
    rail.scrollLeft = lastSyncedLeft.current;
  }, [edges]);

  function onScrollbarScroll() {
    const left = scrollbar.current!.scrollLeft;
    if (left === lastSyncedLeft.current) return;
    const node = list.current!;
    stopReveal(node);
    lastSyncedLeft.current = left;
    node.scrollLeft = left;
  }

  // Native scroll already moves the cards. Only recycle them when the
  // virtual window changes, keeping the offscreen indicator pixel-accurate.
  function onScroll() {
    const node = list.current!;
    const left = node.scrollLeft;
    if (left !== lastSyncedLeft.current) {
      lastSyncedLeft.current = left;
      scrollbar.current!.scrollLeft = left;
    }
    if (activeIndex >= 0) {
      onPositionChange(filmstripTarget(edges, activeIndex, inset.current, view.width, left).side);
    }
    if (!virtual) return;
    setView((previous) => {
      const before = previous === view ? range : photoListWindow(edges, previous.left, previous.width);
      const next = photoListWindow(edges, left, previous.width);
      return before.start === next.start && before.end === next.end ? previous : { ...previous, left };
    });
  }
  const lastShown = useRef<number | undefined>(undefined);
  function show(index: number, nearby = false) {
    const node = list.current;
    if (!node) return;
    const target = filmstripTarget(edges, index, inset.current, node.clientWidth, node.scrollLeft);
    reveal(node, "scrollLeft", target.reveal, nearby, updateView);
    updateView();
  }
  // The empty workspace hides the strip. Measure again before painting
  // the first photos, without waiting for the asynchronous resize event.
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => {
      inset.current = parseFloat(getComputedStyle(node).paddingLeft) || 0;
      updateView();
    };
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    measure();
    const rail = scrollbar.current!;
    const wheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.deltaX ||
        !event.deltaY ||
        node.scrollWidth <= node.clientWidth
      )
        return;
      const next = Math.max(
        0,
        Math.min(
          node.scrollWidth - node.clientWidth,
          node.scrollLeft +
            event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientWidth : 1),
        ),
      );
      if (next !== node.scrollLeft) {
        event.preventDefault();
        stopReveal(node);
        node.scrollLeft = next;
      }
    };
    node.addEventListener("wheel", wheel, { passive: false });
    rail.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stopReveal(node);
      resize.disconnect();
      node.removeEventListener("wheel", wheel);
      rail.removeEventListener("wheel", wheel);
    };
  }, [hasPhotos]);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || !view.width || !node.clientWidth || activeIndex < 0) {
      lastShown.current = undefined;
      return;
    }
    const previous = lastShown.current;
    lastShown.current = activeIndex;
    if (lastLocate.current !== locateRequest && activeId) {
      // A shortcut can unfold the strip. Wait for its measured card width,
      // then focus the current item even if the virtual window has to move.
      if (view.height !== node.parentElement!.clientHeight || view.width !== node.clientWidth) return;
      lastLocate.current = locateRequest;
      const { center } = filmstripTarget(edges, activeIndex, inset.current, node.clientWidth, node.scrollLeft);
      pendingFocus.current = { id: activeId, part: "photo-open-button", locate: true };
      reveal(node, "scrollLeft", Math.min(center, node.scrollWidth - node.clientWidth), previous !== undefined, updateView);
      updateView();
    } else {
      show(activeIndex, previous !== undefined && previous >= 0 && Math.abs(activeIndex - previous) === 1);
    }
  }, [activeId, activeIndex, edges, view.width, view.height, locateRequest]);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || !view.width || activeIndex < 0) return;
    onPositionChange(filmstripTarget(edges, activeIndex, inset.current, view.width, node.scrollLeft).side);
  }, [activeIndex, edges, view.width, onPositionChange]);
  useSelectionMotion(list, activeId, ".strip-cursor", edges);
  function restoreFocus() {
    const target = pendingFocus.current;
    if (!target) return;
    const index = photos.findIndex((photo) => photo.id === target.id);
    if (index < 0) {
      pendingFocus.current = undefined;
      return;
    }
    const row = virtual
      ? list.current?.querySelector(`[data-photo-id="${CSS.escape(target.id)}"]`)
      : list.current?.children[index];
    const button = row?.querySelector<HTMLButtonElement>(`.${target.part}`);
    if (button) {
      pendingFocus.current = undefined;
      button.focus({ preventScroll: true });
      if (target.locate && motionFor(button) !== "off") {
        row?.querySelector(".strip-cursor")?.animate(
          [{ boxShadow: "0 0 0 3px var(--accent)" }, { boxShadow: "0 0 0 0 transparent" }],
          { duration: 500, easing: "ease-out" },
        );
      }
    }
  }
  useLayoutEffect(restoreFocus);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      !(event.target instanceof Element) ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    const target = event.target;
    const vim = target.closest('[data-keymap="vim"]');
    const key =
      vim && ["h", "j", "k", "l"].includes(event.key.toLowerCase())
        ? "hk".includes(event.key.toLowerCase())
          ? "ArrowLeft"
          : "ArrowRight"
        : event.key;
    const checkPhoto =
      (key === " " || (vim && key === "v")) && target.closest(".photo-open-button,.photo-check-button");
    if (checkPhoto || ["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) {
      const slotId = target.closest<HTMLElement>("[data-photo-id]")?.dataset.photoId;
      const current = virtual
        ? photos.findIndex((photo) => photo.id === slotId)
        : [...list.current!.querySelectorAll(".photo-row")].indexOf(target.closest(".photo-row")!);
      if (current < 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (checkPhoto) {
        if (!event.repeat) onCheck(photos[current].id, event.shiftKey);
        return;
      }
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? photos.length - 1
            : Math.max(0, Math.min(photos.length - 1, current + (key === "ArrowRight" ? 1 : -1)));
      if (event.shiftKey && current !== next) onExtend(photos[current].id, photos[next].id);
      pendingFocus.current = { id: photos[next].id, part: "photo-open-button" };
      onActivate(photos[next].id);
      setFocusedId(photos[next].id);
      if (Math.abs(next - current) > 1) show(next);
      restoreFocus();
      return;
    }
    if (!virtual || event.key !== "Tab") return;
    const row = event.target.closest<HTMLElement>("[data-photo-id]");
    if (!row) return;
    const forward = !event.shiftKey && event.target.closest(".photo-open-button");
    const backward = event.shiftKey && event.target.closest(".photo-check-button");
    if (!forward && !backward) return;
    const index = photos.findIndex((photo) => photo.id === row.dataset.photoId) + (forward ? 1 : -1),
      photo = photos[index];
    if (!photo) return;
    event.preventDefault();
    event.stopPropagation();
    pendingFocus.current = { id: photo.id, part: forward ? "photo-check-button" : "photo-open-button" };
    setFocusedId(photo.id);
    show(index);
    restoreFocus();
  }
  return (<>
    <div
      className="photo-list"
      data-numbered={numbered || undefined}
      ref={list}
      onScroll={onScroll}
      onKeyDown={onKeyDown}
      onFocusCapture={(event) => {
        if (virtual)
          setFocusedId(
            (event.target as HTMLElement).closest<HTMLElement>("[data-photo-id]")?.dataset.photoId,
          );
      }}
      onBlurCapture={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          setFocusedId(undefined);
      }}
    >
      {!photos.length ? (
        empty
      ) : !virtual ? (
        photos.map((photo, index) => renderPhoto(photo, slotWidth(index)))
      ) : (
        <div
          className="virtual-photo-list"
          role="list"
          aria-label="项目照片"
          style={{ width: edges[photos.length] }}
        >
          {indexes.map((index) => (
            <div
              className="virtual-photo-slot"
              role="listitem"
              aria-posinset={index + 1}
              aria-setsize={photos.length}
              key={photos[index].id}
              data-photo-id={photos[index].id}
              style={{ left: edges[index], width: slotWidth(index) }}
            >
              {renderPhoto(photos[index], slotWidth(index))}
            </div>
          ))}
        </div>
      )}
    </div>
    <div className="filmstrip-scrollbar" ref={scrollbar} aria-hidden="true" tabIndex={-1}
      onPointerDown={() => stopReveal(list.current!)} onScroll={onScrollbarScroll}>
      <div ref={track} />
    </div>
  </>);
}
