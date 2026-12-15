// The bundled templates repeat the same long field names in hundreds of
// layers. Store each ordered key list once, preserving optional fields and
// reconstructing independent objects before the usual catalog validation.
export function catalogModule(json) {
  const catalog = JSON.parse(json);
  const shapes = [];
  const indexes = new Map();
  for (const template of catalog.templates) {
    for (const layout of Object.values(template.layouts)) {
      layout.layers = layout.layers.map(layer => {
        const keys = Object.keys(layer);
        const signature = JSON.stringify(keys);
        if (!indexes.has(signature)) {
          indexes.set(signature, shapes.length);
          shapes.push(keys);
        }
        return [indexes.get(signature), ...Object.values(layer)];
      });
    }
  }
  return `
    const shapes = ${JSON.stringify(shapes)};
    const catalog = ${JSON.stringify(catalog)};
    for (const template of catalog.templates) {
      for (const layout of Object.values(template.layouts)) {
        layout.layers = layout.layers.map(row =>
          Object.fromEntries(shapes[row[0]].map((key, index) => [key, row[index + 1]])));
      }
    }
    export default catalog;
  `;
}
