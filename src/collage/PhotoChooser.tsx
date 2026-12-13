import { useMemo, useState } from "react";
import { X } from "@phosphor-icons/react";
import { Modal } from "../Modal";
import { PhotoGrid } from "../workspace/PhotoGrid";
import { usePhotoSelection } from "../workspace/usePhotoSelection";
import type { PhotoAsset } from "../types";

export function PhotoChooser({
  photos,
  initial,
  textScale,
  onApply,
  onClose,
}: {
  photos: PhotoAsset[];
  initial: PhotoAsset[];
  textScale: number;
  onApply: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(() => initial.map((photo) => photo.id));
  const [active, setActive] = useState(initial[0]?.id ?? photos[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const value = query.normalize("NFKC").toLowerCase().trim();
    return value
      ? photos.filter((photo) => photo.fileName.normalize("NFKC").toLowerCase().includes(value))
      : photos;
  }, [photos, query]);
  const { toggleChecked, extendChecked, selectVisible } = usePhotoSelection(
    visible,
    active,
    checked,
    setChecked,
  );
  const checkedSet = useMemo(() => new Set(checked), [checked]);
  const hidden = checked.length - visible.filter((item) => checkedSet.has(item.id)).length;
  function confirm() {
    if (checked.length) onApply(checked);
  }
  return (
    <Modal onClose={onClose}>
      <section role="dialog" aria-label="为拼图选择照片" aria-modal="true" className="collage-chooser">
        <header className="contact-sheet-header">
          <h2>选择拼图照片</h2>
          <span>仅影响这次拼图，按勾选顺序排列</span>
          <button type="button" className="icon-button" aria-label="取消拼图选片" onClick={onClose}>
            <X />
          </button>
        </header>
        <PhotoGrid
          picking
          photos={visible}
          active={active}
          total={photos.length}
          checked={checkedSet}
          size={172}
          textScale={textScale}
          query={query}
          onQuery={setQuery}
          onClear={() => setQuery("")}
          onActivate={setActive}
          onCheck={toggleChecked}
          onExtend={extendChecked}
          onSelectAll={() => selectVisible("all")}
          onEdit={confirm}
        />
        <footer className="contact-sheet-footer">
          <div>
            <button type="button" className="button secondary" onClick={() => selectVisible("all")}>
              {query ? "全选结果" : "全选"}
            </button>
            <button type="button" className="button secondary" onClick={() => selectVisible("none")}>
              {query ? "取消结果" : "清空选择"}
            </button>
            <span role="status">
              已选 {checked.length} 张{hidden > 0 ? ` · 含筛选外 ${hidden} 张` : ""}
            </span>
          </div>
          <div>
            <button type="button" className="button secondary" onClick={onClose}>
              取消
            </button>
            <button type="button" className="button primary" disabled={!checked.length} onClick={confirm}>
              使用这 {checked.length} 张
            </button>
          </div>
        </footer>
      </section>
    </Modal>
  );
}
