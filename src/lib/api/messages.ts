import { createMessages } from "@lemo/community/messages";
import type { MsgCursor } from "@lemo/community/messages";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { watchSite, watchSiteTopic } from "@/lib/api/core/site-refresh";
/**
 * 私信与拉黑域（数据访问层拆分模块，批次12 新增）—— private_messages /
 * user_blocks 两集合读写 + 三条数据路由消费（messages.pb.js：read/hide 用户侧；
 * admin-context 归 admin.ts 管理侧）。
 *
 * ⚠️ **零 mock 首例**（隐私语义实体）：本域不 import ../mock——私信不做假数据，
 *   离线/未登录一律空态（Loader 走 LoginPrompt/EmptyState），写函数抛中文 Error
 *   交 UI toast（submitReport/addComment 先例）。demoLocal 垫底对本域无意义：
 *   mock 对话会伪造"有人给我发过私信"的隐私错觉。
 *
 * 服务端约束（迁移 1792960000/601，探针 P-M/P-B 全绿实证）：
 *   - private_messages：list/view=登录且本人是发送方或接收方（两字段 or 同一
 *     auth.id 新形状 P-M0 实证）；create=senderId 必须等于本人；update/delete
 *     =null（仅超管）→ read 置位与双方独立隐藏全走 routerAdd 数据路由；
 *   - user_blocks：仅本人发起的拉黑可见（被拉黑方 200-空=反枚举——「被对方
 *     拉黑」态**不预展示**，由发送时 moderation 400 中文文案诚实告知）；
 *     UNIQUE(blockerId,blockedId) → blockUser 的 isUniqueConflict 幂等；
 *   - moderation 第三职责：私信 create 拦截（拉黑双向校验先于敏感词），400 中文
 *     message 经 ClientResponseError 直达 UI toast（⚠️ PB 给 message 自动补尾点，
 *     匹配文案用 includes 不用 ===，探针 B2.1 实证）。
 *
 * realtime 拓扑（宽订阅窄判断，§3 核心纪律）：filter 只用不可变字段
 *   （senderId/recipientId）——「update 翻出 filter 域后是否仍广播」仓内无实证，
 *   read/deletedFor 可变位的变化一律在 cb 内窄判断，根除丢事件不确定性。
 *
 * 防循环规则②：本文件只 import core + 六叶子。
 */
import { createIsolatedRealtime } from "../isolatedRealtime";
import { pb, persistedToken, sessionUserId } from "../pocketbase";
import { apiConfig, domesticEdition, internationalEdition } from "../config";
import { blockSchema, parseRow, parseRows, privateMessageRowSchema } from "../schemas";
import type {
  BlockEntry,
  PrivateMessageRow,
  User,
} from "../types";
import { isUniqueConflict, listRows, mapUserRow, q, remoteBoot, rk } from "./core";
import type { Row } from "./core";

// 只在国际版按需装入。私信接口失败时不可回退到国内消息集合。
const internationalMail = () => import("../edition/mail");

export type { ConversationCursor, MsgCursor } from "@lemo/community/messages";
export const {
  getConversations, getMessages, getPeerProfile, newMessageToken, sendMessage, markMessagesRead,
  hideMessage, getUnreadCount,
} = createMessages({
  pb: () => pb(), pbUrl: () => apiConfig.pbUrl, persistedToken: () => persistedToken(), remoteBoot: () => remoteBoot(),
  sharedAccount: () => sharedAccount, domesticEdition: () => domesticEdition, internationalEdition: () => internationalEdition,
  internationalMail, sessionUserId: () => sessionUserId(), q: s => q(s), rk: () => rk(),
  parseMessage: row => parseRow(privateMessageRowSchema, row), parseMessages: rows => parseRows(privateMessageRowSchema, rows),
  mapUserRow: row => mapUserRow(row), requirePhone: async () => (await import("@/lib/phoneGate")).requirePhone(),
});

