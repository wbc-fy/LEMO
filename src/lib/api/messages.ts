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
import { pb, persistedToken, sessionUserId } from "../pocketbase";
import { apiConfig } from "../config";
import { blockSchema, parseRow, parseRows, privateMessageRowSchema } from "../schemas";
import type {
  BlockEntry,
  ConversationCard,
  ConversationsPage,
  MessagesPage,
  PrivateMessageRow,
  User,
} from "../types";
import { isUniqueConflict, listRows, mapUserRow, q, remoteBoot, rk } from "./core";
import type { Row } from "./core";

/* ---------- 会话列表（v1 客户端聚合；契约按服务端聚合形状预铺=(b) 演进位） ---------- */

/**
 * 我的会话列表（MessagesLoader 消费）。聚合算法：
 *   getList(page,200) `-created` 流（filter=我可见的行：发送侧未隐藏 || 接收侧
 *   未隐藏）→ Map<peerId> 聚合——流是新到旧，**对端首现行即 lastMessage 终值**，
 *   后续同对端行只累加 unread；聚合完按 lastTime desc 本地重排。
 * ⚠️ unread 是「已拉流内计数」（R2 缓解）：续页窗口位移可能微量重复累加，
 *   红点精确数以 getUnreadCount 为权威道；卡片徽标是近似值。
 * 离线/未登录/查询失败 → 空 items（remote 标记区分「诚实空态」与「未接通」）。
 */
export async function getConversations(opts?: { page?: number; strict?: boolean }): Promise<ConversationsPage> {
  const page = Math.max(1, opts?.page ?? 1);
  if (!(await remoteBoot())) {
    if (opts?.strict) throw new Error("暂时无法连接消息服务");
    return { items: [], page, hasMore: false, remote: false };
  }
  const me = sessionUserId();
  if (!me) return { items: [], page, hasMore: false, remote: false };
  try {
    const filter =
      `(senderId=${q(me)} && deletedForSender=false) || (recipientId=${q(me)} && deletedForRecipient=false)`;
    const res = await pb()
      .collection("private_messages")
      .getList<Row>(page, 200, { filter, sort: "-created,-id", requestKey: rk() });
    const rows = parseRows(privateMessageRowSchema, res.items);
    const cards = new Map<string, ConversationCard>();
    for (const r of rows) {
      const peerId = r.senderId === me ? r.recipientId : r.senderId;
      if (!peerId) continue;
      const unreadForMe = r.recipientId === me && !r.read ? 1 : 0;
      const existing = cards.get(peerId);
      if (!existing) {
        cards.set(peerId, {
          peerId,
          peer: null,
          lastMessage: r.text,
          lastTime: r.created,
          lastMessageId: r.id,
          unread: unreadForMe,
        });
      } else {
        existing.unread += unreadForMe; // 更早行只累加未读，不覆盖 last（流序保证）
      }
    }
    const items = [...cards.values()];
    // 对端资料 in-filter 批查（getFollowUsers/overlayAuthors 先例）；失败静默 peer=null
    if (items.length) {
      try {
        const ids = items.map((c) => c.peerId);
        const userRows = await listRows("users", `(${ids.map((id) => `id=${q(id)}`).join(" || ")})`);
        const byId = new Map(userRows.map((u) => [String(u.id), mapUserRow(u)]));
        for (const c of items) c.peer = byId.get(c.peerId) ?? null;
      } catch { /* peer=null → UI 回落 peerId 展示 */ }
    }
    // Map 插入序=对端最近消息序（流 -created），排序仅保险（ISO 字符串比较）
    items.sort((a, b) => (a.lastTime < b.lastTime ? 1 : -1));
    return { items, page, hasMore: page < res.totalPages, remote: true };
  } catch (error) {
    if (opts?.strict) throw error;
    return { items: [], page, hasMore: false, remote: true }; // 查询失败=诚实空态（零 mock）
  }
}

/**
 * 续页合并纯函数（MessagesLoader「加载更多」用，ForumFeedLoader id 去重同款位置）：
 * prev=已聚合卡片（含更早页），next=新页聚合卡片——同 peerId 只累加 unread
 * （last 终值在更早页已定），新 peerId 追加；合并后 lastTime desc 重排。
 */
export function mergeConversationPages(
  prev: ConversationCard[],
  next: ConversationCard[]
): ConversationCard[] {
  const byPeer = new Map(prev.map((c) => [c.peerId, { ...c }]));
  for (const n of next) {
    const existing = byPeer.get(n.peerId);
    if (!existing) byPeer.set(n.peerId, { ...n });
    else existing.unread += n.unread;
  }
  return [...byPeer.values()].sort((a, b) => (a.lastTime < b.lastTime ? 1 : -1));
}

