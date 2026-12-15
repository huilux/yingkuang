import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Aperture, Camera, ImageSquare, MagnifyingGlass, Palette, Plus, Stack,
  Signature, SquaresFour, Tag, User, X,
} from "@phosphor-icons/react";
import { layerIcon } from "./watermark-icons";
import { defaultPaletteOptions, resolvePaletteColors } from "./layer-graphics";
import { extractPhotoPalette } from "./photo-colors";
import { filterParameterOptions, parameterCategories, parameterOptions, type ParameterCategory, type ParameterOption } from "./parameter-options";
import type { LayerSource, PhotoAsset } from "./types";

const categoryIcons = {
  common: SquaresFour, personal: Signature, graphic: Stack, shooting: Aperture,
  equipment: Camera, photo: ImageSquare, exif: Tag,
} satisfies Record<ParameterCategory, typeof Tag>;

function PaletteSample({ photo }: { photo?: PhotoAsset }) {
  const [colors, setColors] = useState<string[]>([]);
  useEffect(() => {
    if (!photo) return;
    let active = true;
    const options = defaultPaletteOptions();
    void extractPhotoPalette(photo, options.count).then(result => {
      if (active) setColors(resolvePaletteColors(options, result));
    });
    return () => { active = false; };
  }, [photo]);
  return colors.length ? (
    <span className="parameter-swatches" aria-hidden="true">
      {colors.map((color, i) => <span key={i} style={{ backgroundColor: color }} />)}
    </span>
  ) : <Palette aria-hidden="true" />;
}

