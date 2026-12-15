import { useId, useState } from "react";
import { GearSix } from "@phosphor-icons/react";
import { themes, type useTheme } from "./ThemeControl";
import { FilmstripLayoutPicker } from "./workspace/FilmstripLayoutPicker";
import { Modal } from "./Modal";
import { useReducedMotion } from "./workspace/motion";
import { Segmented } from "./EditorControls";
import { SelectControl } from "./SelectControl";
import {
  defaultUiPreferences,
  parseUiPreferences,
  uiPreferencesKey,
  type UiPreferences,
  type FilmstripLayout,
  type MotionPreference,
} from "./ui-preferences";

export function useInterfaceSettings() {
  const [initial] = useState(() => {
    try {
      return { value: parseUiPreferences(localStorage.getItem(uiPreferencesKey)), error: "" };
    } catch (error) {
      return { value: defaultUiPreferences(), error: String(error) };
    }
  });
  const [value, setValue] = useState(initial.value);
  const [error, setError] = useState(initial.error);
  const [open, setOpen] = useState(false);
  const [layoutPreview, previewLayout] = useState<FilmstripLayout>();
  const [motionPreview, previewMotion] = useState<MotionPreference>();
  return {
    value,
    filmstripLayout: layoutPreview ?? value.filmstripLayout,
    previewLayout,
    motion: motionPreview ?? value.motion,
    previewMotion,
    error,
    open,
    setOpen,
    save(next: UiPreferences) {
      const source = JSON.stringify(next);
      const valid = parseUiPreferences(source);
      localStorage.setItem(uiPreferencesKey, source);
      setValue(valid);
      previewLayout(undefined);
      previewMotion(undefined);
      setError("");
      setOpen(false);
    },
  };
}

export function InterfaceSettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="icon-button"
      type="button"
      aria-label="界面设置"
      title="外观、布局、动效与快捷键 (Ctrl/⌘ + ,)"
      onClick={onClick}
    >
      <GearSix aria-hidden="true" />
    </button>
  );
}

export function InterfaceSettingsDialog({
  settings,
  theme,
}: {
  settings: ReturnType<typeof useInterfaceSettings>;
  theme: ReturnType<typeof useTheme>;
}) {
  const title = useId();
  const reducedMotion = useReducedMotion();
  const [draft, setDraft] = useState(settings.value);
  const [error, setError] = useState(settings.error);
  const patch = (next: Partial<UiPreferences>) => setDraft((current) => ({ ...current, ...next }));
  function cancel() {
    theme.setPreview(undefined);
    settings.previewLayout(undefined);
    settings.previewMotion(undefined);
    settings.setOpen(false);
  }
  function save() {
    try {
      settings.save(draft);
      if (theme.active !== theme.preference) theme.save(theme.active);
      else theme.setPreview(undefined);
    } catch (cause) {
      setError("界面设置暂未保存，" + String(cause));
    }
  }
  return (
    <Modal onClose={cancel}>
      <section
        className="compact-dialog interface-settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
      >
        <div className="compact-dialog-header">
          <h2 id={title}>界面设置</h2>
        </div>
        <div className="compact-dialog-body">
          <div className="theme-choice" role="group" aria-label="工作区主题">
            {(["dark", "light", "system"] as const).map((value) => {
              const { Icon, label } = themes[value];
              return (
                <button
                  key={value}
                  type="button"
                  data-modal-initial={theme.active === value ? "" : undefined}
                  aria-pressed={theme.active === value}
                  onClick={() => theme.setPreview(value)}
                >
                  <Icon aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>
          <label className="field">
            <span>界面字号</span>
            <SelectControl
              aria-label="界面字号"
              value={draft.textScale}
              onChange={(event) =>
                patch({ textScale: Number(event.currentTarget.value) as UiPreferences["textScale"] })
              }
            >
              <option value={1}>标准 · 100%</option>
              <option value={1.15}>较大 · 115%</option>
              <option value={1.3}>大 · 130%</option>
            </SelectControl>
          </label>
          <Segmented
            label="界面动效"
            value={draft.motion}
            options={[
              { value: "smooth", label: "流畅" },
              { value: "quiet", label: "轻量" },
              { value: "off", label: "关闭" },
            ]}
            onChange={(motion) => {
              patch({ motion });
              settings.previewMotion(motion);
            }}
          />
          <p className="field-hint keymap-hint" aria-live="polite">
            {reducedMotion
              ? "已遵循系统设置，关闭动态效果。"
              : draft.motion === "off"
                ? "直接切换画面与工具。"
                : draft.motion === "quiet"
                  ? "仅保留短暂淡入淡出。"
                  : "工具随操作平滑切换，拖动和滚轮即时响应。"}
          </p>
          <Segmented
            label="快捷键方案"
            value={draft.keymap}
            options={[
              { value: "standard", label: "标准" },
              { value: "vim", label: "Vim" },
            ]}
            onChange={(keymap) => patch({ keymap })}
          />
          <p className="field-hint keymap-hint">
            {draft.keymap === "vim"
              ? "H J K L 导航，V 勾选，U 撤销。按 : 打开命令，Esc 返回。"
              : "按 Ctrl / ⌘ + K 查找命令，按 ? 查看所有快捷键。"}
          </p>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft.libraryVisible}
              onChange={(event) => patch({ libraryVisible: event.currentTarget.checked })}
            />
            <span>独立显示左侧模板与图层</span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft.inspectorVisible}
              onChange={(event) => patch({ inspectorVisible: event.currentTarget.checked })}
            />
            <span>显示属性侧栏</span>
          </label>
          <FilmstripLayoutPicker
            value={draft.filmstripLayout}
            showLibrary={draft.libraryVisible}
            onChange={filmstripLayout => {
              patch({ filmstripLayout });
              settings.previewLayout(filmstripLayout);
            }}
          />
          {error && (
            <p className="field-message" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              const defaults = defaultUiPreferences();
              setDraft(defaults);
              settings.previewLayout(defaults.filmstripLayout);
              settings.previewMotion(defaults.motion);
              theme.setPreview("dark");
              setError("");
            }}
          >
            恢复默认
          </button>
          <button className="button secondary" type="button" onClick={cancel}>
            取消
          </button>
          <button className="button primary" type="button" onClick={save}>
            保存界面设置
          </button>
        </footer>
      </section>
    </Modal>
  );
}
