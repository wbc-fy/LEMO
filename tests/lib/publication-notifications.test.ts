// @vitest-environment happy-dom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotificationsLoader from "@/features/notifications/NotificationsLoader";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearIdentity, connectAccount, loadSession } from "@/lib/edition/session";
import { getNewNotifCount, getNotifications, isUnread, markPublicationSeen, refreshNotificationTarget } from "@/lib/api/notifications";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/copyright/CaseBadge", () => ({ default: () => null }));
vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => ({ ready: true, isRemote: true }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/lib/isolatedRealtime", () => ({
  createIsolatedRealtime: () => ({
    client: { collection: () => ({ subscribe: vi.fn() }), realtime: { subscribe: vi.fn() } },
    stop: vi.fn(),
  }),
}));

const mock = vi.hoisted(() => ({
  owner: "local", fetch: vi.fn(), legacy: vi.fn(), target: vi.fn(), write: vi.fn(),
}));
vi.mock("@/lib/config", async original => ({
  ...await original<typeof import("@/lib/config")>(), internationalEdition: true,
  apiConfig: { pbUrl: "http://127.0.0.1:18713" },
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({
    authStore: { save: vi.fn(), clear: vi.fn(), onChange: () => () => {} }, send: mock.write,
    collection: () => ({ getList: mock.legacy }),
  }),
  sessionUserId: () => mock.owner,
}));
vi.mock("@/lib/api/core", () => ({
  remoteBoot: async () => true, rk: () => null, q: JSON.stringify, listRows: mock.target,
  withId: (row: { legacyId: string }) => ({ ...row, id: row.legacyId }),
}));

const subject = "a".repeat(32), revision = "c".repeat(32);
const post = "pub_" + "d".repeat(32);
const session = { subject, revision, admin: false, publicationRead: true, publicationDiscussion: true, publicationNotifications: true };
const created = "2026-12-01 00:00:00.000Z";
const old = { id: "record", legacyId: "old", kind: "comment", text: "旧评论", created, time: created, postId: "old-post" };
const item = { event: 42, created: Date.parse(created) + 1000, post, title: "模型", reply: true };
const receipt = { items: [item], unread: 1, read: 0, more: false };
const reply = (data: object) => mock.fetch.mockResolvedValueOnce(Response.json(data));

beforeEach(async () => {
  mock.owner = "local";
  vi.stubGlobal("fetch", mock.fetch);
  vi.stubGlobal("location", { origin: "http://localhost:13713" });
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "http://localhost:13713");
  reply(session);
  reply({ webCode: "a".repeat(48) });
  reply({ subject, token: "lweb_test", record: { id: mock.owner } });
  await connectAccount(await loadSession(), () => true);
  mock.fetch.mockClear();
  mock.legacy.mockResolvedValue({ items: [old], totalItems: 2 });
  mock.target.mockResolvedValue([{ legacyId: "old-post", title: "旧帖" }]);
});
afterEach(() => {
  cleanup();
  clearIdentity();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(mock.write).not.toHaveBeenCalled();
  expect(JSON.stringify([mock.target.mock.calls, mock.legacy.mock.calls])).not.toContain(post);
  vi.resetAllMocks();
});

it("合并旧通知与国际评论，红点相加，跳转重查，独立已读不写原站", async () => {
  reply(receipt);
  const page = await getNotifications("local");
  expect(page.items.map(row => row.id)).toEqual(["publication:42", "old"]);
  expect(page.latest).toBe(created);
  const [local, legacy] = page.items;
  expect(isUnread(local, "2099", page)).toBe(true);
  expect(isUnread(legacy, created, page)).toBe(false);
  expect(legacy.target?.href).toBe("/posts/old-post#lm-comments");
  reply(receipt);
  expect((await refreshNotificationTarget(local, "local"))?.href).toBe("/posts/" + post + "#lm-comments");
  reply({ ...receipt, items: [] });
  expect(await refreshNotificationTarget(local, "local")).toBeNull();
  reply(receipt);
  expect(await getNewNotifCount()).toBe(3);
  reply({ read: 42 });
  expect(await markPublicationSeen(page.publication!.scope, 42)).toBe(42);
  expect(mock.fetch).toHaveBeenLastCalledWith("/v1/publication-notifications", expect.objectContaining({
    body: JSON.stringify({ before: 0, event: 0, through: 42 }), mode: "same-origin",
    headers: expect.objectContaining({ "X-Lemo-Subject": subject, "X-Lemo-Revision": revision }),
  }));
});

it("国际事件占满首页时旧行不丢，翻页使用原记录编号", async () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ ...item, event: 42 - i }));
  reply({ ...receipt, items });
  const first = await getNotifications("local");
  expect(first.items).toHaveLength(30);
  expect((await getNotifications("local", first.next!)).items.map(row => row.id)).toEqual(["old"]);
  reply({ ...receipt, items: [...items.slice(0, 29), { ...items[29], created: item.created - 2000 }] });
  mock.legacy.mockResolvedValueOnce({ items: [old, { ...old, id: "second", legacyId: "other" }] });
  const mixed = await getNotifications("local");
  expect(mixed.next).toMatchObject({ legacy: { recordId: "record" }, publication: 14 });
  expect(mixed.items.at(-1)?.id).toBe("old");
});

it("旧服务没有通知能力仍能看旧通知，换票使旧目标和在途响应失效", async () => {
  reply(receipt);
  const page = await getNotifications("local");
  let resolve!: (res: Response) => void;
  mock.fetch.mockImplementationOnce(() => new Promise<Response>(done => { resolve = done; }));
  const pending = getNotifications("local");
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  reply({ ...session, publicationNotifications: undefined });
  await loadSession();
  resolve(Response.json(receipt));
  await expect(pending).rejects.toThrow();
  expect(await refreshNotificationTarget(page.items[0], "local")).toBeNull();
  await expect(markPublicationSeen(page.publication!.scope, 42)).rejects.toThrow();
  expect((await getNotifications("local")).items.map(row => row.id)).toEqual(["old"]);
});

it("拒收私稿、伪造跳转和越界事件", async () => {
  for (const bad of [{ post: "intl_post_x" }, { href: "//example.test" }, { event: -1 }]) {
    reply({ ...receipt, items: [{ ...item, ...bad }] });
    await expect(getNotifications("local")).rejects.toThrow();
  }
});

it("现有消息中心只推进未读来源，切号立即清掉旧标题", async () => {
  mock.legacy.mockResolvedValue({ items: [{ ...old, notifReadAt: created }] });
  reply(receipt);
  const view = render(createElement(NotificationsLoader));
  expect(await screen.findByText("有人回复了你的评论")).toBeTruthy();
  expect(screen.getByText("旧评论")).toBeTruthy();
  expect(screen.getByText("1 条未读")).toBeTruthy();
  reply({ read: 42 });
  const button = screen.getByRole("button", { name: "全部已读" }) as HTMLButtonElement;
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByText("1 条未读")).toBeNull());
  expect(button.disabled).toBe(true);
  mock.owner = "other";
  mock.legacy.mockResolvedValue({ items: [] });
  view.rerender(createElement(NotificationsLoader));
  expect(screen.queryByText("有人回复了你的评论")).toBeNull();
  expect(await screen.findByText("暂时没有通知")).toBeTruthy();
});
