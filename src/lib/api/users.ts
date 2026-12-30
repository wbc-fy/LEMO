import { sharedAccount, toolsOnly } from "@/lib/api/core/site-routing";
import { profileAccount, profileFields, profileRow, publicFile, publicProfile } from "./core/shared-profile";
import { countRows } from "./core/records";
/**
 * 用户域（数据访问层拆分模块 2/8）—— Phase 2 已接真实账号体系（批次2），
 * 批次4 接真实服务端统计（getUserStats）。模式详见 ./index.ts 总纲；本域特有：
 *   - 身份统一出口 currentOwnerId()（= 会话 ID，mock 模式回落演示 u1）在此再导出，
 *     消费方（页面/hook）一律经此拿"当前归属 ID"，不再直连 CURRENT_USER_ID；
 *   - getCurrentUser/getUserByHandle 远程优先（PB users 记录 → User）；mock 回落
 *     仅离线/本地演示放行（批次8：生产远程无此人 → undefined/throw，页面 404、UI 走登录引导）；
 *   - 行映射骨架 mapUserRow 沉在 core（follows 域共用，防循环规则②），本域在其上
 *     异步补真实 stats（六路 totalItems 并行）。
 * 关键：远程模式下一切用户 ID 用真实 PB id（会话/按 handle 查得），与 mock "u1"
 *   两套身份空间在 currentOwnerId() 收口——mock 种子数据仍归 u1，仅 mock 模式命中。
 */
import { CURRENT_USER_ID, findUserByHandle, findUserById } from "../mock/users";
import { apiConfig } from "../config";
import { currentUserRecord, pb, sessionUserId, toolPublic, toolUserId } from "../pocketbase";
import type { CoverStyle, User, UserGender } from "../types";
import { EMPTY_STATS, demoLocal, mapUserRow, mockReturn, q, remoteBoot, rk, uploadPhoto } from "./core";
import type { Row } from "./core";

/* ---------- 身份出口（Phase 2：会话 ID 优先，mock 模式回落演示身份） ---------- */

/** 演示身份（mock 种子数据归属，mock 模式下的当前用户）；保留供 mock 回落与种子匹配 */
export { CURRENT_USER_ID } from "../mock/users";

/** 当前归属 ID 的统一出口（定义在 core，内核可复用；此处再导出进公开面）：
 *  有 PB 会话 → 真实用户 ID；mock 模式/未登录 → 演示身份 "u1"。消费方零感知切换。 */
export { currentOwnerId } from "./core";

/* ---------- 真实统计（批次4：服务端计数聚合，替换 mock stats 借用） ---------- */

/**
 * 服务端聚合统计：六路 getList(1,1,{filter}) 并行，只取 totalItems 不取行。
 * 六集合 list 规则均公开（follows/posts/owned_models/virtual_collectibles/
 * collection_sets 见迁移 1792229127 系列 + 1792441600），RSC 服务端匿名可直调；
 * 单路失败（规则/网络）独立回落 0，不拖垮整组。
 */
export async function getUserStats(userId: string, publicOwner?: string): Promise<User["stats"]> {
  const remote = await remoteBoot();
  if (!remote || !userId) return EMPTY_STATS;
  const count = (collection: string, filter: string) =>
    toolsOnly && (collection === "posts" || collection === "follows") ? 0 : countRows(collection, filter).catch(() => 0);
  const cabinetId = sharedAccount ? (publicOwner || (userId === sessionUserId() ? toolUserId() : null)) : userId;
  const cabinetCount = (table: string) => !cabinetId ? 0 : sharedAccount
    ? countRows(table, "ownerId=" + q(cabinetId), toolPublic()).catch(() => 0)
    : count(table, "ownerId=" + q(cabinetId));
  const [following, followers, posts, collections, virtual, sets] = await Promise.all([
    count("follows", `ownerId=${q(userId)}`),
    count("follows", `targetId=${q(userId)}`),
    // 帖子数必须显式排除 draft/pending/removed：匿名调用时 listRule 已经挡住了非公开行，
    // 但**作者本人**带会话调用时自己的草稿是读得到的——批次14 上线自动草稿后，
    // 不写这道 filter 就会出现「还没发出去的东西算进了主页帖子数」。
    count("posts", `authorId=${q(userId)} && status='published'`),
    cabinetCount("owned_models"),
    cabinetCount("virtual_collectibles"),
    cabinetCount("collection_sets"),
  ]);
  return { collections, virtual, sets, posts, following, followers };
}

