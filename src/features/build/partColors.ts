import { createPartColors } from "@lemo/viewer-3d/partColors";
import { storageKeys } from "@/lib/config";
import { storageGet, storageSet } from "@/lib/utils";

export { PART_COLOR_PALETTE, type PartColorSwatch, type ColorScheme } from "@lemo/viewer-3d/partColors";
export const usePartColors = createPartColors(storageKeys, storageGet, storageSet);
