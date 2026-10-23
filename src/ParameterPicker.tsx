import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "@phosphor-icons/react";
import { filterParameterOptions, parameterCategories, parameterOptions, type ParameterCategory, type ParameterOption } from "./parameter-options";
import type { LayerSource, PhotoAsset } from "./types";

export function ParameterPicker({ photo, onAdd, onOpenProfile }: { photo?: PhotoAsset; onAdd: (source: LayerSource) => void; onOpenProfile?: () => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ParameterCategory>("common");
  const [position, setPosition] = useState({left:8,top:8});
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const options = filterParameterOptions(parameterOptions(photo), category, query);
  const searching = !!query.trim();
  const quick = !searching ? options.filter(option => option.category === "personal") : [];
  const listed = options.filter(option => !quick.includes(option));

  useEffect(() => { if (optionsRef.current) optionsRef.current.scrollTop = 0; }, [category, query]);

  useEffect(() => { setOpen(false); }, [photo?.id]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    const resize=()=>setOpen(false);
    window.addEventListener("resize",resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      window.removeEventListener("resize",resize);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function show() {
    const bounds=trigger.current?.getBoundingClientRect();
    if(bounds)setPosition({left:Math.max(8,Math.min(innerWidth-348,bounds.left)),top:Math.min(bounds.bottom+8,innerHeight-200)});
    setQuery(""); setCategory("common"); setOpen(true);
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
      event.stopPropagation();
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
    return <button type="button" key={option.source} data-parameter-source={option.source} onClick={() => { onAdd(option.source); close(); }}>
      <span className="parameter-option-heading"><strong title={option.label}>{option.label}</strong><em>{option.status}</em></span>
      {!quick.includes(option) && <small title={option.sourceLabel}>{option.sourceLabel}</small>}
      <span className={`parameter-option-value${option.source === "signatureImage" && photo?.profile?.signatureDataUrl ? " has-signature" : ""}`} title={option.preview}>
        {option.source === "signatureImage" && photo?.profile?.signatureDataUrl && <img src={photo.profile.signatureDataUrl} alt="" />}<span>{option.preview}</span>
      </span>
    </button>;
  }

  return <div className="layer-add-wrap" ref={wrapper}>
    <button className="parameter-picker-trigger" ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} title="添加文字、个人署名或照片参数" onClick={() => open ? close() : show()} onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); show(); } }}><Plus aria-hidden="true" /> 添加水印</button>
    {open && <div id={id} className="layer-add-menu" style={{position:"fixed",left:position.left,top:position.top,right:"auto",width:Math.min(340,innerWidth-16),maxHeight:Math.min(520,innerHeight-position.top-10)}} role="dialog" aria-labelledby={`${id}-title`} onKeyDown={onKeyDown}>
      <div className="parameter-picker-heading"><strong id={`${id}-title`}>添加水印元素</strong><button className="icon-button" type="button" aria-label="关闭参数选择" onClick={close}><X aria-hidden="true" /></button></div>
      <input ref={search} autoFocus type="search" aria-label="搜索水印元素" placeholder="搜索全部：签名、作者、ISO…" value={query} onChange={event => setQuery(event.currentTarget.value)} />
      <div className="parameter-categories" role="group" aria-label="参数分类">{parameterCategories.map(item => <button key={item.id} type="button" aria-pressed={!searching && category === item.id} onClick={() => { setCategory(item.id); setQuery(""); }}>{item.label}</button>)}</div>
      <div className="layer-add-options" ref={optionsRef} aria-label="可添加的水印元素">
        {!!quick.length && <section className="parameter-option-group" aria-label="文字与个人署名"><h3>文字与个人署名</h3><div className="parameter-quick-options">{quick.map(optionButton)}</div></section>}
        {!!listed.length && <section className="parameter-option-group" aria-label={searching ? "全部分类搜索结果" : "照片参数"}><h3>{searching ? "全部分类搜索结果" : category === "common" ? "常用照片参数" : parameterCategories.find(item => item.id === category)?.label}</h3>{listed.map(optionButton)}</section>}
        {!options.length && <div className="parameter-picker-empty"><p>{searching ? "没有匹配的元素，试试「签名」「姓名」或 EXIF 标签。" : "这张照片没有读取到其他 EXIF 字段。"}</p><button type="button" onClick={() => { setQuery(""); setCategory("common"); search.current?.focus(); }}>{searching ? "清除搜索" : "查看常用元素"}</button></div>}
      </div>
      <div className="parameter-picker-footer"><p className="parameter-picker-hint" role="status">{options.length} 项 · ↑↓ 选择 · Enter 添加 · Esc 关闭</p>{onOpenProfile && <button className="parameter-profile-link" type="button" onClick={() => { close(); onOpenProfile(); }}>管理个人署名</button>}</div>
    </div>}
  </div>;
}
