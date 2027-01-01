import { assemblyKey } from "@lemo/assembly/sessions";
import { sessionUserId } from "@/lib/pocketbase";
import { createPartColors } from "@lemo/viewer-3d/partColors";
import { storageKeys } from "@/lib/config";
import { storageGet, storageSet } from "@/lib/utils";

export { PART_COLOR_PALETTE, type PartColorSwatch, type ColorScheme } from "@lemo/viewer-3d/partColors";

/** 绑定工作台挂载时的身份，切号后旧回调不能将内存中的配色写给新账号。 */
let owner: string | null = null;
export const usePartColors = createPartColors(storageKeys,
  (key, fallback) => storageGet(assemblyKey(key, owner), fallback),
  (key, value) => owner === sessionUserId() && storageSet(assemblyKey(key, owner), value),
);

export function openPartColors(modelId: string) {
  owner = sessionUserId();
  usePartColors.getState().hydrate(modelId);
  return () => usePartColors.setState({ modelId: null, colorById: {}, schemes: [] });
}
