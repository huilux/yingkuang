import React from "react";
import ReactDOM from "react-dom/client";
import { applyTheme, readThemePreference } from "./theme";
import { removeRetiredExportRecords } from "./retired-storage";
import "./styles/tokens.css";

// Resolve the stored preference before loading and painting the application.
applyTheme(readThemePreference());
removeRetiredExportRecords();

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

void import("./App").then(({ default: App }) => {
  root.render(<React.StrictMode><App /></React.StrictMode>);
}).catch((cause: unknown) => {
  const detail = cause instanceof Error ? cause.message : String(cause);
  const catalogError = detail.includes("内置模板") || detail.includes("builtin-templates");
  root.render(<main className="startup-error" role="alert">
    <h1>{catalogError ? "内置模板文件无法加载" : "应用启动失败"}</h1>
    <p>{detail}</p>
    <button type="button" onClick={() => window.location.reload()}>重新加载</button>
    <p>如果重新启动后仍无法打开，请保留上方错误信息以及应用和系统版本，方便排查。</p>
  </main>);
});
