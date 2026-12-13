// Keep the final directory legible even when the rest of the path is long.
export function OutputPath({ path, placeholder, id }: { path: string; placeholder: string; id?: string }) {
  const split = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (!path || split <= 0 || split === path.length - 1) return <span id={id}>{path || placeholder}</span>;
  return (
    <span id={id} className="output-path">
      <span>{path.slice(0, split)}</span>
      <span>{path.slice(split)}</span>
    </span>
  );
}
