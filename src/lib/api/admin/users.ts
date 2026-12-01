import type { BanDuration, SensitiveWord, SensitiveWordCategory, User } from "../../types";
import { fmtPB, FOREVER, requireRemote } from "./shared";
import { isUniqueConflict, listRows, mapUserRow, q, rk } from "../core";
import { parseRows, sensitiveWordSchema } from "../../schemas";
import { pb } from "../../pocketbase";
import type { Paged, UserFlag } from "./types";
import type { Row } from "../core";
import { fetchUserFlags } from "../users";
import { apiConfig, banDurations } from "../../config";

/* ---------- 敏感词面板 ---------- */

/** 全量敏感词（管理员）：listRule = ADMIN（探针实证非管理员得 200-空，管理员得全量） */
export async function listSensitiveWords(): Promise<SensitiveWord[]> {
  await requireRemote();
  const rows = await listRows("sensitive_words", "", "-created");
  return parseRows(sensitiveWordSchema, rows);
}

/**
 * 新增敏感词。返回 true = 成功；false = 该词已存在（UNIQUE(word) 冲突幂等，
 *   UI 提示「该词已存在」而非报错）。判定必走 isUniqueConflict（PB 响应无 "UNIQUE" 字样，
 *   code 在 data.word.code=validation_not_unique，批次6 CDP 实证）。
 * 词表放宽不影响 moderation.pb.js（钩子经 $app 直读，豁免 API 规则；P6b 实证含词发帖仍 400）。
 */
export async function addSensitiveWord(word: string, category: SensitiveWordCategory): Promise<boolean> {
  await requireRemote();
  const w = word.trim();
  if (!w) throw new Error("敏感词不能为空");
  try {
    await pb().collection("sensitive_words").create({ word: w, category }, { requestKey: rk() });
    return true;
  } catch (err) {
    if (isUniqueConflict(err)) return false;
    throw err;
  }
}

/** 删除敏感词（deleteRule = ADMIN）；删后 moderation 直读即时生效（无需重启） */
export async function deleteSensitiveWord(id: string): Promise<void> {
  await requireRemote();
  await pb().collection("sensitive_words").delete(id, { requestKey: rk() });
}

/* ---------- 用户管理面板 ---------- */

/**
 * 用户真分页（批次13 问题1：面板挂载即拉全量，替代旧 searchUsers 的「空查询空态」）。
 * - query 空 = 全量列表（-created 新在前）；非空 = handle~/name~ 模糊匹配（P17 实证语法，
 *   旧 searchUsers 同款 filter 原样迁移）；
 * - 映射走 core.mapUserRow（含 isAdmin/verified/official/isBanned 标记）；
 * - 形状与 listPostsPaged/listCommentsPaged 统一 Paged<T>（UsersPanel「加载更多」续页）。
 * ⚠️ email 仅超管/manageRule 持有者可见（emailVisibility）——面板不展示 email，注明「邮箱仅 /_/ 可见」。
 */
export async function listUsersPaged(
  page: number,
  perPage = 20,
  query = ""
): Promise<Paged<User>> {
  await requireRemote();
  const qw = query.trim();
  const res = await pb()
    .collection("users")
    .getList<Row>(page, perPage, {
      filter: qw ? `handle~${q(qw)} || name~${q(qw)}` : "",
      sort: "-created",
      requestKey: rk(),
    });
  const items = res.items.map(mapUserRow);
  // hidden 迁移后列表返回体不含特权位 → 管理员批量通道 overlay（非管理员 403 空表不合并）
  const flags = await fetchUserFlags(items.map((u) => u.id));
  return {
    items: items.map((u) => (flags[u.id] ? { ...u, ...flags[u.id] } : u)),
    totalItems: res.totalItems,
    page: res.page,
    totalPages: res.totalPages,
  };
}

