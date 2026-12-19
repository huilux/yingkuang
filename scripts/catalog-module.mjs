// Keep repeated values, key lists and complete subtrees only once in the
// bundle. Decode each reference afresh so editing one layout cannot change
// the other orientation, another template, or its built-in reset state.
export function catalogModule(json) {
  const table = [];
  const indices = new Map();
  function intern(value) {
    const key = JSON.stringify(value);
    if (indices.has(key)) return indices.get(key);
    let entry = value;
    if (Array.isArray(value)) entry = [0, ...value.map(intern)];
    else if (value && typeof value === "object") {
      entry = [1, intern(Object.keys(value)), ...Object.values(value).map(intern)];
    }
    const index = table.push(entry) - 1;
    indices.set(key, index);
    return index;
  }
  const root = intern(JSON.parse(json));
  // Keep the references used most often in the one- and two-digit range.
  const counts = table.map(() => 0);
  for (const row of table) {
    if (Array.isArray(row)) for (const index of row.slice(1)) counts[index]++;
  }
  const order = table.map((_, i) => i).sort((a, b) => counts[b] - counts[a]);
  const rank = new Map(order.map((id, i) => [id, i]));
  const packed = order.map(id => {
    const row = table[id];
    return Array.isArray(row) ? [row[0], ...row.slice(1).map(i => rank.get(i))] : row;
  });
  return `
    function load() {
      const table = ${JSON.stringify(packed)};
      function read(index) {
        const entry = table[index];
        if (!Array.isArray(entry)) return entry;
        if (!entry[0]) return entry.slice(1).map(read);
        return Object.fromEntries(read(entry[1]).map((key,i) => [key, read(entry[i+2])]));
      }
      return read(${rank.get(root)});
    }
    export default load();
  `;
}