/* ---------- realtime 订阅（宽订阅窄判断） ---------- */

/** 聊天页语义事件（位判断已在本域收口，ChatPane 不关心 deletedFor/read 细节） */
export type MessageEvent =
  | { action: "new"; message: PrivateMessageRow } // 可见新消息（含自己另一台设备发的）
  | { action: "hidden"; id: string }; // 我这侧隐藏位被置（update）或物理删除（delete）→ 移除气泡

/**
 * 订阅与对端的会话变更（ChatPane 挂载期调用，返回解除函数供卸载清理）。
 * filter 只用不可变字段（双层括号）；read 变化一律忽略（回执不展示教义——
 * 对方已读/我侧已读都不驱动 UI）；update 只消费「我这侧 deletedFor=true」。
 * subscribeNotifications 全套先例：门控 noop、catch noop、requestKey。
 */
/**
 * 游标驱动补拉纯函数（审查 P1 回归可测）：每批恒取第 1 页、filter 游标之后、
 * 局部游标按行连续推进——页码与游标不同时推进，积压再多也不跳段。
 * fetchPage 返回按 (created,id) 升序的原始行；onRow 逐行消费（去重由调用侧 emitted 负责）。
 * 返回补拉连续补齐到的位置；maxBatches 有界（20×100=2000 行/轮，超出下轮继续）。
 */
export async function drainBackfill(
  fetchPage: (c: MsgCursor) => Promise<Row[]>,
  start: MsgCursor | null,
  onRow: (row: PrivateMessageRow) => void,
  maxBatches = 20
): Promise<MsgCursor | null> {
  let c = start;
  for (let i = 0; i < maxBatches && c; i++) {
    const items = await fetchPage(c);
    for (const raw of items) {
      const row = parseRow(privateMessageRowSchema, raw);
      if (!row) continue;
      onRow(row);
      c = { created: row.created, id: row.id };
    }
    if (items.length < 100) break;
  }
  return c;
}

