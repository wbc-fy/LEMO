import { mapUserRow, EMPTY_STATS } from "../core/authors";
import { publicFile, publicProfile, profileRow } from "../core/shared-profile";

// 公开展柜及单件分享在 RSC 中只按国内真实公开账号查询。不要把站点用户编号回退传入工具库。
export async function publicCabinetOwner(handle: string) {
  const row = await publicProfile(handle);
  if (!row) return;
  return { ...mapUserRow(profileRow(row, String(row.id))), coverUrl: publicFile(row.id, row.cover) || undefined,
    stats: EMPTY_STATS };
}
