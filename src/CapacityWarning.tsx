import { Modal } from "./Modal";
import { capacityRisk, recoveryLimit, type Capacity } from "./workspace-capacity";
import { projectFileLimit, projectPhotoLimit } from "./project-files";

const mib = (size: number) => (size / (1024 * 1024)).toFixed(1);
const projectLimitMiB = projectFileLimit / (1024 * 1024);
const recoveryLimitMiB = recoveryLimit / (1024 * 1024);

export function CapacityWarning({value, onSave}: {value: Capacity; onSave?: () => void}) {
  return <div className="capacity-warning" role="alert">
    <strong>{capacityRisk(value) === "over" ? "预计超出保存上限" : "预计接近保存上限"}</strong>
    <span>共 {value.count} 张，单个项目最多 {projectPhotoLimit} 张</span>
    <span>项目文件约 {mib(value.project)} / {projectLimitMiB} MiB</span>
    <span>本机恢复记录约 {mib(value.recovery)} / {recoveryLimitMiB} MiB</span>
    {value.diskAvailable !== undefined && <span>本机可用磁盘约 {mib(value.diskAvailable)}</span>}
    {(value.project > projectFileLimit || value.count > projectPhotoLimit) &&
      <span>超限后无法保存为一个项目文件。</span>}
    {(value.recovery > recoveryLimit || value.count > projectPhotoLimit) &&
      <span>本机可能无法保存新记录，关闭窗口后会丢失尚未保存的修改。</span>}
    <span>建议返回后减少照片数量，分批保存到不同项目。</span>
    {onSave && <button className="button secondary" type="button" onClick={onSave}>返回项目管理，先保存当前工作</button>}
  </div>;
}

export type ImportWarning = {
  value: Capacity;
  finish: (decision: "cancel" | "manage" | "continue") => void;
};

export function ImportCapacityDialog({warning, hasPhotos}: {warning: ImportWarning; hasPhotos: boolean}) {
  const cancel = () => warning.finish("cancel");
  return <Modal onClose={cancel}>
    <section className="compact-dialog capacity-dialog" role="alertdialog" aria-modal="true" aria-labelledby="capacity-title">
      <div className="compact-dialog-header"><h2 id="capacity-title">检查导入后的项目大小</h2></div>
      <div className="compact-dialog-body">
        <CapacityWarning value={warning.value} onSave={hasPhotos ? () => warning.finish("manage") : undefined} />
        <p>尚未读取新照片。估算按默认模板中占用较大的横版或竖版计算，实际大小会随编辑变化。</p>
      </div>
      <footer>
        <button className="button secondary" type="button" onClick={cancel}>返回分批选择</button>
        <button className="button primary" type="button" onClick={() => warning.finish("continue")}>仍要导入</button>
      </footer>
    </section>
  </Modal>;
}