export async function subscribeMessages(
  peerId: string,
  ownerId: string,
  onEvent: (evt: MessageEvent) => void,
  onConnection: (connected: boolean) => void,
  initialCursor: MsgCursor,
  loadedIds?: () => readonly string[],
): Promise<(() => void) | null> {
  if (!(await remoteBoot()) || sessionUserId() !== ownerId) return null;
  if (internationalEdition) {
    try {
      return await (await internationalMail()).watchChat(ownerId, peerId, initialCursor, onEvent, onConnection);
    } catch {
      onConnection(false);
      return null;
    }
  }
  const { client, stop } = sharedAccount ? { client: pb(), stop: () => {} } : createIsolatedRealtime();
  const filter = `((senderId=${q(ownerId)} && recipientId=${q(peerId)})`
    + ` || (recipientId=${q(ownerId)} && senderId=${q(peerId)}))`;
  let active = true;
  let cursor = initialCursor;
  let backfilling = false;

  const receive = (row: PrivateMessageRow, removed = false) => {
    if (!active || sessionUserId() !== ownerId) return;
    const mine = row.senderId === ownerId && row.recipientId === peerId;
    const theirs = row.senderId === peerId && row.recipientId === ownerId;
    if (!mine && !theirs) return;
    if (removed || (mine ? row.deletedForSender : row.deletedForRecipient)) {
      onEvent({ action: "hidden", id: row.id });
    } else {
      onEvent({ action: "new", message: row });
    }
  };

  // 实时消息可能先于缺口补拉到达，只用后端顺序读取结果推进补拉游标。
  const backfill = async () => {
    if (!active || backfilling || sessionUserId() !== ownerId) return;
    backfilling = true;
    try {
      const end = await drainBackfill(
        async (c) => {
          if (!active || sessionUserId() !== ownerId) return [];
          const res = await client.collection("private_messages").getList<Row>(1, 100, {
            filter: `${filter} && (created > ${q(c.created)} || (created = ${q(c.created)} && id > ${q(c.id)}))`,
            sort: "created,id",
            skipTotal: true,
            requestKey: rk(),
          });
          return res.items;
        },
        cursor,
        receive,
      );
      if (end) cursor = end;
    } catch (error) {
      if (sharedAccount) throw error;
      // 连接或查询失败后保留游标，等下一次补拉。
    } finally {
      backfilling = false;
    }
  };
  const connected = () => {
    if (active && sessionUserId() === ownerId) {
      onConnection(true);
      void backfill();
    }
  };
  if (sharedAccount) {
    // 按创建时间补拉不会命中旧消息的隐藏操作。每轮只对当前会话的一批已加载编号读可见性。
    let offset = 0;
    const visible = "((senderId=" + q(ownerId) + " && recipientId=" + q(peerId) + " && deletedForSender=false)" +
      " || (recipientId=" + q(ownerId) + " && senderId=" + q(peerId) + " && deletedForRecipient=false))";
    const cancel = watchSite(async current => {
      try {
        await backfill();
        if (!current()) return;
        const ids = loadedIds?.() ?? [];
        if (offset >= ids.length) offset = 0;
        const batch = ids.slice(offset, offset + 50);
        if (batch.length) {
          const page = await client.collection("private_messages").getList<Row>(1, batch.length, {
            filter: visible + " && (" + batch.map(id => "id=" + q(id)).join(" || ") + ")",
            fields: "id", skipTotal: true, cache: "no-store", requestKey: rk(),
          });
          if (!current() || !active || sessionUserId() !== ownerId) return;
          const retained = new Set(page.items.map(row => row.id));
          for (const id of batch) if (!retained.has(id)) onEvent({ action: "hidden", id });
          offset += batch.length;
        }
        if (current()) onConnection(true);
      } catch (error) {
        if (current()) onConnection(false);
        throw error;
      }
    }, 10000);
    return () => { active = false; cancel(); };
  }
  client.realtime.onDisconnect = () => {
    if (active) onConnection(false);
  };
  try {
    await client.collection("private_messages").subscribe("*", (e) => {
      const row = parseRow(privateMessageRowSchema, e.record as unknown as Row);
      if (row && e.action === "create") receive(row);
      if (row && (e.action === "delete" || (e.action === "update" &&
        (row.senderId === ownerId ? row.deletedForSender : row.deletedForRecipient)))) {
        receive(row, true);
      }
    }, { filter, requestKey: rk() });
    await client.realtime.subscribe("PB_CONNECT", connected);
    if (sessionUserId() !== ownerId) {
      active = false;
      stop();
      return null;
    }
    connected();
    const timer = setInterval(() => void backfill(), 45000);
    return () => {
      active = false;
      clearInterval(timer);
      stop();
    };
  } catch {
    active = false;
    stop();
    onConnection(false);
    return null;
  }
}
/** 订阅不可变当事人字段。连接恢复时重拉服务端快照。 */
export async function subscribeInbox(
  onChange: () => void,
  { includeSent = false, ownerId = sessionUserId() }: { includeSent?: boolean; ownerId?: string | null } = {},
): Promise<(() => void) | null> {
  if (!ownerId || !(await remoteBoot()) || sessionUserId() !== ownerId) return null;
  if (internationalEdition) {
    try {
      return (await internationalMail()).watchInbox(ownerId, includeSent ? "list" : "count", onChange);
    } catch {
      return null;
    }
  }
  if (sharedAccount) return watchSiteTopic("private_messages", ownerId, onChange, includeSent);
  const { client, stop: unsubscribe } = createIsolatedRealtime();
  const refresh = () => { if (sessionUserId() === ownerId) onChange(); };
  const filter = includeSent
    ? `(recipientId=${q(ownerId)} || senderId=${q(ownerId)})`
    : `recipientId=${q(ownerId)}`;
  try {
    await client.collection("private_messages").subscribe("*", refresh, { filter, requestKey: rk() });
    await client.realtime.subscribe("PB_CONNECT", refresh);
    if (sessionUserId() !== ownerId) {
      unsubscribe();
      return null;
    }
    refresh(); // 覆盖首次读取与订阅就绪之间的窗口
    return unsubscribe;
  } catch {
    unsubscribe();
    return null;
  }
}

