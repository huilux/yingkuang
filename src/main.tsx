import React from "react";
import ReactDOM from "react-dom/client";
import { applyTheme, readThemePreference } from "./theme";
import { removeRetiredExportRecords } from "./retired-storage";

// Resolve the stored preference before loading and painting the application.
applyTheme(readThemePreference());
removeRetiredExportRecords();

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

void import("./App").then(({ default: App }) => {
  root.render(<React.StrictMode><App /></React.StrictMode>);
}).catch((cause: unknown) => {
  const detail = cause instanceof Error ? cause.message : String(cause);
  const catalogError = detail.includes("内置模板") || detail.includes("builtin-templates");
  root.render(<main role="alert" style={{ minHeight: "100vh", display: "grid", placeContent: "center", gap: 16, padding: 32, background: "#171918", color: "#f4f4f1", fontFamily: "sans-serif" }}>
    <h1 style={{ margin: 0, fontSize: 24 }}>{catalogError ? "内置模板文件无法加载" : "应用启动失败"}</h1>
    <p style={{ maxWidth: 680, margin: 0, lineHeight: 1.7 }}>{detail}</p>
    <button type="button" onClick={() => window.location.reload()} style={{ justifySelf: "start", padding: "10px 18px", cursor: "pointer" }}>重新加载</button>
    <p style={{ maxWidth: 680, margin: 0, color: "#afb9b1", lineHeight: 1.7 }}>请重新加载或重新启动应用；如果仍无法启动，请重新安装并提供应用版本、系统和以上错误信息。</p>
  </main>);
});
