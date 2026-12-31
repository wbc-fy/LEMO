"use client";

import { createPartMesh } from "@lemo/viewer-3d/PartMesh";
import { usePartColors } from "./partColors";
import { partWorldSize } from "./partGeometry";
import { partVisibilityTarget } from "./partVisibility";

export default createPartMesh(partWorldSize, partVisibilityTarget,
  id => usePartColors.getState().colorById[id] ?? null);