export function ParameterPicker({ photo, onAdd, onOpenProfile }: { photo?: PhotoAsset; onAdd: (source: LayerSource) => void; onOpenProfile?: () => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ParameterCategory>("common");
  const [position, setPosition] = useState<{left: number; top?: number; bottom?: number; width: number; maxHeight: number}>();
  const open = !!position;
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const options = open ? filterParameterOptions(parameterOptions(photo), category, query) : [];
  const searching = !!query.trim();
  const common = !searching && category === "common";
  const personal = common ? options.filter(item => item.category === "personal") : [];
  const graphics = common ? options.filter(item => item.category === "graphic") : [];
  const listed = common ? options.filter(item => item.category !== "personal" && item.category !== "graphic") : options;
  const listTitle = searching ? "搜索结果" : common ? "照片参数" : parameterCategories.find(item => item.id === category)?.label;

  useEffect(() => { if (optionsRef.current) optionsRef.current.scrollTop = 0; }, [category, query]);

  useEffect(() => { setPosition(undefined); }, [photo?.id]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setPosition(undefined);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    const resize = () => setPosition(undefined);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  function close() {
    setPosition(undefined);
    trigger.current?.focus({ preventScroll: true });
  }

  function show() {
    const button = trigger.current;
    if (!button) return;
    const bounds = button.getBoundingClientRect();
    const fontSize = parseFloat(getComputedStyle(button).fontSize);
    const width = Math.min(350 + 13 * fontSize, innerWidth - 20);
    const left = bounds.left + width <= innerWidth - 10 ? bounds.left : bounds.right - width;
    const below = innerHeight - bounds.bottom - 18;
    const above = bounds.top - 18;
    const placeAbove = below < 350 && above > below;
    const maxHeight = Math.min(480 + 9 * fontSize, placeAbove ? above : below);
    setPosition({
      left: Math.max(10, Math.min(left, innerWidth - width - 10)),
      ...(placeAbove ? { bottom: innerHeight - bounds.top + 8 } : { top: bounds.bottom + 8 }),
      width,
      maxHeight,
    });
    setQuery("");
    setCategory("common");
  }

  function clearSearch() {
    setQuery("");
    search.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Preserve native input/button behavior, but keep picker keys away from
    // canvas shortcuts (including Delete and arrows on category buttons).
    event.stopPropagation();
    // Candidate cancellation belongs to the IME, not the picker or canvas.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    const buttons = Array.from(optionsRef.current?.querySelectorAll<HTMLButtonElement>("button[data-parameter-source]") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const inSearch = event.target === search.current;
    const inCategories = event.target instanceof Element && !!event.target.closest(".parameter-categories");
    if ((!inSearch && !inCategories && index < 0) || !buttons.length) return;
    let target: HTMLElement | undefined;
    if (event.key === "ArrowDown") target = inSearch || inCategories ? buttons[0] : buttons[index + 1] ?? search.current!;
    if (event.key === "ArrowUp") target = inSearch ? buttons[buttons.length - 1] : inCategories ? search.current! : buttons[index - 1] ?? search.current!;
    if (index >= 0 && event.key === "Home") target = buttons[0];
    if (index >= 0 && event.key === "End") target = buttons[buttons.length - 1];
    if (target) {
      event.preventDefault();
      event.stopPropagation();
      target.focus();
    }
  }

  function optionButton(option: ParameterOption) {
    const Icon = layerIcon(option.source);
    const graphic = option.category === "graphic";
    const signature = option.source === "signatureImage" && photo?.profile?.signatureDataUrl;
    const missing = !option.value && option.source !== "custom" && !graphic;
    const preview = missing ? option.status : option.preview;
    const showSource = !common && !graphic && option.category !== "personal";
    return (
      <button
        type="button"
        key={option.source}
        className={`parameter-option${showSource ? " with-source" : graphic ? " with-graphic" : ""}`}
        data-parameter-source={option.source}
        title={`${option.label} · ${option.sourceLabel}\n${option.preview}`}
        onClick={() => { onAdd(option.source); close(); }}
      >
        {graphic ? (
          <span className="parameter-graphic-sample" aria-hidden="true">
            {option.source === "shape" ? <span className="parameter-line-sample" /> :
              option.source === "paletteStrip" ? <PaletteSample photo={photo} /> : <Aperture />}
          </span>
        ) : option.source === "profileCopyright" || option.source === "copyright" ? (
          <span className="parameter-copyright" aria-hidden="true">©</span>
        ) : <Icon aria-hidden="true" />}
        <span className="parameter-option-label">{option.label}</span>
        {showSource && <small>{option.sourceLabel}</small>}
        {(!graphic || !common) && (
          <span className={`parameter-option-value${missing ? " is-missing" : ""}`}>
            {signature ? <img src={signature} alt="当前 PNG 签名" /> : preview}
            {!missing && <span className="visually-hidden">{option.status}</span>}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="layer-add-wrap" ref={wrapper}>
      <button
        className="parameter-picker-trigger"
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title="添加文字、个人署名或照片参数"
        onClick={() => open ? close() : show()}
        onKeyDown={event => {
          if (open) event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            event.stopPropagation();
            if (open) search.current?.focus();
            else show();
          } else if (open && event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}
      >
        <Plus aria-hidden="true" /> 添加水印
      </button>
      {open && (
        <div id={id} className="layer-add-menu" style={position} role="dialog" aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}>
          <div className="parameter-picker-heading">
            <h2 id={`${id}-title`}>添加水印</h2>
            <div className="parameter-search">
              <MagnifyingGlass aria-hidden="true" />
              <input ref={search} autoFocus type="search" aria-label="搜索水印元素" placeholder="搜索文字、图形或拍摄参数" value={query} onChange={event => setQuery(event.currentTarget.value)} />
              {query && <button type="button" title="清除搜索" aria-label="清除搜索" onClick={clearSearch}><X aria-hidden="true" /></button>}
            </div>
            <button type="button" className="parameter-close" title="关闭参数选择" aria-label="关闭参数选择" onClick={close}><X aria-hidden="true" /></button>
          </div>
          <div className="parameter-picker-body">
            <div className="parameter-categories" role="group" aria-label="参数分类">
              {parameterCategories.map(item => {
                const Icon = categoryIcons[item.id];
                return (
                  <button key={item.id} type="button" aria-pressed={!searching && category === item.id}
                    onClick={() => { setCategory(item.id); setQuery(""); }}>
                    <Icon aria-hidden="true" />{item.label}
                  </button>
                );
              })}
            </div>
            <div className="layer-add-options" ref={optionsRef} aria-label="可添加的水印元素">
              {!!personal.length && (
                <section className="parameter-option-group" aria-label="文字与个人署名">
                  <h3>文字与署名</h3>
                  <div className="parameter-quick-options">{personal.map(optionButton)}</div>
                </section>
              )}
              {!!graphics.length && (
                <section className="parameter-option-group" aria-label="装饰图形">
                  <h3>装饰图形</h3>
                  <div className="parameter-graphic-options">{graphics.map(optionButton)}</div>
                </section>
              )}
              {!!listed.length && (
                <section className={`parameter-option-group ${common ? "parameter-common" : "parameter-results"}`} aria-label={listTitle}>
                  <h3>{listTitle}{!common && <span>{listed.length}</span>}</h3>
                  {listed.map(optionButton)}
                </section>
              )}
              {!options.length && (
                <div className="parameter-picker-empty">
                  {searching ? <MagnifyingGlass aria-hidden="true" /> : <Tag aria-hidden="true" />}
                  <p>{searching ? "没有匹配的水印元素" : "这张照片没有其他 EXIF 字段"}</p>
                  <button type="button" onClick={() => { if (!searching) setCategory("common"); clearSearch(); }}>
                    {searching ? "清除搜索" : "查看常用元素"}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="parameter-picker-footer">
            {onOpenProfile && (
              <button className="parameter-profile-link" type="button" onClick={() => { close(); onOpenProfile(); }}>
                <User aria-hidden="true" />管理个人署名
              </button>
            )}
            <p className="parameter-picker-hint" role="status">
              <span className="visually-hidden">{options.length} 项</span>
              <span><kbd>↑↓</kbd> 选择</span><span><kbd>Enter</kbd> 添加</span><span><kbd>Esc</kbd> 关闭</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