/* ---------- PB 记录 → 前端 User ---------- */

/**
 * PB users 记录 → 前端 User（骨架字段；**stats 一律 EMPTY_STATS，不在这里拉**）。
 *
 * 为什么不顺手补齐统计：本函数被 `getCurrentUser` 调用，而 getCurrentUser 挂在
 * `TopBar → TopNav → useAuth` 上，TopBar 是**每页各自渲染**的（root layout 里只有
 * BottomNav）→ 每次路由切换 TopNav 重挂载、useAuth 重跑。实测一次切换因此白发
 * **6 条 count 查询**（follows×2 / posts / owned_models / virtual_collectibles /
 * collection_sets，各 72–104ms），而 TopNav 通篇只用 `user.avatar` 一个字段、
 * 六个计数一个都不显示；这 6 条还全打在 `:8090`，与 feed 图片抢同一个
 * HTTP/1.1 六连接池。
 *
 * 统计改为「**谁展示谁去取**」：
 *   - `getUserByHandle`（/u/[handle]、公开展柜、收藏集页）→ 本文件内显式补齐；
 *   - `/me`（关注/粉丝/笔记三个数）→ 页面自己调 `getUserStats`；
 *   - `/cabinet`（CabinetHeader 只展示「关注者」）→ CabinetLoader 调 `getFollowerCount`，1 条。
 */
function mapRecordToUser(rec: Row): User {
  return { ...mapUserRow(rec), stats: EMPTY_STATS };
}

function mappedProfile(row: Row, siteId: string): User {
  const user = mapRecordToUser(profileRow(row, siteId));
  return { ...user, coverUrl: publicFile(row.id, row.cover) || undefined };
}

async function saveProfile(siteId: string, body: Row) {
  const account = profileAccount(siteId);
  const row = await account.client.collection("users").update<Row>(account.owner, body, { requestKey: null });
  account.check(row);
  return mappedProfile(row, account.site);
}

/**
 * 只取粉丝数（1 条 count 查询）。/cabinet 的 CabinetHeader 只展示「关注者」一项，
 * 为它跑 getUserStats 的 6 条是纯浪费。失败按 0 诚实展示（getUserStats 同款教义）。
 */
export async function getFollowerCount(userId: string): Promise<number> {
  const remote = await remoteBoot();
  if (!remote || !userId) return 0;
  return countRows("follows", "targetId=" + q(userId)).catch(() => 0);
}

/* ---------- 用户查询（远程优先 + mock 回落） ---------- */

/**
 * 当前登录用户：
 * - 先确保会话（remoteBoot 触发 ensureSession：真实账号复用持久化会话 / 首访自动演示登录）；
 * - 有会话 → 映射真实 PB 记录（真实 id + 真实 stats）；
 * - 无会话：离线/本地演示 → 回落 mock u1（演示体验不变）；生产远程 → throw
 *   「未登录」（批次8：比返回 mock u1 诚实——消费方 useAuth/publish 均 catch→null，
 *   useAuth INITIAL 本就 user:null，UI 走 loggedOut 分支展示登录引导）。
 * 注：登出态由 UI 层用 sessionUserId() 门控（展示登录引导），不依赖本函数返回值。
 */
