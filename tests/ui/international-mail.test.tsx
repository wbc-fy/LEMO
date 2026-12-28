// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getConversations, getMessages, getUnreadCount, hideMessage, markMessagesRead, sendMessage,
  subscribeInbox, subscribeMessages, type MessageEvent,
} from "@/lib/api/messages";
import { getMyReportsStrict, submitReport } from "@/lib/api/reports";
import { mergeBlocks, watchInbox } from "@/lib/edition/mail";

const api = vi.hoisted(() => ({
  owner: "domesticOwner01", me: "A".repeat(32), peer: "B".repeat(32), other: "domesticOther01",
  call: vi.fn(), resolve: vi.fn(), pb: vi.fn(),
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true, domesticEdition: false,
}));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: () => api.owner, pb: api.pb }));
vi.mock("@/lib/api/core", () => ({
  remoteBoot: async () => true, mapUserRow: (row: unknown) => row,
  listRows: async () => [], q: JSON.stringify, currentOwnerId: () => api.owner,
  listRowsByIds: async (_name: string, ids: string[]) => ids.map(id => ({ id, name: "木工" })),
}));
vi.mock("@/lib/edition/session", () => ({
  communitySubject: () => api.me, internationalCall: api.call, resolvePeople: api.resolve,
}));

const message = (id: number) => ({
  id, sender: api.peer, recipient: api.me, body: "分享经验", created: 1800000000000 + id, read: false,
});
const page = (ids: number[], hasMore = false) => ({ items: ids.map(message), hasMore, unread: ids.length });

beforeEach(() => {
  vi.useFakeTimers();
  api.owner = "domesticOwner01";
  api.call.mockReset();
  api.pb.mockReset();
  api.resolve.mockReset().mockImplementation(async (_ids, direction) =>
    direction === "toCommunity" ? { [api.other]: api.peer } : { [api.peer]: api.other });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it("会话按原账号展示，游标、发送和已读操作只向国际站传社区号或消息编号", async () => {
  api.call.mockResolvedValueOnce({ items: [{ ...message(18), unread: 4 }], unread: 7, hasMore: true })
    .mockResolvedValueOnce(page([15, 13])).mockResolvedValueOnce({ id: 19, created: message(19).created })
    .mockResolvedValueOnce({ ok: true, marked: 4 }).mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ...page([]), unread: 3 });
  const inbox = await getConversations(api.owner);
  expect(inbox.items[0]).toMatchObject({ peerId: api.other, peer: { name: "木工" }, unread: 4, lastMessageId: "18" });
  const chat = await getMessages(api.other, api.owner, { created: "", id: "18" });
  expect(chat.items[0]).toMatchObject({ senderId: api.other, recipientId: api.owner, text: "分享经验" });
  const sent = await sendMessage(api.other, " 收到 ", "client-message-123");
  expect(sent).toMatchObject({ id: "19", senderId: api.owner, recipientId: api.other, text: "收到" });
  expect(await markMessagesRead(api.other)).toBe(4);
  await hideMessage("19");
  expect(await getUnreadCount()).toBe(3);
  expect(api.call.mock.calls).toEqual([
    ["/v1/mail", { peer: "", before: "" }], ["/v1/mail", { peer: api.peer, before: "18" }],
    ["/v1/messages", { recipient: api.peer, body: "收到", clientToken: "client-message-123" }],
    ["/v1/mail/read", { peer: api.peer }], ["/v1/mail/hide", { id: 19 }],
    ["/v1/mail", { peer: "", before: "" }],
  ]);
  expect(api.pb).not.toHaveBeenCalled();
});

it("联系人未授权、映射中途切号、国际接口失败均不回退为国内发送", async () => {
  api.resolve.mockResolvedValueOnce({});
  await expect(sendMessage(api.other, "私信", "token")).rejects.toThrow("无法联系");
  api.call.mockRejectedValueOnce(new Error("网络中断"));
  await expect(sendMessage(api.other, "私信", "token")).rejects.toThrow("网络中断");
  api.resolve.mockImplementationOnce(async () => {
    api.owner = "switchedOwner01";
    return { [api.other]: api.peer };
  });
  await expect(sendMessage(api.other, "私信", "token")).rejects.toThrow("登录状态");
  expect(api.call).toHaveBeenCalledTimes(1);
  expect(api.pb).not.toHaveBeenCalled();
});

it("一次补拉跨多页，后续识别隐藏，离开聊天后停止请求", async () => {
  api.call.mockResolvedValueOnce(page([12, 11], true)).mockResolvedValueOnce(page([10, 9]))
    .mockResolvedValueOnce(page([13, 11, 10, 9]));
  const events: MessageEvent[] = [];
  const stop = await subscribeMessages(api.other, api.owner, e => events.push(e), vi.fn(), { created: "", id: "9" });
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(api.call).toHaveBeenNthCalledWith(2, "/v1/mail", { peer: api.peer, before: "11" });
    expect(events.map(e => e.action === "new" && e.message.id).sort()).toEqual(["10", "11", "12"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toContainEqual({ action: "hidden", id: "12" });
    expect(events.at(-1)).toMatchObject({ action: "new", message: { id: "13" } });
  } finally {
    stop?.();
  }
  await vi.advanceTimersByTimeAsync(6000);
  expect(api.call).toHaveBeenCalledTimes(3);
});

it("同一账号的红点、列表与前台提醒共享轮询，已有未读不弹提醒", async () => {
  const alert = vi.fn(), count = vi.fn(), list = vi.fn();
  api.call.mockResolvedValueOnce(page([11])).mockResolvedValueOnce(page([12, 11]));
  const stops = [watchInbox(api.owner, "alert", alert), await subscribeInbox(count),
    await subscribeInbox(list, { includeSent: true })];
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(alert).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(12000);
    expect(api.call).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalled();
    expect(list).toHaveBeenCalled();
  } finally {
    for (const stop of stops) stop?.();
  }
});

it("两版黑名单合并去重，国际私信和评论的举报不写入国内", async () => {
  api.call.mockResolvedValueOnce({ blocked: [api.peer] }).mockResolvedValue({ ok: true });
  const local = { id: "ban", blockerId: api.owner, blockedId: api.other, user: null };
  expect(await mergeBlocks(api.owner, [local])).toEqual([local]);
  await submitReport({ targetKind: "message", targetId: "19", reason: "ad", detail: "反复推广" });
  await submitReport({ targetKind: "comment", targetId: "net_22", postId: "localNote", reason: "other" });
  expect(api.call).toHaveBeenCalledWith("/v1/report", { kind: "message", target: 19, body: "垃圾广告\n反复推广" });
  expect(api.call).toHaveBeenCalledWith("/v1/report", { kind: "comment", target: 22, body: "其他" });
  api.call.mockResolvedValueOnce({ items: [
    { id: 31, kind: "message", target: 19, body: "垃圾广告\n反复推广", created: message(11).created, resolved: true },
  ] });
  const history = await getMyReportsStrict();
  expect(history[0]).toMatchObject({ id: "net_31", reporterId: api.owner, reason: "ad", detail: "反复推广", status: "resolved" });
  expect(history[0].contextHref).toBeUndefined();
  expect(api.pb).not.toHaveBeenCalled();
});