/* ---------- 拉黑域（v1 只作用于私信链路=同域内聚；扩评论区时再拆） ---------- */

/** PB SDK 的 ClientResponseError 带 status；非 HTTP 异常（网络/解析）返回 null。 */
function pbErrorStatus(err: unknown): number | null {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
}

/**
 * 拉黑用户。返回 true=成功；false=此前已拉黑（UNIQUE 冲突幂等，toggleFollow/
 * submitReport 同款）。生效即时：对方后续发信被 moderation 400「对方拒收你的
 * 私信」（存量历史消息不受影响，不级联取关——backlog 拍板）。
 */
export async function blockUser(blockedId: string, expectedOwnerId?: string): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
  const me = sessionUserId();
  if (!me) throw new Error("请先登录");
  if (expectedOwnerId && expectedOwnerId !== me) throw new Error("登录状态已变化，请重新操作");
  if (!blockedId || blockedId === me) throw new Error("不能拉黑自己");
  if (internationalEdition) {
    if (await (await internationalMail()).setBlocked(me, blockedId, true)) return true;
    if (blockedId.length === 32) throw new Error("无法拉黑这个社区号");
    if (sessionUserId() !== me) throw new Error("登录状态已变化，请重新操作");
  }
  try {
    await pb()
      .collection("user_blocks")
      .create<Row>({ blockerId: me, blockedId }, { requestKey: rk() });
    return true;
  } catch (err) {
    if (isUniqueConflict(err)) return false; // 已拉黑（双击/多设备）→ 幂等
    throw err;
  }
}

/**
 * 解除拉黑（按 blockedId 定位行，BlockButton/ChatPane 行内按钮//me/blocks 三处消费）。
 * 查无行 = 本就未拉黑 → 静默成功语义（幂等）；delete 真失败抛错（UI toast 真因）。
 *
 * V3.1.1 身份绑定：调用方传发起操作时的 owner id。`remoteBoot()` 本身是 await，
 * 期间会话可能已经换人；不校验就会出现"A 发起的解除，落到 B 的黑名单上"（同一
 * 浏览器跨会话误操作，不是远程越权）。查询前与删除前各校一次，覆盖 await 窗口。
 */
export async function unblockUser(blockedId: string, expectedOwnerId?: string): Promise<void> {
  if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
  const me = sessionUserId();
  if (!blockedId) return;
  if (!me) {
    if (expectedOwnerId) throw new Error("登录状态已变化，请重新操作");
    return;
  }
  if (expectedOwnerId && expectedOwnerId !== me) throw new Error("登录状态已变化，请重新操作");
  if (internationalEdition) {
    await (await internationalMail()).setBlocked(me, blockedId, false);
    if (blockedId.length === 32) return;
    if (sessionUserId() !== me) throw new Error("登录状态已变化，请重新操作");
  }
  let rowId = "";
  try {
    const row = await pb()
      .collection("user_blocks")
      .getFirstListItem<Row & { id: string }>(
        `blockerId=${q(me)} && blockedId=${q(blockedId)}`,
        { requestKey: rk() }
      );
    rowId = row.id;
  } catch (err) {
    // V3.1.2：只有 404（查无行）才是"本就未拉黑"的幂等成功；
    // 数据库/网络/限流错误必须上抛——否则失败会被伪装成"已解除"。
    if (pbErrorStatus(err) === 404) return;
    throw err;
  }
  // 查行也是 await：删除前再校一次，防止"查到 A 的行、以 B 的身份删"
  if ((expectedOwnerId || internationalEdition) && sessionUserId() !== me) {
    throw new Error("登录状态已变化，请重新操作");
  }
  await pb().collection("user_blocks").delete(rowId, { requestKey: rk() });
}