export async function getCurrentUser(): Promise<User> {
  const remote = await remoteBoot();
  const rec = currentUserRecord();
  if (rec) {
    if (sharedAccount) {
      const account = profileAccount(String(rec.id));
      const [profile, flags] = await Promise.all([
        account.client.collection("users").getOne<Row>(account.owner, {
          fields: profileFields, cache: "no-store", requestKey: null,
        }), fetchSelfFlags(),
      ]);
      account.check(profile);
      if (!profile.handle) throw Error("账号资料暂时不可用");
      return { ...mappedProfile(profile, account.site), ...flags, verified: profile.verified === true };
    }
    const base = mapRecordToUser(rec);
    // 1795500000 起四特权字段 hidden：users 返回体（含自读）不再带 → 本人走
    // self-flags 只读通道 overlay；通道失败回落 base（特权位按 false，门控另有 checkAdmin 抛错语义）
    const flags = await fetchSelfFlags();
    return flags ? { ...base, ...flags } : base;
  }
  if (sharedAccount || (remote && !demoLocal())) throw new Error("未登录：无当前用户会话");
  const user = findUserById(CURRENT_USER_ID);
  if (!user) throw new Error("当前用户不存在（mock 数据异常）");
  return mockReturn(user);
}

/** 本人特权位（hidden 迁移配套通道）。失败/未登录/离线 = null（消费方各自兜底）。 */
export interface SelfFlags {
  isAdmin: boolean;
  isBanned: boolean;
  bannedUntil?: string;
  verified: boolean;
}

