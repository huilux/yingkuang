import { WarningCircle } from "@phosphor-icons/react";

// Only group the encoder's explicit "no metadata" response. Parse failures,
// unsupported metadata and every other warning remain visible in full.
export function ExportWarnings({ warnings }: { warnings: string[] }) {
  const absent = new Set<string>();
  const others: string[] = [];
  for (const warning of warnings) {
    const empty = warning.match(/^(.+)：未能读取元数据（No (?:metadata|EXIF data) found!?）$/i);
    if (empty) absent.add(empty[1]);
    else others.push(warning);
  }
  return (
    <>
      {!!absent.size && (
        <details className="result-list warning-list metadata-notice">
          <summary>
            <WarningCircle aria-hidden />
            {absent.size} 张原片没有可复制的元数据
          </summary>
          {[...absent].map((path) => (
            <small key={path}>{path}</small>
          ))}
        </details>
      )}
      {!!others.length && (
        <details className="result-list warning-list" open>
          <summary>
            <WarningCircle aria-hidden />
            导出提示 · {others.length} 项
          </summary>
          {others.map((warning, index) => (
            <small key={index}>{warning}</small>
          ))}
        </details>
      )}
    </>
  );
}
