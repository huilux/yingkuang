import { Modal } from "./Modal";

export function CloseDialog({ kind, busy, waiting, exporting, canSave, error, onCancel, onDiscard, onSave, onWait }: {
  kind: "dirty" | "busy" | "recovery"; busy: boolean; waiting: boolean; exporting: boolean; canSave: boolean; error: string;
  onCancel: () => void; onDiscard: () => void; onSave: () => void; onWait: (cancelExport: boolean) => void;
}) {
  return <Modal onClose={busy ? undefined : onCancel}><section className="compact-dialog close-dialog" role="alertdialog" aria-modal="true" aria-labelledby="close-title" aria-describedby="close-description" aria-busy={busy}>
    <div className="compact-dialog-header"><h2 id="close-title">{kind === "busy" ? "正在处理工作" : "退出映框？"}</h2></div>
    <div className="compact-dialog-body">
      <p id="close-description">{kind === "busy" ? "当前操作正在进行，完成后再退出可保留处理结果。" : kind === "recovery" ? "本机恢复记录尚未完整保存。请返回应用备份或保存项目；直接退出可能丢失尚未保存的修改。" : "当前工作已保留在本机恢复记录，但尚未保存到项目文件。"}</p>
      {waiting && <p role="status">正在等待当前操作完成…</p>}
      {error && <p className="field-message" role="alert">{error}</p>}
    </div>
    <footer><button className="button secondary" type="button" data-modal-initial disabled={busy} onClick={onCancel}>返回应用</button>
      {kind === "busy" ? <><button className="button secondary" type="button" disabled={busy || waiting} onClick={() => onWait(false)}>完成后退出</button>{exporting && <button className="button primary" type="button" disabled={busy || waiting} onClick={() => onWait(true)}>停止后续导出并等待退出</button>}</> : <><button className="button secondary" type="button" disabled={busy} onClick={onDiscard}>不保存项目并退出</button><button className="button primary" type="button" disabled={busy || !canSave} onClick={onSave}>{busy ? "正在保存…" : "保存项目后退出"}</button></>}
    </footer>
  </section></Modal>;
}
