/** Keep adjacent frames distinguishable when a shoot's common prefix is long. */
export function PhotoName({ name }: { name: string }) {
  const serial = /\d{3,6}\.(?:jpe?g|png)$/i.exec(name);
  if (!serial?.index) return <span className="filename-stem">{name}</span>;
  return (
    <>
      <span className="filename-stem">{name.slice(0, serial.index)}</span>
      <span className="filename-number">{serial[0]}</span>
    </>
  );
}
