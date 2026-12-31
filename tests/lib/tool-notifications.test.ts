import { beforeEach, expect, it, vi } from "vitest";
import {
  getNewNotifCount, getNotificationHref, getNotifications, markNotifsSeen,
  refreshNotificationTarget, subscribeNotifications,
} from "@/lib/api/notifications";

const api = vi.hoisted(() => ({
  me: "alice", list: vi.fn(), read: vi.fn(), targets: vi.fn(), mark: vi.fn(), subscribe: vi.fn(),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ toolsOnly: true, sharedAccount: false }));
vi.mock("@/lib/api/core/site-refresh", () => ({}));
vi.mock("@/lib/api/core", async () => ({
  ...await import("@lemo/api-client/records"), remoteBoot: async () => true, listRows: api.targets,
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => api.me,
  pb: () => ({
    send: api.mark,
    collection: (name: string) => ({ getList: name === "notifications" ? api.list : api.read }),
  }),
}));
vi.mock("@/lib/isolatedRealtime", () => ({
  createIsolatedRealtime: () => ({
    client: {
      collection: (name: string) => ({ subscribe: name === "notifications" ? api.subscribe : vi.fn() }),
      realtime: { subscribe: vi.fn() },
    },
    stop: vi.fn(),
  }),
}));

const created = "2026-12-10 12:00:00.000Z";
const system = {
  kind: "system", id: "internal", legacyId: "review", postId: "old-post",
  text: "审核结果已更新", created, time: created, actorName: "旧署名",
};
const filter = 'ownerId="alice" && kind="system"';

beforeEach(() => {
  vi.resetAllMocks();
  api.me = "alice";
  api.targets.mockRejectedValue(new Error("工具站拒绝社区读取"));
});

it("旧评论混入时只返回系统消息，审核通知也不反查帖子或生成入口", async () => {
  api.list.mockResolvedValueOnce({ items: [
    { ...system, kind: "comment", created: "2026-12-11 00:00:00.000Z", text: "旧评论" },
    system, { ...system, kind: "follow", text: "旧关注" },
  ] });
  const page = await getNotifications("alice");
  expect(api.list).toHaveBeenCalledWith(1, 31, expect.objectContaining({
    filter, fields: "id,legacyId,kind,text,time,created",
  }));
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({ id: "review", text: system.text });
  expect(page.items[0].postId).toBeUndefined();
  expect(page.items[0].actorName).toBeUndefined();
  expect(page.latest).toBe(created);
  expect(getNotificationHref({ ...page.items[0], postId: "post" })).toBeUndefined();
  expect(await refreshNotificationTarget({ ...page.items[0], postId: "post" }, "alice")).toBeNull();
  expect(api.targets).not.toHaveBeenCalled();
  api.mark.mockResolvedValue({ readAt: created });
  expect(await markNotifsSeen("alice", page.latest)).toBe(created);
  expect(api.mark).toHaveBeenCalledWith("/api/lemo/notifications/read", expect.objectContaining({ body: { through: created } }));
});

it("分页、未读计数和实时订阅共享过滤条件，翻页保留同毫秒记录边界", async () => {
  const rows = Array.from({ length: 31 }, (_, i) => ({
    ...system, id: "item" + (99 - i), legacyId: "event" + i,
  }));
  api.list.mockResolvedValueOnce({ items: rows }).mockResolvedValueOnce({ items: rows.slice(30) });
  const first = await getNotifications("alice");
  expect(first.items).toHaveLength(30);
  const last = await getNotifications("alice", first.next!);
  expect(last.items.map(item => item.id)).toEqual(["event30"]);
  expect(api.list.mock.calls[1][2].filter).toContain(filter);
  expect(api.list.mock.calls[1][2].filter).toContain('id<"item70"');
  api.list.mockResolvedValueOnce({ totalItems: 2 });
  api.read.mockResolvedValueOnce({ items: [{ notifReadAt: created }] });
  expect(await getNewNotifCount()).toBe(2);
  expect(api.list.mock.calls[2][2].filter).toBe(filter + ' && created>"' + created + '"');
  const stop = await subscribeNotifications(vi.fn());
  expect(api.subscribe).toHaveBeenCalledWith("*", expect.any(Function), expect.objectContaining({ filter }));
  stop();
});

it("换号后不展示旧消息，也不推进前一位用户的已读位置", async () => {
  api.list.mockImplementationOnce(async () => { api.me = "bob"; return { items: [system] }; });
  await expect(getNotifications("alice")).rejects.toThrow("登录已失效");
  await expect(markNotifsSeen("alice", created)).rejects.toThrow("登录已失效");
  expect(api.mark).not.toHaveBeenCalled();
});
