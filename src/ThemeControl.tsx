import { useEffect, useState } from "react";
import { Desktop, Moon, Sun } from "@phosphor-icons/react";
import {
  applyTheme,
  parseThemePreference,
  readThemePreference,
  saveThemePreference,
  themePreferenceKey,
  type ThemePreference,
} from "./theme";

export const themes = {
  dark: { label: "深色", next: "system", Icon: Moon },
  system: { label: "跟随系统", next: "light", Icon: Desktop },
  light: { label: "浅色", next: "dark", Icon: Sun },
} as const;

export function useTheme() {
  const [preference, setPreference] = useState(readThemePreference);
  const [preview, setPreview] = useState<ThemePreference>();
  const active = preview ?? preference;
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(active, media.matches);
    const sync = (event: StorageEvent) => {
      if (event.key === themePreferenceKey || event.key === null)
        setPreference(parseThemePreference(event.newValue));
    };
    update();
    media.addEventListener("change", update);
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", update);
      window.removeEventListener("storage", sync);
    };
  }, [active]);
  function save(value: ThemePreference) {
    saveThemePreference(value);
    setPreference(value);
    setPreview(undefined);
  }
  return { preference, active, setPreview, save };
}

export function ThemeControl({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const { Icon, label, next } = themes[theme.active];
  const title = `界面主题：${label}，点击切换为${themes[next].label}`;
  return (
    <button
      className="icon-button theme-control"
      type="button"
      aria-label={title}
      title={title}
      onClick={() => theme.save(next)}
    >
      <Icon aria-hidden />
    </button>
  );
}
