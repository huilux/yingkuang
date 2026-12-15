import type { projectDependencies } from "./project-migration";
import type { PhotoAsset } from "./types";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowSquareOut, CheckCircle, DotsThree, FilePlus, FloppyDisk, FolderOpen, Trash, WarningCircle, X } from "@phosphor-icons/react";
import { Modal } from "./Modal";
import type { ProjectInfo } from "./session-storage";
import type { RecentProject } from "./project-files";

type Props = {
  dependencies: ReturnType<typeof projectDependencies>;
  photoCount: number;
  collageCount?: number;
  relink?: { pairs: { oldPath: string; photo: PhotoAsset }[]; unresolved: number };
  onLocate: () => void;
  onApplyRelink: () => void;
  onCancelRelink: () => void;
  onPortable: (name: string) => void;
  project?: ProjectInfo;
  dirty: boolean;
  busy: boolean;
  reading: boolean;
  status: string;
  error: string;
  recent: RecentProject[];
  onSave: (name: string, asNew: boolean) => void;
  onOpen: (path?: string) => void;
  onNew: (name: string) => void;
  onRemoveRecent: (path: string) => void;
  onDelete: (path: string) => Promise<void>;
  onCancelRead: () => void;
  onClose: () => void;
};

export function ProjectDialog({ dependencies, photoCount, collageCount=0, relink, onLocate, onApplyRelink, onCancelRelink, onPortable, project, dirty, busy, reading, status, error, recent, onSave, onOpen, onNew, onRemoveRecent, onDelete, onCancelRead, onClose }: Props) {
  const title = useId(), nameHint = useId(), portableHint = useId();
  const deleteTitle = useId(), deleteHint = useId();
  const [name, setName] = useState(project?.name ?? "");
  const [creating, setCreating] = useState(false), [newName, setNewName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ path: string; name: string }>();
  const [deleteError, setDeleteError] = useState("");
  const deleteRunning = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      dialog.current?.querySelectorAll<HTMLDetailsElement>(".project-menu[open]").forEach(menu => {
        if (!menu.closest("[inert]") && !menu.contains(event.target as Node)) {
          menu.open = false;
          if (menu.contains(document.activeElement)) menu.querySelector("summary")?.focus({ preventScroll: true });
        }
      });
    };
    const closeOnMove = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".project-menu-options")) return;
      dialog.current?.querySelectorAll<HTMLDetailsElement>(".project-menu[open]").forEach(menu => {
        menu.open = false;
        if (menu.contains(document.activeElement)) menu.querySelector("summary")?.focus({ preventScroll: true });
      });
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("scroll", closeOnMove, true);
    window.addEventListener("resize", closeOnMove);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("scroll", closeOnMove, true);
      window.removeEventListener("resize", closeOnMove);
    };
  }, []);
  useEffect(() => {
    if (busy) dialog.current?.querySelectorAll<HTMLDetailsElement>(".project-menu[open]").forEach(menu => { menu.open = false; });
  }, [busy]);
  useLayoutEffect(() => {
    setName(project?.name ?? "");
    setCreating(false);
    setNewName("");
  }, [project?.id, project?.name]);
  useLayoutEffect(() => {
    const input = nameInput.current;
    if (!busy && input && !input.closest('[inert]') && (creating || !input.closest('[role="dialog"]')?.contains(document.activeElement))) input.focus();
  }, [busy, creating, pendingDelete, project?.path]);
  const missingFonts = dependencies.customFonts.filter(font => !font.available).length;
  const missingProfile = dependencies.personalFields.filter(field => !field.available).length;
  const needsAttention = dependencies.missingOriginals + missingFonts + missingProfile;
  const portableDisabled = busy || photoCount === 0 || dependencies.missingOriginals > 0;
  const state = project?.path ? (dirty ? "有未保存的修改" : "项目已保存") : "尚未保存项目文件";
  const value = creating ? newName : name;
  const updateName = creating ? setNewName : setName;
  function requestDelete(item: { path: string; name: string }) {
    if (busy) return;
    setDeleteError("");
    setPendingDelete(item);
  }
  async function confirmDelete() {
    if (!pendingDelete || busy || deleteRunning.current) return;
    deleteRunning.current = true;
    setDeleteError("");
    try { await onDelete(pendingDelete.path); setPendingDelete(undefined); }
    catch (error) { setDeleteError(error instanceof Error ? error.message : String(error)); }
    finally { deleteRunning.current = false; }
  }
  function projectMenu(item: { path: string; name: string }, current: boolean, removable: boolean) {
    return <details className="project-menu" onToggle={event => {
      const menu = event.currentTarget;
      if (!menu.open) return;
      if (busy) { menu.open = false; return; }
      dialog.current?.querySelectorAll<HTMLDetailsElement>(".project-menu[open]").forEach(other => { if (other !== menu) other.open = false; });
      const bounds = menu.querySelector("summary")!.getBoundingClientRect();
      const options = menu.querySelector<HTMLElement>(".project-menu-options")!;
      const width = Math.min(256, innerWidth - 32), height = options.scrollHeight;
      const below = innerHeight - bounds.bottom - 16, above = bounds.top - 16;
      const upward = below < height && above > below;
      const maxHeight = Math.max(36, upward ? above : below);
      menu.style.setProperty("--project-menu-left", `${Math.max(16, Math.min(bounds.right - width, innerWidth - width - 16))}px`);
      menu.style.setProperty("--project-menu-top", `${upward ? bounds.top - Math.min(height, maxHeight) - 4 : bounds.bottom + 4}px`);
      menu.style.setProperty("--project-menu-height", `${maxHeight}px`);
    }} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
      const menu = event.currentTarget, trigger = menu.querySelector("summary");
      if (event.key === "Escape" && menu.open) {
        event.preventDefault(); event.stopPropagation(); menu.open = false; trigger?.focus();
      } else if (!busy && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); menu.open = true;
        const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index < 0 ? event.key === "ArrowDown" ? 0 : buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }
    }}>
      <summary aria-label={removable ? `项目操作 ${item.name}` : "当前项目更多操作"} title={removable ? "项目操作" : "当前项目更多操作"} aria-disabled={busy} tabIndex={busy ? -1 : 0} onClick={event => { if (busy) event.preventDefault(); }}><DotsThree aria-hidden="true" /></summary>
      <div className="project-menu-options">
        {removable && <button type="button" disabled={busy} aria-label={`从最近列表移除 ${item.name}`} onClick={event => {
          const menu = event.currentTarget.closest("details")!;
          menu.open = false;
          nameInput.current?.focus({ preventScroll: true });
          onRemoveRecent(item.path);
        }}><X aria-hidden="true" />从最近列表移除</button>}
        {(!current || !removable) && <button type="button" className="project-delete-action" disabled={busy} aria-label={current ? "删除当前项目文件" : `删除项目文件 ${item.name}`} onClick={event => {
          const menu = event.currentTarget.closest("details")!;
          menu.open = false;
          menu.querySelector("summary")?.focus({ preventScroll: true });
          requestDelete(item);
        }}><Trash aria-hidden="true" />删除项目文件</button>}
      </div>
    </details>;
  }

  return <><Modal className="modal-backdrop project-modal-backdrop" onClose={busy ? undefined : creating ? ()=>setCreating(false) : onClose}>
    <section ref={dialog} className="compact-dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby={title} aria-busy={busy}>
      <div className="compact-dialog-header">
        <div><h2 id={title}>项目管理</h2><span>{state}</span></div>
        <button className="icon-button quiet" type="button" aria-label="关闭项目窗口" disabled={busy} onClick={onClose}><X /></button>
      </div>
      <div className="project-toolbar">
        <button className="button secondary" type="button" disabled={busy} onClick={() => onOpen()}><FolderOpen />打开项目文件</button>
        <button className="button secondary" type="button" disabled={busy || creating} onClick={() => { setNewName(""); setCreating(true); onCancelRelink(); }}><FilePlus />新建空白项目</button>
      </div>
      <div className="compact-dialog-body project-columns">
        <div className="project-main">
          <section className="project-current" data-creating={creating||undefined} aria-label={creating ? "新建项目" : "当前项目"}>
            <div className="project-section-heading"><h3>{creating ? "新建项目" : "当前项目"}</h3>{!creating && <span>{photoCount} 张照片{collageCount?` · ${collageCount} 份拼图`:""}</span>}</div>
            <form onSubmit={event => { event.preventDefault(); if (!busy) creating ? onNew(newName.trim() || "未命名项目") : onSave(name.trim() || "未命名项目", false); }}>
              <label className="field"><span>项目名称</span><div className="project-name-input">
                <input ref={nameInput} className="text-input" aria-label="项目名称" aria-describedby={nameHint} data-modal-initial={busy ? undefined : true} maxLength={120} value={value} placeholder="未命名项目" disabled={busy} onChange={event => updateName(event.currentTarget.value)} />
                {value && <button className="icon-button quiet" type="button" aria-label="清空项目名称" disabled={busy} onClick={() => { updateName(""); nameInput.current?.focus(); }}><X /></button>}
              </div></label>
              <p id={nameHint} className="project-name-hint">{creating ? "留空将使用“未命名项目”。创建前可选择保存当前工作。" : "保存照片编辑、拼图草稿及导出设置。名称留空时使用“未命名项目”。"}</p>
              {!creating && project?.path && <p className="project-file-path"><strong>当前文件</strong><span title={project.path}>{project.path}</span></p>}
              <div className="project-actions">
                <button className="button primary" type="submit" disabled={busy}><FloppyDisk />{creating ? "创建项目" : "保存项目"}</button>
                {creating ? <button className="button secondary" type="button" disabled={busy} onClick={() => setCreating(false)}>取消新建</button> : <button className="button secondary" type="button" disabled={busy} onClick={() => onSave(name.trim() || "未命名项目", true)}>另存项目</button>}
                {!creating && project?.path && projectMenu(project, true, false)}
              </div>
            </form>
          </section>
          {!creating && <section className="project-dependencies" aria-label="项目迁移与依赖">
            <div className="project-section-heading"><h3>迁移与依赖</h3><span className={needsAttention ? "dependency-warning" : ""}>{needsAttention ? `${needsAttention} 项待处理` : "本机依赖完整"}</span></div>
            <p>换电脑继续编辑时，将原图和项目文件一起保存。</p>
            <div className="project-portable">
              <button className="button secondary" type="button" disabled={portableDisabled} aria-describedby={portableHint} onClick={() => onPortable(name.trim() || "未命名项目")}><ArrowSquareOut />保存便携项目文件夹</button>
              <p id={portableHint}>{dependencies.missingOriginals ? "请先定位缺失原图，再保存便携项目。" : !photoCount ? "添加照片后可创建包含原图的便携副本。" : "原图统一放入 photos 文件夹；自定义字体和个人署名需另行迁移。"}</p>
            </div>
            <dl className="project-dependency-list">
              <div><dt>原图</dt><dd className={dependencies.missingOriginals ? "dependency-warning" : ""}>{dependencies.missingOriginals ? <WarningCircle /> : <CheckCircle />}{dependencies.missingOriginals ? `缺失 ${dependencies.missingOriginals} 张` : `${photoCount} 张均可用`}</dd></div>
              <div><dt>字体</dt><dd>{dependencies.customFonts.length ? `${dependencies.customFonts.length} 款自定义字体，需另行导入` : "使用内置字体"}</dd></div>
              <div><dt>个人署名</dt><dd>{dependencies.personalFields.length ? "需在目标电脑重新设置" : "无本机署名依赖"}</dd></div>
            </dl>
            {dependencies.customFonts.map(font => <p key={font.family} className={`dependency-path${font.available ? "" : " dependency-warning"}`} title={font.family}>自定义字体：{font.label} · {font.available ? "本机可用" : "本机缺失，请重新导入"}</p>)}
            {dependencies.personalFields.map(field => <p key={field.source} className={field.available ? "" : "dependency-warning"}>个人{field.source === "profileName" ? "署名" : field.source === "profileCopyright" ? "版权" : "PNG 签名"}：{field.available ? "本机已设置" : "尚未设置"}</p>)}
            {dependencies.missingOriginals > 0 && <button className="button secondary" type="button" disabled={busy} onClick={onLocate}>按目录重新定位原图</button>}
            {relink && <div className="directory-relink" role="region" aria-label="目录重定位预览">
              <p>可恢复 {relink.pairs.length} 张；未匹配、重名歧义或尺寸不符 {relink.unresolved} 张，需单独定位。</p>
              <p>请核对路径。同名同尺寸仍可能是不同照片。</p>
              <div className="directory-relink-paths">{relink.pairs.map(pair => <p className="dependency-path" key={pair.oldPath}>{pair.oldPath} → {pair.photo.path}</p>)}</div>
              <div className="project-actions"><button className="button secondary" type="button" disabled={busy} onClick={onCancelRelink}>取消目录重定位</button><button className="button primary" type="button" disabled={busy || !relink.pairs.length} onClick={onApplyRelink}>确认恢复匹配照片</button></div>
            </div>}
          </section>}
        </div>
        <aside className="recent-projects" aria-label="最近项目">
          <div className="project-section-heading"><h3>最近项目</h3><span>{recent.length}</span></div>
          {recent.length ? recent.map(item => <div className="recent-project-row" key={item.path}>
            <button type="button" disabled={busy} aria-label={`打开最近项目 ${item.name}`} onClick={() => onOpen(item.path)}>{item.cover && <img className="project-cover" src={item.cover} alt="" />}<strong title={item.name}>{item.name}</strong>{item.path === project?.path && <span className="recent-project-current">当前项目</span>}<small title={item.path}>{item.path}</small></button>
            {projectMenu(item, item.path === project?.path, true)}
          </div>) : <p className="project-recent-empty">保存或打开项目后，会在这里显示最近记录。</p>}
        </aside>
      </div>
      {(status || error || reading) && <div className="project-feedback" aria-live="polite">
        {status && <p role="status">{status}</p>}{error && <p role="alert" className="field-message">{error}</p>}
        {reading && <button className="button secondary" type="button" onClick={onCancelRead}>停止读取项目</button>}
      </div>}
      <footer><span>项目与本机模板库独立保存</span><button className="button secondary" type="button" disabled={busy} onClick={onClose}>返回编辑</button></footer>
    </section>
  </Modal>
    {pendingDelete && <Modal className="modal-backdrop project-modal-backdrop" onClose={busy ? undefined : () => setPendingDelete(undefined)}>
      <section className="compact-dialog project-delete-dialog" role="dialog" aria-modal="true" aria-labelledby={deleteTitle} aria-describedby={deleteHint} aria-busy={busy}>
        <div className="compact-dialog-header"><h2 id={deleteTitle}>删除磁盘上的项目文件？</h2></div>
        <div className="compact-dialog-body">
          <p className="project-delete-target"><strong>{pendingDelete.name}</strong><span>{pendingDelete.path}</span></p>
          <p id={deleteHint}>确认后将永久删除此项目文件，无法在应用内撤销。原图、便携项目中的 photos 文件夹和当前编辑内容都会保留。</p>
          <p>如果删除的是当前项目，文件关联会解除，下次保存时需重新选择位置。</p>
          {deleteError && <p className="field-message" role="alert">{deleteError}</p>}
        </div>
        <footer><button data-modal-initial className="button secondary" type="button" disabled={busy} onClick={() => setPendingDelete(undefined)}>取消删除</button><button className="button secondary project-delete-action" type="button" disabled={busy} aria-label="确认删除项目文件" onClick={() => { void confirmDelete(); }}><Trash />{busy ? "正在删除…" : "确认删除项目文件"}</button></footer>
      </section>
    </Modal>}
  </>;
}
