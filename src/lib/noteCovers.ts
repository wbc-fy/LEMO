import type { CoverStyle } from "./types";

/** 顺序与本机草稿索引绑定，只在末尾追加。远端只保存稳定标识。 */
export const noteArtIds = ["sprout", "seaplane", "camper", "lighthouse", "train", "moon"] as const;
export type NoteArtId = typeof noteArtIds[number];
export const noteArtNames: Record<NoteArtId, string> = {
  sprout: "萌芽机器人", seaplane: "水上飞机", camper: "樱花露营车",
  lighthouse: "海岸灯塔", train: "夏日列车", moon: "月亮宇航员",
};

export const noteArtCovers: CoverStyle[] = noteArtIds.map(noteArt => ({
  noteArt, gradient: ["#e6eaf0", "#f2f5f8"], url: "/note-covers/" + noteArt + ".webp",
}));

export function noteArtCover(id?: NoteArtId) {
  return noteArtCovers.find(cover => cover.noteArt === id);
}
