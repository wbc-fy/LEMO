import type PocketBase from "pocketbase";
import type { ConversationCard, MessagesPage, PrivateMessageRow, User } from "@lemo/api-client/domain";
import type { Row } from "@lemo/api-client/records";

/* ---------- 会话列表 ---------- */

export interface ConversationCursor {
  time: string;
  id: string;
}

/** B5 补拉游标（created,id 稳定序） */
export interface MsgCursor {
  created: string;
  id: string;
}

interface ArchivedMail {
  conversations(owner: string, id?: string): Promise<{ items: ConversationCard[]; hasMore: boolean }>;
  messages(owner: string, peer: string, id?: string): Promise<MessagesPage>;
  send(owner: string, recipient: string, text: string, token: string): Promise<PrivateMessageRow>;
  markRead(owner: string, peer: string): Promise<number>;
  hide(owner: string, id: string): Promise<void>;
  unread(owner: string): Promise<number>;
}

export function createMessages({
  pb, pbUrl, persistedToken, remoteBoot, sharedAccount, domesticEdition, internationalEdition, internationalMail,
  sessionUserId, q, rk, parseMessage, parseMessages, mapUserRow, requirePhone,
}: {
  pb(): PocketBase;
  pbUrl(): string;
  persistedToken(): string | null;
  remoteBoot(): Promise<boolean>;
  sharedAccount(): boolean;
  domesticEdition(): boolean;
  internationalEdition(): boolean;
  internationalMail(): Promise<ArchivedMail>;
  sessionUserId(): string | null;
  q(value: string): string;
  rk(): string;
  parseMessage(row: Row): PrivateMessageRow | null;
  parseMessages(rows: Row[]): PrivateMessageRow[];
  mapUserRow(row: Row): User;
  requirePhone(): Promise<unknown>;
}) {
  async function getConversations(ownerId: string, before?: ConversationCursor) {
    if (!(await remoteBoot()) || sessionUserId() !== ownerId) throw new Error("暂时无法读取私信");
    if (internationalEdition()) return (await internationalMail()).conversations(ownerId, before?.id);
    const client = pb();
    const { items, hasMore } = await client.send<{
      items: (Omit<ConversationCard, "peer"> & { peer: Row | null })[];
      hasMore: boolean;
    }>("/api/lemo/messages/conversations", {
      query: before,
      headers: { Authorization: client.authStore.token },
      requestKey: rk(),
    });
    if (sessionUserId() !== ownerId) throw new Error("登录状态已变化");
    return { items: items.map((row) => ({ ...row, peer: row.peer ? mapUserRow(row.peer) : null })), hasMore };
  }

  /* ---------- 单会话消息流 ---------- */

  /** 游标固定在已加载历史的最早一条。新消息到达时不会移动翻页边界。 */
  async function getMessages(peerId: string, ownerId: string, before?: MsgCursor): Promise<MessagesPage> {
    if (!(await remoteBoot())) throw new Error("聊天记录暂时无法连接");
    if (sessionUserId() !== ownerId) throw new Error("登录已失效，请重新登录");
    if (internationalEdition()) return (await internationalMail()).messages(ownerId, peerId, before?.id);
    const visible = `((senderId=${q(ownerId)} && recipientId=${q(peerId)} && deletedForSender=false)`
      + ` || (recipientId=${q(ownerId)} && senderId=${q(peerId)} && deletedForRecipient=false))`;
    const filter = before
      ? `${visible} && (created < ${q(before.created)} || (created = ${q(before.created)} && id < ${q(before.id)}))`
      : visible;
    const res = await pb().collection("private_messages").getList<Row>(1, 51, {
      filter,
      sort: "-created,-id",
      skipTotal: true,
      requestKey: rk(),
    });
    if (sessionUserId() !== ownerId) throw new Error("登录状态已变化");
    return { items: parseMessages(res.items.slice(0, 50)), hasMore: res.items.length > 50 };
  }
  /** 对端公开资料（ChatPane 头部：名字 Link /u/[handle] + 头像）；查无/失败 null（回落 id 展示）
   *
   *  对端 id 只有一副面孔：`users` 集合**没有 legacyId 字段**（2026-10-23 探针实证：按
   *  `legacyId=` 过滤直接 400），所以这里的入参恒为 PB 行 id，`getOne` 是正确读法。
   *  本地演示会出现「查无此人 → 回落成无名的会话头」，那是 **mock 垫底身份**（喵匠 u5 等
   *  只存在于 `src/lib/mock`，DB 里没有行）的正常降级，不是缺陷；生产里能打开的主页都对应
   *  真实账号，头部正常解析。 */
  async function getPeerProfile(peerId: string): Promise<User | null> {
    if (!(await remoteBoot()) || !peerId) return null;
    if (internationalEdition() && peerId.length === 32) return null;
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
  function newMessageToken(): string {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    } catch { /* 落回落 */ }
    return `m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  async function sendMessage(recipientId: string, text: string, clientToken?: string): Promise<PrivateMessageRow> {
    if (domesticEdition()) throw new Error("此功能目前还不被支持");
    const owner = internationalEdition() || sharedAccount() ? sessionUserId() : null;
    if (!(await remoteBoot())) throw new Error("离线模式无法发送私信，请检查网络后重试");
    const me = sessionUserId();
    if (!me) throw new Error("请先登录后再发送私信");
    if (sharedAccount() && me !== owner) throw Error("登录状态已变化");
    const t = text.trim();
    if (!t) throw new Error("消息内容不能为空");
    if (!recipientId) throw new Error("缺少接收方，请刷新页面后重试");
    if (internationalEdition()) {
      if (me !== owner) throw new Error("登录状态已变化，请重新操作");
      return (await internationalMail()).send(me, recipientId, t, clientToken ?? newMessageToken());
    }
    const token = pb().authStore.token || persistedToken();
    if (!token) throw new Error("请先登录后再发送私信");
    await requirePhone();
    if (sharedAccount() && (me !== sessionUserId() || token !== pb().authStore.token)) throw Error("登录状态已变化");
    const res = await fetch(`${pbUrl()}/api/lemo/messages/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      ...(sharedAccount() ? { redirect: "error" as const, credentials: "omit" as const } : {}),
      body: JSON.stringify({ recipientId, text: t, clientToken: clientToken ?? newMessageToken() }),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: Row } | null;
    if (sharedAccount() && (me !== sessionUserId() || token !== pb().authStore.token)) throw Error("登录状态已变化");
    if (!res.ok || !body?.ok) {
      throw Object.assign(new Error(body?.error || "发送失败，请稍后重试"), { status: res.status });
    }
    const parsed = parseMessage(body.message ?? {});
    if (!parsed) throw new Error("发送失败，请稍后重试");
    return parsed;
  }

  /**
   * 把与对端会话中「我收到的」未读全部置已读（read 路由，P-M3 实证 marked=N）。
   * 返回置位数；失败静默 0——红点归零主路径 = Badge 重挂载基线重拉（§3 教义），
   * 本函数只是加速道，失败不打扰用户（无 toast）。
   */
  async function markMessagesRead(peerId: string): Promise<number> {
    const owner = internationalEdition() || sharedAccount() ? sessionUserId() : null;
    if (!(await remoteBoot()) || !sessionUserId() || !peerId) return 0;
    if (sharedAccount() && owner !== sessionUserId()) return 0;
    try {
      if (internationalEdition()) return owner ? await (await internationalMail()).markRead(owner, peerId) : 0;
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
  async function hideMessage(messageId: string): Promise<void> {
    const owner = internationalEdition() || sharedAccount() ? sessionUserId() : null;
    if (!(await remoteBoot())) throw new Error("离线模式无法操作，请检查网络后重试");
    if (!sessionUserId()) throw new Error("请先登录");
    if (sharedAccount() && owner !== sessionUserId()) throw Error("登录状态已变化");
    if (!messageId) throw new Error("缺少消息，请刷新后重试");
    if (internationalEdition()) {
      if (!owner) throw new Error("请先登录");
      return (await internationalMail()).hide(owner, messageId);
    }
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
  async function getUnreadCount(): Promise<number> {
    if (!(await remoteBoot())) return 0;
    const me = sessionUserId();
    if (!me) return 0;
    try {
      if (internationalEdition()) return await (await internationalMail()).unread(me);
      const res = await pb()
        .collection("private_messages")
        .getList(1, 1, {
          filter: `recipientId=${q(me)} && read=false && deletedForRecipient=false`,
          ...(sharedAccount() ? { fields: "id" } : {}),
          requestKey: rk(),
        });
      return res.totalItems;
    } catch {
      return 0;
    }
  }

  return {
    getConversations, getMessages, getPeerProfile, newMessageToken, sendMessage, markMessagesRead,
    hideMessage, getUnreadCount,
  };
}
