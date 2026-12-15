import { filmstripLayouts, type FilmstripLayout } from "../ui-preferences";

const labels = {
  canvas: "画布下方",
  left: "向左延伸",
  right: "向右延伸",
  full: "窗口全宽",
};

export function FilmstripLayoutPicker({ value, showLibrary, onChange }: {
  value: FilmstripLayout;
  showLibrary: boolean;
  onChange: (layout: FilmstripLayout) => void;
}) {
  return (
    <div className="strip-layout-picker" role="group" aria-label="胶片栏位置">
      <strong>胶片栏布局</strong>
      <div className="strip-layout-options">
        {filmstripLayouts.map(layout => (
          <button type="button" key={layout} aria-pressed={layout === value}
            onClick={() => onChange(layout)}>
            <span className="strip-layout-icon" data-strip-layout={layout} aria-hidden>
              <span className="layout-library" />
              <span className="layout-canvas" />
              <span className="layout-inspector" />
              <span className="layout-film" />
            </span>
            {labels[layout]}
          </button>
        ))}
      </div>
      <small>{showLibrary ? "胶片栏可延伸到左侧或右侧面板下方。" : "向左延伸的效果在双栏编辑时可见。"}</small>
    </div>
  );
}
