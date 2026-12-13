import { pixelDetail, pixelLabel } from "../pixels";
import type { ReactNode } from "react";
import { ExportLayoutPreview } from "../ExportLayoutPreview";
import { SelectControl } from "../SelectControl";
import type { ExportJob } from "../export-presets";
import type { ExportIssue } from "../export-workflow";
import type { OutputProof } from "../delivery-proof";

export function DeliveryProof({
  proof,
  onNavigate,
  issues,
}: {
  proof: OutputProof;
  onNavigate: (key: string) => void;
  issues: ExportIssue[];
}) {
  const settings = proof?.previewJob.request.settings;
  return (
    <>
      <ExportLayoutPreview
        proof={proof}
        valid={!issues.some((issue) => issue.field === "longEdge")}
        onNavigate={onNavigate}
      />
      {settings && proof && (
        <div className="export-output-summary">
          <div>
            <span>文件名示例</span>
            <code>{proof.fileName}</code>
          </div>
          <div>
            <span>成品尺寸</span>
            <strong className="proof-pixels" title={pixelDetail(proof.output)}>
              {settings.format.toUpperCase()} · {pixelLabel(proof.output)}
            </strong>
          </div>
          <div>
            <span>元数据与隐私</span>
            <strong>
              {settings.metadata === "none"
                ? "不保留元数据"
                : settings.metadata === "basic"
                  ? "基础拍摄信息"
                  : "受支持的拍摄信息"}
              {" · "}
              {settings.metadata !== "none" && settings.includeGps ? "保留 GPS" : "不保留 GPS"}
            </strong>
          </div>
        </div>
      )}
    </>
  );
}

export function ProofVariant({
  jobs,
  index,
  count,
  onVariant,
  children,
}: {
  jobs: ExportJob[];
  index: number;
  count: number;
  onVariant: (index: number) => void;
  children?: ReactNode;
}) {
  const job = jobs[index];
  if (!job?.name) return null;
  return (
    <div className="multi-export-summary">
      <strong>
        {jobs.length} 个规格 · 共 {count} 份成品
      </strong>
      {jobs.length > 1 ? (
        <label className="field">
          <span>预览规格</span>
          <SelectControl
            aria-label="预览导出规格"
            value={job.name}
            onChange={(event) => {
              const next = jobs.findIndex((item) => item.name === event.currentTarget.value);
              if (next >= 0) onVariant(next);
            }}
          >
            {jobs.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </SelectControl>
        </label>
      ) : (
        <span>{job.name}</span>
      )}
      {children}
    </div>
  );
}
