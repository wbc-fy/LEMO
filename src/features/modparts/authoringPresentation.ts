import type { CoverStyle, ModPart } from "@/lib/types";

export function authoringCover(part?: ModPart): CoverStyle {
  return {
    gradient: ["#ececea", "#d8d8d5"],
    emoji: "🤖",
    url: part?.effectPhotos[0]?.url,
    focus: part?.coverFocus,
  };
}
