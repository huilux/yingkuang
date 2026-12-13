import { lazy } from "react";

// Both windows use the same lazy boundary. Once editing is available, the
// first proof can mount its focus target without waiting for another import.
export const EditorCanvas = lazy(() =>
  import("./EditorCanvas").then(({ EditorCanvas }) => ({ default: EditorCanvas })),
);