/**
 * 切换用户特权标记（verified 邮箱验证 / official 认证徽章 / isAdmin 管理员指认）。
 * 2026-11-22 D1：hidden 字段非超管 API 写入被 PB 剥离（200 静默无效）→ 改走
 * /api/lemo/set-user-flag 管理员通道（hook 实时判 admin + app.save 直写）。
 * 失败抛错（面板乐观更新回滚 + toast）。
 */
export async function setUserFlag(id: string, flag: UserFlag, value: boolean): Promise<void> {
  await requireRemote();
  await privilegedPatch(id, { [flag]: value });
}

/** D1 通道：五特权键白名单写（isAdmin/official/verified/isBanned/bannedUntil）。 */
async function privilegedPatch(id: string, patch: Record<string, unknown>): Promise<void> {
  const token = pb().authStore.token;
  if (!token) throw new Error("登录状态已失效，请重新登录");
  const res = await fetch(`${apiConfig.pbUrl}/api/lemo/set-user-flag`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id, patch }),
  });
  const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error || `特权标记写入失败（${res.status}）`);
}

/**
 * 封禁 / 解封用户（选时长，到期自动解封）。
 * - duration=null：解封（isBanned:false）。⚠️ 不清 bannedUntil——authRule 布尔短路
 *   （isBanned != true → 放行），残留日期无害，且规避 DateField 空值边角。
 * - duration=day/week/month：bannedUntil = now + 对应天数（UTC 空格形）；
 * - duration=forever：bannedUntil = 远未来哨兵 2099。
 * 封禁后目标登录被 authRule 拦（403 无 token，BAN-1 实证）；到期 bannedUntil<@now 自动放行（BAN-2）。
 */
export async function setUserBan(id: string, duration: BanDuration | null): Promise<void> {
  await requireRemote();
  if (duration === null) {
    await privilegedPatch(id, { isBanned: false });
    return;
  }
  const meta = banDurations.find((b) => b.key === duration);
  const until = !meta || meta.days === null ? FOREVER : fmtPB(new Date(Date.now() + meta.days * 86400000));
  await privilegedPatch(id, { isBanned: true, bannedUntil: until });
}

/* ---------- Agent 日额度管理（2026-12-02） ---------- */

export type AgentQuota = { ownerId: string; dailyLimit: number };

/** 批量读用户额度覆盖（仅管理员；agent_quotas listRule=ADMIN）。无覆盖行=用默认。 */
export async function listAgentQuotas(ownerIds: string[]): Promise<AgentQuota[]> {
  await requireRemote();
  const ids = ownerIds.filter((id) => /^[a-zA-Z0-9]{15}$/.test(id));
  if (ids.length === 0) return [];
  const filter = ids.map((id) => `ownerId = "${id}"`).join(" || ");
  const rows = await listRows("agent_quotas", filter, "-created");
  return rows.map((r) => ({ ownerId: String(r.ownerId), dailyLimit: Number(r.dailyLimit ?? 0) }));
}

/** 设置某用户日额度（upsert）；dailyLimit=0 表示无限。仅管理员（规则守底）。 */
export async function setAgentQuota(ownerId: string, dailyLimit: number): Promise<void> {
  await requireRemote();
  if (!/^[a-zA-Z0-9]{15}$/.test(ownerId)) throw new Error("用户 id 不对");
  const limit = Math.max(0, Math.floor(dailyLimit));
  const existing = await listRows("agent_quotas", `ownerId = "${ownerId}"`, "");
  if (existing.length > 0) {
    await pb().collection("agent_quotas").update(String(existing[0].id), { dailyLimit: limit }, { requestKey: rk() });
  } else {
    await pb().collection("agent_quotas").create({ ownerId, dailyLimit: limit }, { requestKey: rk() });
  }
}

/** 恢复默认额度 = 删除覆盖行（钩子回落 env 默认）。仅管理员。 */
export async function deleteAgentQuota(ownerId: string): Promise<void> {
  await requireRemote();
  const existing = await listRows("agent_quotas", `ownerId = "${ownerId}"`, "");
  for (const r of existing) await pb().collection("agent_quotas").delete(String(r.id), { requestKey: rk() });
}
