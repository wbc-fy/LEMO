import type { Part } from "@/lib/types";
import { partWorldSize as worldSize } from "@lemo/viewer-3d/partGeometry";

export { SIZE_DIV } from "@lemo/viewer-3d/partGeometry";
export const partWorldSize: (part: Part) => ReturnType<typeof worldSize> = worldSize;
