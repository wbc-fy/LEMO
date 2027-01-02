import { modPartCoverPalette } from "@/lib/config";
import type { CoverStyle, ModPart } from "@/lib/types";

/** id → 稳定渐变对（SSR/CSR 同函数同结果，无水合闪烁；哈希法同 NoteCard.pickRatio） */
export function modPartCover(part: ModPart): CoverStyle {
  let h = 0;
  for (let i = 0; i < part.id.length; i++) h = (h * 31 + part.id.charCodeAt(i)) >>> 0;
  const gradient = modPartCoverPalette[h % modPartCoverPalette.length];
  const url = part.effectPhotos[0]?.url || undefined;
  return { gradient, ...(url ? { url } : {}), ...(part.coverFocus ? { focus: part.coverFocus } : {}) };
}