/* ---------- 单会话消息流 ---------- */

/**
 * 与对端的消息流（ChatPane 消费）：-created 新在前，UI 反转渲染 + 上滑加载更早。
 * 可见性结构 filter：(我发 && 我未隐藏) || (我收 && 我未隐藏)——双方独立隐藏位
 * 各自生效（Q2 拍板）；双层括号纪律（含 || 必括号，1792528005 先例）。
 */
export async function getMessages(peerId: string, opts?: { page?: number; strict?: boolean }): Promise<MessagesPage> {
  const page = Math.max(1, opts?.page ?? 1);
  if (!(await remoteBoot())) {
    if (opts?.strict) throw new Error("暂时无法连接消息服务");
    return { items: [], page, hasMore: false };
  }
  const me = sessionUserId();
  if (!me || !peerId) return { items: [], page, hasMore: false };
  try {
    const filter =
      `((senderId=${q(me)} && recipientId=${q(peerId)} && deletedForSender=false)` +
      ` || (recipientId=${q(me)} && senderId=${q(peerId)} && deletedForRecipient=false))`;
    const res = await pb()
      .collection("private_messages")
      .getList<Row>(page, 50, { filter, sort: "-created,-id", requestKey: rk() });
    return { items: parseRows(privateMessageRowSchema, res.items), page, hasMore: page < res.totalPages };
  } catch (error) {
    if (opts?.strict) throw error;
    return { items: [], page, hasMore: false };
  }
}

/** 对端公开资料（ChatPane 头部：名字 Link /u/[handle] + 头像）；查无/失败 null（回落 id 展示）
 *
 *  对端 id 只有一副面孔：`users` 集合**没有 legacyId 字段**（2026-10-23 探针实证：按
 *  `legacyId=` 过滤直接 400），所以这里的入参恒为 PB 行 id，`getOne` 是正确读法。
 *  本地演示会出现「查无此人 → 回落成无名的会话头」，那是 **mock 垫底身份**（喵匠 u5 等
 *  只存在于 `src/lib/mock`，DB 里没有行）的正常降级，不是缺陷；生产里能打开的主页都对应
 *  真实账号，头部正常解析。 */
export async function getPeerProfile(peerId: string): Promise<User | null> {
  if (!(await remoteBoot()) || !peerId) return null;
  try {
    const rec = await pb().collection("users").getOne<Row>(peerId, { requestKey: rk() });
    return mapUserRow(rec);
  } catch {
    return null;
  }
}

/* ---------- 写路径 ---------- */

/**
 * 发送私信。**不 catch 服务端 400**——ClientResponseError.message = moderation
 * 中文文案（敏感词「内容包含违规词…」/拉黑「对方拒收你的私信.」「你已将对方
 * 加入黑名单…」，PB 自动补尾点）直达 UI toast；输入保留由 ChatPane 负责。
 * create 成功即返回解析行（ChatPane 乐观气泡可换成真实行 id）。
 */
/** B5 客户端请求标识：同一条消息的重发（超时/双击/失败重试）复用同 token，
 *  服务端 (senderId, clientToken) 去重只产生一条。成功一次后调用侧应换新 token。 */