/** 我的黑名单列表（/me/blocks 消费）：-created 新在前 + 被拉黑者资料 in-filter 批查富化 */
export async function getMyBlocks(): Promise<BlockEntry[]> {
  if (internationalEdition) return getMyBlocksStrict().catch(() => []);
  if (!(await remoteBoot())) return [];
  const me = sessionUserId();
  if (!me) return [];
  try {
    const rows = await listRows("user_blocks", `blockerId=${q(me)}`, "-created");
    const out: BlockEntry[] = parseRows(blockSchema, rows).map((b) => ({
      id: b.id,
      blockerId: b.blockerId,
      blockedId: b.blockedId,
      user: null,
      created: b.created,
    }));
    const ids = [...new Set(out.map((b) => b.blockedId))];
    if (ids.length) {
      try {
        const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`);
        const byId = new Map(userRows.map((u) => [String(u.id), mapUserRow(u)]));
        for (const b of out) b.user = byId.get(b.blockedId) ?? null;
      } catch { /* user=null → UI 回落 id 展示 */ }
    }
    return out;
  } catch {
    return []; // 会话过期/网络异常：空列表兜底（getMyReports 同款）
  }
}

/**
 * 黑名单列表的**可失败**版本（指南 33：接口失败要能显示重试）。
 * 与 getMyBlocks 的区别只有一处：不吞异常——失败时抛给调用方渲染重试态；
 * 离线/未登录仍返回空数组（那是"没数据"，不是"出错"，不误导用户点重试）。
 */
export async function getMyBlocksStrict(): Promise<BlockEntry[]> {
  if (!(await remoteBoot())) return [];
  const me = sessionUserId();
  if (!me) return [];
  const rows = await listRows("user_blocks", `blockerId=${q(me)}`, "-created");
  const out: BlockEntry[] = parseRows(blockSchema, rows).map((b) => ({
    id: b.id,
    blockerId: b.blockerId,
    blockedId: b.blockedId,
    user: null,
    created: b.created,
  }));
  const ids = [...new Set(out.map((b) => b.blockedId))];
  if (ids.length) {
    try {
      const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`);
      const byId = new Map(userRows.map((u) => [String(u.id), mapUserRow(u)]));
      for (const b of out) b.user = byId.get(b.blockedId) ?? null;
    } catch {
      /* 资料富化失败不拖垮列表：user=null → UI 回落 id 展示 */
    }
  }
  if (internationalEdition) return (await internationalMail()).mergeBlocks(me, out);
  return out;
}

/**
 * 我是否拉黑了对方（BlockButton/ChatPane 初始态）。**只查我发起的单向**——
 * 被拉黑方在 list 规则层得 200-空（反枚举设计），「被对方拉黑」态不预查不预展示，
 * 由发送时 moderation 400 中文文案诚实告知（§5 ChatPane 语义一致）。
 * 查无/失败 → false（按钮显"拉黑"，误放行由发送侧兜底）。
 */
export async function getMyBlockOn(peerId: string): Promise<boolean> {
  if (!(await remoteBoot())) return false;
  const me = sessionUserId();
  if (!me || !peerId) return false;
  if (!internationalEdition || peerId.length !== 32) {
    try {
      await pb()
        .collection("user_blocks")
        .getFirstListItem<Row>(`blockerId=${q(me)} && blockedId=${q(peerId)}`, { requestKey: rk() });
      return true;
    } catch {
      if (!internationalEdition) return false;
    }
  }
  try {
    return await (await internationalMail()).hasBlock(me, peerId);
  } catch {
    return false;
  }
}
