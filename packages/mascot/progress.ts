import type PocketBase from "pocketbase";
import { DAILY_TAP_LIMIT, levelInfo } from "./level";

export type AgentState = {
  exp: number;
  tapExp?: number;
  tapDay?: string;
  tapToday?: number;
  level: number;
  name: string;
  into: number;
  per: number;
  progress: number;
  mood: string;
  chatCount: number;
  /** 服务端 LEMO_AGENT_ENABLED；false 时页面仍可看历史/工具箱，但发消息会 503 */
  enabled?: boolean;
};

export function createAgentProgress(
  pb: () => PocketBase,
  businessApi: (path: string) => string,
  recordPetTap: () => Promise<{ total: number; day: string; today: number }>,
) {
  // 只在当前页面会话记住本人的等级。聊天结束后的状态刷新同时更新桌宠。
  let sequence = 0;

  function currentOwner() {
    const auth = pb().authStore;
    return auth.isValid ? auth.record?.id : undefined;
  }

  function fresh(owner?: string) {
    return { owner, chat: 0, total: 0, day: "", today: 0, pending: 0 };
  }
  let points = fresh();

  function account() {
    const uid = currentOwner();
    if (uid !== points.owner) points = fresh(uid);
    return points;
  }

  function tapLevel() {
    const p = account();
    return levelInfo(p.chat + p.total).level;
  }

  // 网络回包可能乱序，不能让较早的点击覆盖较新的进度。
  function accept(total: number, day: string, today: number) {
    if (total < points.total) return;
    Object.assign(points, { total, day, today });
  }

  async function rewardTap() {
    const p = account();
    if (!p.owner) return;
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if ((p.day === day ? p.today : 0) + p.pending >= DAILY_TAP_LIMIT) return;
    p.pending++;
    try {
      const result = await recordPetTap();
      if (p === account()) accept(result.total, result.day, result.today);
    } catch {
      // 离线不补发、不阻塞气泡，也不在本地虚增亲密度。
    } finally {
      p.pending--;
    }
  }

  async function readAgentState() {
    const auth = pb().authStore;
    const p = account();
    if (!auth.isValid) return;
    const request = ++sequence;
    const response = await fetch(businessApi("/api/agent/state"), {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    if (!response.ok) return;
    const body = (await response.json()) as { ok: boolean } & AgentState;
    if (!body.ok || request !== sequence || p !== account()) return;
    p.chat = (body.exp ?? 0) - (body.tapExp ?? 0);
    accept(body.tapExp ?? 0, body.tapDay ?? "", body.tapToday ?? 0);
    const exp = p.chat + p.total;
    return { ...body, exp, ...levelInfo(exp) };
  }

  function watchTapLevel() {
    const sync = () => {
      const uid = currentOwner();
      if (uid === points.owner) return;
      points = fresh(uid);
      if (uid) void readAgentState().catch(() => { /* 离线沿用初识台词 */ });
    };
    return pb().authStore.onChange(sync, true);
  }

  return {
    tapLevel, rewardTap, readAgentState, watchTapLevel,
  };
}
