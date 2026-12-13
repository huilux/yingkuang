import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { reveal, stopReveal, useSelectionMotion } from "./workspace/navigation-motion";
import type { PhotoAsset } from "./types";
import { photoListWindow, filmstripCardWidth, virtualPhotoThreshold } from "./photo-list-window";

/** Only cards in the viewport own image elements; the complete photo data stays in App. */
export function PhotoList({
  photos,
  activeId,
  textScale,
  renderPhoto,
  empty,
  onActivate,
  onExtend,
  onCheck,
}: {
  photos: PhotoAsset[];
  activeId?: string;
  textScale: number;
  renderPhoto: (photo: PhotoAsset) => ReactNode;
  empty: ReactNode;
  onActivate: (id: string) => void;
  onExtend: (from: string, to: string) => void;
  onCheck: (id: string, extend: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 0, height: 0 });
  const [focusedId, setFocusedId] = useState<string>();
  const pendingFocus = useRef<{ id: string; part: string } | undefined>(undefined);
  const virtual = photos.length > virtualPhotoThreshold;
  const photoCardWidth = filmstripCardWidth(view.height, textScale);
  const range = photoListWindow(photos.length, view.left, view.width, photoCardWidth);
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
    const { scrollLeft: left, clientWidth: width, clientHeight: height } = node;
    setView((previous) =>
      previous.left === left && previous.width === width && previous.height === height
        ? previous
        : { left, width, height },
    );
  }
  const lastShown = useRef<number | undefined>(undefined);
  function show(index: number, nearby = false) {
    const node = list.current;
    if (!node) return;
    const left = index * photoCardWidth;
    const right = left + photoCardWidth + (parseFloat(getComputedStyle(node).paddingLeft) || 0);
    const target = left < node.scrollLeft ? left : Math.max(node.scrollLeft, right - node.clientWidth);
    reveal(node, "scrollLeft", target, nearby, updateView);
    updateView();
  }
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const resize = new ResizeObserver(updateView);
    resize.observe(node);
    updateView();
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
        node.scrollLeft = next;
      }
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stopReveal(node);
      resize.disconnect();
      node.removeEventListener("wheel", wheel);
    };
  }, []);
  useLayoutEffect(() => {
    const index = photos.findIndex((photo) => photo.id === activeId);
    const previous = lastShown.current;
    lastShown.current = index;
    if (index >= 0) show(index, previous !== undefined && previous >= 0 && Math.abs(index - previous) === 1);
  }, [activeId, virtual, photos, view.width, photoCardWidth]);
  useSelectionMotion(list, activeId, ".strip-cursor", photoCardWidth);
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
  return (
    <div
      className="photo-list"
      ref={list}
      style={{ "--photo-card-width": `${photoCardWidth}px` } as CSSProperties}
      onScroll={updateView}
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
        photos.map(renderPhoto)
      ) : (
        <div
          className="virtual-photo-list"
          role="list"
          aria-label="项目照片"
          style={{ width: photos.length * photoCardWidth }}
        >
          {indexes.map((index) => (
            <div
              className="virtual-photo-slot"
              role="listitem"
              aria-posinset={index + 1}
              aria-setsize={photos.length}
              key={photos[index].id}
              data-photo-id={photos[index].id}
              style={{ left: index * photoCardWidth, width: photoCardWidth }}
            >
              {renderPhoto(photos[index])}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
