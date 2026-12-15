import { shotNumber } from "../photo-list-window";

/** Keep adjacent frames distinguishable when a shoot's common prefix is long. */
export function PhotoName({ name }: { name: string }) {
  const serial = shotNumber.exec(name);
  if (!serial) return <span className="filename-stem">{name}</span>;
  return (
    <>
      <span className="filename-stem">{name.slice(0, serial.index)}</span>
      <span className="filename-number">{serial[1]}<span className="filename-extension">{serial[2]}</span></span>
    </>
  );
}
