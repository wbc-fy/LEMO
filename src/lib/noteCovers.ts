import type { CoverStyle } from "./types";

/** 顺序与本机草稿索引绑定，只在末尾追加。远端只保存稳定标识。 */
const archivedIds = ["sprout", "seaplane", "camper", "lighthouse", "train", "moon"] as const;
export const noteArtIds = [...archivedIds, "mecha", "scout", "racer", "orbiter", "rover", "glider"] as const;
export type NoteArtId = typeof noteArtIds[number];
export const noteArtNames: Record<NoteArtId, string> = {
  mecha: "冰川机甲", scout: "薄荷机器人", racer: "极光赛车",
  orbiter: "轨道探测器", rover: "月面巡游车", glider: "星际滑翔机",
  sprout: "萌芽机器人", seaplane: "水上飞机", camper: "樱花露营车",
  lighthouse: "海岸灯塔", train: "夏日列车", moon: "月亮宇航员",
};

export const noteArtCovers: CoverStyle[] = noteArtIds.map(noteArt => ({
  noteArt, gradient: ["#e6eaf0", "#f2f5f8"], url: "/note-covers/" + noteArt + ".webp",
}));

/** 旧图仅用于还原已发布的笔记与草稿。 */
export const selectableCovers = noteArtCovers.slice(archivedIds.length);

export function noteArtCover(id?: NoteArtId) {
  return noteArtCovers.find(cover => cover.noteArt === id);
}
