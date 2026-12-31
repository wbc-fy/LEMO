/** 顺序与本机草稿索引绑定，只在末尾追加。远端只保存稳定标识。 */
export const archivedIds = ["sprout", "seaplane", "camper", "lighthouse", "train", "moon"] as const;
export const noteArtIds = [...archivedIds, "mecha", "scout", "racer", "orbiter", "rover", "glider"] as const;
export type NoteArtId = typeof noteArtIds[number];
