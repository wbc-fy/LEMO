import type { CoverStyle, User } from "../../types";
import type { Row } from "./records";
import { deriveAvatarCover, deriveCoverUrl } from "./media";
import { findUserByHandle } from "../../mock/users";
import { listRows, q } from "./records";

/* ---------- 共享映射：PB users 行 → 前端 User（批次4 沉底） ---------- */
/* 为什么放 core：users.mapRecordToUser 与 follows.getFollowUsers 都需要同一份
   行映射，而域文件间禁止互相 import（防循环规则②）→ 与序列化器 ×5 同类，
   共享原语一律沉底内核。真实 stats 由 users.getUserStats 异步补齐（批次4），
   本映射只给同步骨架（列表场景不需要 stats 真值）。 */

/** 空 stats（远程统计不可用时按 0 诚实展示） */
export const EMPTY_STATS: User["stats"] = {
  collections: 0, virtual: 0, sets: 0, posts: 0, following: 0, followers: 0,
};

/** PB users 行 → User（同步）：id/handle/name/bio/verified 直取；avatar 双轨
 *  （批次10：avatar 文件字段真图 url 优先，avatarStyle 预设渐变兜底——Cover 组件
 *  url 优先渲染、onError 回落渐变+emoji 不破图）；gender 空串/非法一律归一「保密」；
 *  stats 对已知 handle（demo/种子）借用 mock 值垫底，其余 0。 */
export function mapUserRow(rec: Row): User {
  const handle = typeof rec.handle === "string" ? rec.handle : "";
  const avatar = deriveAvatarCover(rec);
  const coverUrl = deriveCoverUrl(rec);
  const gender = rec.gender;
  const mockMatch = handle ? findUserByHandle(handle) : undefined;
  return {
    id: String(rec.id ?? ""),
    handle,
    platformSample: rec.platformSample === true,
    name: typeof rec.name === "string" && rec.name ? rec.name : handle,
    avatar,
    coverUrl: coverUrl || undefined,
    bio: typeof rec.bio === "string" && rec.bio ? rec.bio : undefined,
    gender: gender === "男" || gender === "女" ? gender : "保密", // PB select 无默认值：空串=保密
    region: typeof rec.region === "string" && rec.region ? rec.region : undefined,
    verified: Boolean(rec.verified), // 邮箱验证位（批次6①）——徽章只读 official
    official: Boolean(rec.official), // 官方认证（超管人工核验，与邮箱验证解耦）
    isAdmin: Boolean(rec.isAdmin), // 1795500000 起 hidden：返回体恒缺 → 此处 false 兜底；真值由 getCurrentUser/listUsersPaged 经 self-flags/user-flags 通道 overlay
    isBanned: Boolean(rec.isBanned), // 同上 hidden；BanKick 改以 realtime 事件触发 + self-flags 取真值
    bannedUntil: typeof rec.bannedUntil === "string" && rec.bannedUntil ? rec.bannedUntil : undefined,
    stats: mockMatch?.stats ?? EMPTY_STATS,
  };
}

/* ---------- 读时作者覆盖（批次10：贴吧式实时联动） ----------
   帖子/评论行的 authorName/authorAvatar/authorHandle 是**发布时快照**，改名/换头像
   后历史内容不联动（贴吧是实时的）。overlayAuthors 收集 authorId 去重后单次
   in-filter 批量查 users（follows.getFollowUsers 先例），命中者用 DB 现值覆盖快照。
   降级教义（R5）：查无此人（mock id/seed 哨兵/已删用户）保留快照——离线兜底；
   查询失败原样返回——快照列就是兜底；每列表 +1 次 users 查询，演示规模可接受。
   应用点：getPosts/getPlazaFeed/getPostById/getPostsByAuthor/getPostsByIds/getComments。 */

/** 带作者快照三件套的行（Post/PostComment 均满足；结构约束只为泛型推导） */
interface AuthorStamped {
  authorId?: string;
  authorName?: string;
  authorAvatar?: CoverStyle | null;
  authorHandle?: string;
}

export async function overlayAuthors<T extends AuthorStamped>(rows: T[], userFields?: string): Promise<T[]> {
  if (!rows.length) return rows;
  const ids = [...new Set(rows.map((r) => r.authorId).filter((v): v is string => Boolean(v)))];
  if (!ids.length) return rows;
  try {
    const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`, "", userFields);
    if (!userRows.length) return rows;
    const byId = new Map(userRows.map((u) => [String(u.id), mapUserRow(u)]));
    return rows.map((r) => {
      const u = r.authorId ? byId.get(r.authorId) : undefined;
      if (!u) return r; // 快照兜底（mock/seed/已删用户）
      return {
        ...r,
        platformSample:u.platformSample,
        authorName: u.name || u.handle, // 昵称选填留空时回落 handle（2026-11-24）
        authorAvatar: u.avatar,
        authorHandle: u.handle || r.authorHandle, // handle 不可改（D4）：补空缺不覆现值
      };
    });
  } catch {
    return rows; // 静默降级：快照原样（不空窗不崩页）
  }
}