export function newMessageToken(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch { /* 落回落 */ }
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function sendMessage(recipientId: string, text: string, clientToken?: string): Promise<PrivateMessageRow> {
  if (!(await remoteBoot())) throw new Error("离线模式无法发送私信，请检查网络后重试");
  const me = sessionUserId();
  if (!me) throw new Error("请先登录后再发送私信");
  const t = text.trim();
  if (!t) throw new Error("消息内容不能为空");
  if (!recipientId) throw new Error("缺少接收方，请刷新页面后重试");
  const token = pb().authStore.token || persistedToken();
  if (!token) throw new Error("请先登录后再发送私信");
  const res = await fetch(`${apiConfig.pbUrl}/api/lemo/messages/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ recipientId, text: t, clientToken: clientToken ?? newMessageToken() }),
  });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: Row } | null;
  if (!res.ok || !body?.ok) throw new Error(body?.error || "发送失败，请稍后重试");
  const parsed = parseRow(privateMessageRowSchema, body.message ?? {});
  if (!parsed) throw new Error("发送失败，请稍后重试");
  return parsed;
}

/**
 * 把与对端会话中「我收到的」未读全部置已读（read 路由，P-M3 实证 marked=N）。
 * 返回置位数；失败静默 0——红点归零主路径 = Badge 重挂载基线重拉（§3 教义），
 * 本函数只是加速道，失败不打扰用户（无 toast）。
 */
export async function markMessagesRead(peerId: string): Promise<number> {
  if (!(await remoteBoot()) || !sessionUserId() || !peerId) return 0;
  try {
    const res = await pb().send<{ ok?: boolean; marked?: number }>("/api/lemo/messages/read", {
      method: "POST",
      body: { peerId },
      requestKey: rk(),
    });
    return res && res.ok === true ? (res.marked ?? 0) : 0;
  } catch {
    return 0;
  }
}

/**
 * 隐藏一条消息（用户侧"删除"=软删置位，Q2 拍板；本人是发送方置 deletedForSender、
 * 接收方置 deletedForRecipient——角色判定在服务端，客户端不传位）。
 * 失败抛错（404/500 真因交 UI toast，不做静默假成功）。
 */
export async function hideMessage(messageId: string): Promise<void> {
  if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
  if (!sessionUserId()) throw new Error("请先登录");
  if (!messageId) throw new Error("缺少消息，请刷新后重试");
  await pb().send("/api/lemo/messages/hide", {
    method: "POST",
    body: { messageId },
    requestKey: rk(),
  });
}

/**
 * 我的未读私信总数（红点徽标权威道）：getList(1,1) 计数法（getUserStats 先例）。
 * filter 带 deletedForRecipient=false——hide 后红点一致性（R4 缓解：隐藏即不计数）。
 * 离线/未登录/失败 → 0（徽标隐藏，诚实展示）。
 */
export async function getUnreadCount(): Promise<number> {
  if (!(await remoteBoot())) return 0;
  const me = sessionUserId();
  if (!me) return 0;
  try {
    const res = await pb()
      .collection("private_messages")
      .getList(1, 1, {
        filter: `recipientId=${q(me)} && read=false && deletedForRecipient=false`,
        requestKey: rk(),
      });
    return res.totalItems;
  } catch {
    return 0;
  }
}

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
/** B5 补拉游标（created,id 稳定序） */
export interface MsgCursor {
  created: string;
  id: string;
}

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
  onEvent: (evt: MessageEvent) => void,
  initialCursor?: { created: string; id: string }
): Promise<() => void> {
  const noop = () => {};
  if (!(await remoteBoot())) return noop;
  const me = sessionUserId();
  if (!me || !peerId) return noop;
  /* B5 重连补拉：realtime 断线窗口里的事件会丢——以 (created,id) 稳定序游标
     补拉缺口（online 事件 + 45s 周期对账），emitted 去重防与实时事件双发。
     游标初值由消费侧传入（首屏最后一行），没传则只从实时事件起算。 */
  let cursor = initialCursor ?? null;
  const emitted = new Set<string>();
  const involvesFilter =
    `((senderId=${q(me)} && recipientId=${q(peerId)})` +
    ` || (recipientId=${q(me)} && senderId=${q(peerId)}))`;
  const hiddenForMe = (row: PrivateMessageRow) =>
    row.senderId === me ? row.deletedForSender : row.deletedForRecipient;
  const emitNew = (row: PrivateMessageRow) => {
    if (emitted.has(row.id)) return;
    emitted.add(row.id);
    if (!cursor || row.created > cursor.created || (row.created === cursor.created && row.id > cursor.id)) {
      cursor = { created: row.created, id: row.id };
    }
    if (!hiddenForMe(row)) onEvent({ action: "new", message: row });
  };
  let backfilling = false;
  const backfill = async () => {
    if (!cursor || backfilling) return;
    backfilling = true;
    try {
      /* 游标驱动恒取第 1 页：页码+游标同时推进会跳过中间消息（审查 P1 实锤：
         250 积压时第二轮取第 2 页直接读 201–250）。drain 内部局部游标连续推进，
         与实时事件推进的共享游标分离，收尾取两者较新者。 */
      const end = await drainBackfill(
        (c) =>
          pb()
            .collection("private_messages")
            .getList<Row>(1, 100, {
              filter: `${involvesFilter} && (created > ${q(c.created)} || (created = ${q(c.created)} && id > ${q(c.id)}))`,
              sort: "created,id",
              requestKey: rk(),
            })
            .then((r) => r.items ?? []),
        cursor,
        emitNew
      );
      if (end && (!cursor || end.created > cursor.created || (end.created === cursor.created && end.id > cursor.id))) {
        cursor = end;
      }
    } catch { /* 补拉失败：下轮周期再试，已拉消息不受影响 */ }
    backfilling = false;
  };
  const onOnline = () => { void backfill(); };
  let timer: ReturnType<typeof setInterval> | null = null;
  try {
    const unsub = await pb()
      .collection("private_messages")
      .subscribe(
        "*",
        (e) => {
          if (e.action !== "create" && e.action !== "update" && e.action !== "delete") return;
          const row = parseRow(privateMessageRowSchema, e.record as unknown as Row);
          if (!row) return;
          // 窄判断双保险：filter 已限本会话，此处再验当事人（R3 缓解）
          const involves =
            (row.senderId === me && row.recipientId === peerId) ||
            (row.recipientId === me && row.senderId === peerId);
          if (!involves) return;
          if (e.action === "create") {
            emitNew(row);
          } else if (e.action === "update") {
            if (hiddenForMe(row)) onEvent({ action: "hidden", id: row.id });
            // read 位变化：忽略（markMessagesRead 批量 save 的广播风暴在此吸收）
          } else {
            onEvent({ action: "hidden", id: row.id }); // delete 携最后已知 record（三处实证）
          }
        },
        { filter: involvesFilter, requestKey: rk() }
      );
    if (typeof window !== "undefined") {
      window.addEventListener("online", onOnline);
      timer = setInterval(() => { void backfill(); }, 45000);
    }
    return () => {
      if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
      if (timer) clearInterval(timer);
      try { unsub(); } catch { /* 已断 */ }
    };
  } catch {
    return noop; // 订阅失败：已拉消息仍展示，只是无实时更新
  }
}

/** 收件箱事件（红点/会话列表共用原始语义，重拉策略由消费方自定——Badge 防抖重拉
 *  getUnreadCount 权威道、Loader 防抖重拉第一页合并，R4/R9 缓解均落消费侧） */
export type InboxEvent = { action: "create" | "update" | "delete"; message: PrivateMessageRow };

/**
 * 订阅「我是接收方」的全部私信变更（MessagesBadge/MessagesLoader 消费）。
 * filter=recipientId 单不可变字段（最宽最稳）；read 置位/hide 置位/新消息
 * 全部触发——消费方收到任何事件后防抖重拉各自的精确数据源。
 */
export async function subscribeInbox(onEvent: (evt: InboxEvent) => void): Promise<() => void> {
  const noop = () => {};
  if (!(await remoteBoot())) return noop;
  const me = sessionUserId();
  if (!me) return noop;
  try {
    return await pb()
      .collection("private_messages")
      .subscribe(
        "*",
        (e) => {
          if (e.action !== "create" && e.action !== "update" && e.action !== "delete") return;
          const row = parseRow(privateMessageRowSchema, e.record as unknown as Row);
          if (!row || row.recipientId !== me) return; // 窄判断双保险
          onEvent({ action: e.action, message: row });
        },
        { filter: `recipientId=${q(me)}`, requestKey: rk() }
      );
  } catch {
    return noop;
  }
}

/* ---------- 拉黑域（v1 只作用于私信链路=同域内聚；扩评论区时再拆） ---------- */

/**
 * 拉黑用户。返回 true=成功；false=此前已拉黑（UNIQUE 冲突幂等，toggleFollow/
 * submitReport 同款）。生效即时：对方后续发信被 moderation 400「对方拒收你的
 * 私信」（存量历史消息不受影响，不级联取关——backlog 拍板）。
 */
export async function blockUser(blockedId: string): Promise<boolean> {
  if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
  const me = sessionUserId();
  if (!me) throw new Error("请先登录");
  if (!blockedId || blockedId === me) throw new Error("不能拉黑自己");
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
 */
export async function unblockUser(blockedId: string): Promise<void> {
  if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
  const me = sessionUserId();
  if (!me || !blockedId) return;
  let rowId = "";
  try {
    const row = await pb()
      .collection("user_blocks")
      .getFirstListItem<Row & { id: string }>(
        `blockerId=${q(me)} && blockedId=${q(blockedId)}`,
        { requestKey: rk() }
      );
    rowId = row.id;
  } catch {
    return; // 查无 = 本就未拉黑（幂等）
  }
  await pb().collection("user_blocks").delete(rowId, { requestKey: rk() });
}

/** 我的黑名单列表（/me/blocks 消费）：-created 新在前 + 被拉黑者资料 in-filter 批查富化 */
export async function getMyBlocks(opts?: { strict?: boolean }): Promise<BlockEntry[]> {
  if (!(await remoteBoot())) {
    if (opts?.strict) throw new Error("暂时无法连接黑名单服务");
    return [];
  }
  const me = sessionUserId();
  if (!me) return [];
  try {
    const rows = await listRows("user_blocks", `blockerId=${q(me)}`, "-created");
    const out: BlockEntry[] = parseRows(blockSchema, rows).map((b) => ({
      id: b.id,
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
  } catch (error) {
    if (opts?.strict) throw error;
    return []; // 会话过期/网络异常：空列表兜底（getMyReports 同款）
  }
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
  try {
    await pb()
      .collection("user_blocks")
      .getFirstListItem<Row>(`blockerId=${q(me)} && blockedId=${q(peerId)}`, { requestKey: rk() });
    return true;
  } catch {
    return false;
  }
}