export async function fetchSelfFlags(): Promise<SelfFlags | null> {
  if (!(await remoteBoot())) return null;
  const token = pb().authStore.token;
  if (!token) return null;
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/lemo/self-flags`, { headers: { Authorization: token } });
    if (!res.ok) return null;
    const j = (await res.json()) as { ok?: boolean } & Record<string, unknown>;
    if (j?.ok !== true) return null;
    return {
      isAdmin: Boolean(j.isAdmin),
      isBanned: Boolean(j.isBanned),
      bannedUntil: typeof j.bannedUntil === "string" && j.bannedUntil ? j.bannedUntil : undefined,
      verified: Boolean(j.verified),
    };
  } catch {
    return null;
  }
}

/** 管理员批量读他人特权位（UsersPanel 列表 overlay）。非管理员 403 → 空表不合并。 */
export async function fetchUserFlags(ids: string[]): Promise<Record<string, SelfFlags>> {
  if (!ids.length || !(await remoteBoot())) return {};
  const token = pb().authStore.token;
  if (!token) return {};
  try {
    const res = await fetch(`${apiConfig.pbUrl}/api/lemo/user-flags?ids=${encodeURIComponent(ids.join(","))}`, {
      headers: { Authorization: token },
    });
    if (!res.ok) return {};
    const j = (await res.json()) as { ok?: boolean; flags?: Record<string, SelfFlags> };
    return j?.ok === true && j.flags ? j.flags : {};
  } catch {
    return {};
  }
}

/**
 * 按 handle 查用户（公开主页 /u/[handle] 使用）：
 * - 远程优先查 PB users（users list/view 规则公开读，见批次2 规则迁移）；
 * - 批次8：生产远程无此 handle/查询失败 → undefined（页面 notFound 404，
 *   /u/suzaku 等 mock 档案页不再在生产渲染）；离线/本地演示 → 回落 mock
 *   （保证公开主页在演示模式仍可渲染）。
 */
export async function getUserByHandle(handle: string): Promise<User | undefined> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const rec = await pb()
        .collection("users")
        .getFirstListItem<Row>(`handle=${q(handle)}`, { requestKey: rk() });
      if (rec) {
        if (sharedAccount) {
          if (rec.handle !== handle || typeof rec.id !== "string") return undefined;
          const profile = await publicProfile(handle);
          if (!profile) return undefined;
          return { ...mappedProfile(profile, rec.id), stats: await getUserStats(rec.id, String(profile.id)) };
        }
        const base = mapRecordToUser(rec);
        // 公开主页 / 公开展柜 / 收藏集页都要展示关注·粉丝数 → 在这里显式补齐
        //（一次访问一轮，不像 getCurrentUser 那样每页重挂载都跑一遍）
        return { ...base, stats: await getUserStats(base.id) };
      }
    } catch {
      /* 规则未放开(403)/查询失败 → 走下方门控 */
    }
    if (!demoLocal()) return undefined;
  }
  if (sharedAccount) return undefined;
  return mockReturn(findUserByHandle(handle)); // 离线回落 / 本地演示
}

/* 批次4 清理：getFeaturedUsers（首页侧边栏"活跃玩家"）删除——消费方
   HomeSidebar/PlazaCard 早已无人 import（死代码），按批次4 计划一并移除。 */

/* ---------- 资料编辑（批次10：/me/edit 写路径） ---------- */

/**
 * 保存本人文字资料。头像与封面各自确认写入结果。
 * - 本人 PATCH（updateRule 放行）；guard.pb.js 兜底：特权字段/handle 静默回滚
 *   （表单本就不含 handle，D4）、name/bio **改值**敏感词拒绝——400 的中文 message
 *   由 UI toast 原样展示（publishPost 敏感词同款教义，此处不 catch HTTP 拒绝）；
 * - SDK 只在更新结果仍属于当前登录账号时同步 authStore，编辑页以 PATCH 回执刷新已保存字段。
 */
export async function updateMyProfile(input: {
  name: string;
  bio: string;
  gender: UserGender;
  region: string;
}, expectedUserId?: string): Promise<User> {
  if (!(await remoteBoot())) throw new Error("离线模式无法保存资料，请检查网络后重试");
  const rec = currentUserRecord();
  if (!rec || (expectedUserId && rec.id !== expectedUserId)) throw new Error("登录状态已变化，请重新打开编辑资料。");
  const body: Record<string, unknown> = {
    name: input.name,
    bio: input.bio,
    gender: input.gender,
    region: input.region,
  };
  if (sharedAccount) return saveProfile(String(rec.id), body);
  const p = pb();
  const myId = String(rec.id);
  const updated = await p.collection("users").update<Row>(myId, body);
  return mapRecordToUser(updated);
}

/** 原子切换预设头像。旧文件与预设样式由同一次响应确认。 */
export async function saveUserAvatarPreset(avatarStyle: CoverStyle, expectedUserId: string): Promise<User> {
  if (!(await remoteBoot())) throw new Error("离线模式无法更换头像，请检查网络后重试");
  const rec = currentUserRecord();
  if (!rec || rec.id !== expectedUserId) throw new Error("登录状态已变化，请重新打开编辑资料。");
  const { url: _url, ...style } = avatarStyle;
  if (sharedAccount) return saveProfile(expectedUserId, { avatarStyle: { gradient: style.gradient, emoji: style.emoji }, avatar: null });
  const updated = await pb().collection("users").update<Row>(rec.id, { avatarStyle: style, avatar: null });
  return mapRecordToUser(updated);
}

/**
 * 上传本人头像真图：multipart 单字段键 "avatar"（uploadPhoto fieldKey 变体）。
 * 前端先按 uploadConfig 拦截（5MB/mime 白名单，省一次往返）；服务端 FileField
 * 选项守底（迁移 1792787200：svg 已剔除/avif 已补入，两处列表同步）。
 * 与帖子 photo 的静默语义**不同**：头像是用户刚点击的操作，失败必须可感知
 * → 抛错交 UI toast（返回 url 为原图地址，展示端 mapUserRow 统一走 192 缩略）。
 */
export async function uploadUserAvatar(file: File, expectedUserId?: string): Promise<string> {
  if (!(await remoteBoot())) throw new Error("离线模式无法上传头像，请检查网络后重试");
  const rec = currentUserRecord();
  if (!rec || (expectedUserId && rec.id !== expectedUserId)) throw new Error("登录状态已变化，请重新打开编辑资料。");
  const uploaded = await uploadPhoto("users", String(rec.id), file, "avatar");
  if (!uploaded) throw new Error("头像上传失败，请重试或改用预设头像");
  return uploaded.url;
}


/**
 * 上传主页封面（迁移 1797600000 的 users.cover 文件字段）。
 * 与头像同款两步写：数据行先存 JSON、文件单独 multipart PATCH（uploadPhoto 统一入口）。
 * 失败返回的语义同 uploadUserAvatar：抛错让 UI 保留已选图片并提示重试。
 */
export async function uploadUserCover(file: File, expectedUserId?: string): Promise<string> {
  if (!(await remoteBoot())) throw new Error("离线模式无法上传封面，请检查网络后重试");
  const rec = currentUserRecord();
  if (!rec || (expectedUserId && rec.id !== expectedUserId)) throw new Error("登录状态已变化，请重新打开编辑资料。");
  const uploaded = await uploadPhoto("users", String(rec.id), file, "cover");
  if (!uploaded) throw new Error("封面上传失败，请重试");
  return uploaded.url;
}

/** 清除主页封面（显式 PATCH cover:null —— 读取端不派生，删了就是没有）。 */
export async function clearUserCover(expectedUserId?: string): Promise<void> {
  if (!(await remoteBoot())) throw new Error("离线模式无法修改封面");
  const rec = currentUserRecord();
  if (!rec || (expectedUserId && rec.id !== expectedUserId)) throw new Error("登录状态已变化，请重新打开编辑资料。");
  if (sharedAccount) { await saveProfile(String(rec.id), { cover: null }); return; }
  await pb().collection("users").update(String(rec.id), { cover: null });
}

/* ---------- 封禁实时踢出订阅（批次13 问题2 前端数据面） ---------- */

/** PB 日期串（UTC "YYYY-MM-DD HH:MM:SS" 空格形，或 ISO 带 T/Z 形）→ 毫秒；失败 NaN */
function parsePBDate(v: string): number {
  const s = v.includes("T") ? v : v.replace(" ", "T") + (v.endsWith("Z") ? "" : "Z");
  return Date.parse(s);
}

/**
 * 订阅本人 users 行的封禁广播（BanKickListener 挂载期调用，返回解除函数）。
 * 成立前提（P-B5/B6 探针实证）：users listRule="" 完全公开 + admin setUserBan 走
 *   PATCH {isBanned,bannedUntil} 触发 realtime update 广播——被封禁者持旧 token
 *   也能收到自己的行（authRule 只拦登录/refresh，不拦 realtime 与数据面读）。
 * 宽订阅窄判断教义（批次12）：subscribe("*") + filter id=本人（服务端收窄），
 *   handler 再窄判「update && 本人行 && isBanned===true && bannedUntil 未过期」——
 *   本人行其他字段变化（资料编辑/撤权/解封）一律不触发；解封无需事件（重登即可）。
 *   bannedUntil 空/不可解析视同永久（宁可多踢不可漏禁，与 moderation 职责四同口径）。
 * 门控：远程 + 已登录，否则 noop（离线/mock 演示无封禁语义）；订阅失败 noop
 *   （封禁仍在下次登录被 authRule 拦，只是失去实时踢出——功能不崩）。
 */
export async function subscribeSelfBan(onBanned: () => void): Promise<() => void> {
  const noop = () => {};
  if (!(await remoteBoot())) return noop;
  const me = sessionUserId();
  if (!me || sharedAccount) return noop; // 共享账号在每次请求及回前台时复核撤权。
  try {
    return await pb()
      .collection("users")
      .subscribe(
        "*",
        (e) => {
          if (e.action !== "update") return;
          const rec = e.record as { id?: string } | undefined;
          if (!rec || rec.id !== me) return; // filter 之外的客户端双保险
          // hidden 迁移后 realtime payload 不含特权位 → 事件只作触发器，真值走 self-flags
          void fetchSelfFlags().then((f) => {
            if (!f || f.isBanned !== true) return;
            const until = f.bannedUntil ?? "";
            if (until) {
              const t = parsePBDate(until);
              if (!Number.isNaN(t) && t < Date.now()) return; // 已到期 = authRule 放行态，不踢
            }
            onBanned();
          });
        },
        { filter: `id=${q(me)}`, requestKey: rk() }
      );
  } catch {
    return noop;
  }
}

/* ---------- 会话读取便捷出口（转发自 pocketbase，消费方经 api 统一拿） ---------- */

export { sessionHandle } from "../pocketbase";
