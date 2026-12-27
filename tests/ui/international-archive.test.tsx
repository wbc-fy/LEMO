// @vitest-environment happy-dom
import { createElement, type ComponentType } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MessagesHub from "@/features/messages/MessagesHub";
import DMButton from "@/features/profile/DMButton";
import { readArchive } from "@/lib/edition/archive";

const api = vi.hoisted(() => ({
  owner: "owner", token: "lweb_first", listeners: new Set<() => void>(),
  domestic: false, unsupported: vi.fn(), messages: vi.fn(),
  send: vi.fn(), people: vi.fn(), resolve: vi.fn(), international: vi.fn(), push: vi.fn(), show: vi.fn(),
}));
vi.mock("@/lib/config", () => ({
  get domesticEdition() { return api.domestic; },
  get internationalEdition() { return !api.domestic; },
  featureFlags: { get privateMessages() { return !api.domestic; } },
}));
vi.mock("@/features/mascot/unsupported", () => ({ showUnsupported: api.unsupported }));
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({ user: null, isLoggedIn: false, isRemote: true, ready: true }),
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => api.owner,
  pb: () => ({
    send: api.send,
    authStore: {
      token: api.token,
      onChange(notify: () => void) {
        api.listeners.add(notify);
        return () => { api.listeners.delete(notify); };
      },
    },
  }),
}));
vi.mock("@/lib/api/core", () => ({ listRowsByIds: api.people }));
vi.mock("@/lib/edition/session", () => ({ resolvePeople: api.resolve, internationalCall: api.international }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: api.show }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("@/features/messages/MessagesLoader", () => ({ default: () => { api.messages(); return null; } }));
vi.mock("@/features/notifications/NotificationsLoader", () => ({ default: () => null }));
vi.mock("next/dynamic", async () => {
  const { createElement, lazy, Suspense } = await import("react");
  return { default: (load: () => Promise<{ default: ComponentType<object> }>) => {
    const Component = lazy(load);
    return (props: object) => createElement(Suspense, { fallback: null }, createElement(Component, props));
  } };
});

const first = {
  id: "letter1", senderId: "owner", recipientId: "other", text: "<b>原私信</b>", created: "2026-01-15 09:15:42.234Z",
};
const select = async (name: string) => fireEvent.mouseDown(await screen.findByRole("tab", { name }), { button: 0, ctrlKey: false });

beforeEach(() => {
  vi.resetAllMocks();
  api.domestic = false;
  api.owner = "owner";
  api.token = "lweb_first";
  api.people.mockResolvedValue([{ id: "other", name: "模型玩家" }]);
  window.history.replaceState({}, "", "/messages?tab=archive");
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

it("私信入口保留，按下滑出不提示，确认点击后只让小乐提示且保持通知页", () => {
  api.domestic = true;
  window.history.replaceState({}, "", "/messages");
  render(createElement(MessagesHub));
  render(createElement(DMButton, { profileUserId: "other" }));
  const tab = screen.getByRole("tab", { name: "私信" });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.pointerCancel(tab);
  expect(api.unsupported).not.toHaveBeenCalled();
  fireEvent.click(tab);
  expect(api.unsupported).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("tab", { name: "通知" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByRole("tab", { name: "历史私信" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "私信" }));
  expect(api.unsupported).toHaveBeenCalledTimes(2);
  expect(api.messages).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
  expect(api.push).not.toHaveBeenCalled();
});

it("私信深链只提示一次，清除参数后再次进入仍停留在通知页", () => {
  api.domestic = true;
  window.history.replaceState({}, "", "/messages?tab=messages");
  render(createElement(MessagesHub)).unmount();
  expect(window.location.search).toBe("");
  render(createElement(MessagesHub));
  expect(api.unsupported).toHaveBeenCalledTimes(1);
  expect(api.messages).not.toHaveBeenCalled();
  expect(api.push).not.toHaveBeenCalled();
});

it("历史私信只在主动选择后读取，切换标签保留列表，加载更多使用原行时间与编号", async () => {
  api.send.mockResolvedValueOnce({ items: [first], hasMore: true })
    .mockResolvedValueOnce({ items: [{ ...first, id: "letter0", text: "更早的私信" }], hasMore: false });
  render(createElement(MessagesHub));
  await select("通知");
  expect(api.send).not.toHaveBeenCalled();
  await select("历史私信");
  await screen.findByText(first.text);
  expect(api.send).toHaveBeenCalledWith("/api/lemo/international/history", expect.objectContaining({
    method: "GET", cache: "no-store",
  }));
  expect(api.send.mock.calls[0][1].query).toBeUndefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  await select("私信");
  await select("历史私信");
  expect(api.send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "加载更早的私信" }));
  await screen.findByText("更早的私信");
  expect(api.send.mock.calls[1][1].query).toEqual({ before: first.id, time: first.created });
  expect(api.international).not.toHaveBeenCalled();
  expect(api.resolve).not.toHaveBeenCalled();
});

it("仅点击联系后才映射，未开通时留在原页，跳转只携带社区号", async () => {
  const subject = "C".repeat(32);
  api.send.mockResolvedValue({ items: [first], hasMore: false });
  api.resolve.mockResolvedValueOnce({}).mockResolvedValueOnce({ other: subject });
  render(createElement(MessagesHub));
  await select("历史私信");
  const button = await screen.findByRole("button", { name: "联系对方" });
  fireEvent.click(button);
  await waitFor(() => expect(api.show).toHaveBeenCalledWith(expect.stringContaining("暂未开通"), "info"));
  expect(api.push).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(api.push).toHaveBeenCalledWith("/messages/" + subject));
  expect(api.resolve).toHaveBeenCalledWith(["other"], "toCommunity");
  expect(api.international).not.toHaveBeenCalled();
});

it("换号时移除已显示内容，原账号的迟到记录不得继续取资料", async () => {
  api.send.mockResolvedValueOnce({ items: [first], hasMore: false });
  render(createElement(MessagesHub));
  await select("历史私信");
  await screen.findByText(first.text);
  api.send.mockImplementationOnce(async () => {
    api.token = "lweb_second";
    return { items: [first], hasMore: false };
  });
  await expect(readArchive("owner", new AbortController().signal)).rejects.toThrow("登录状态");
  expect(api.people).toHaveBeenCalledTimes(1);
  act(() => {
    api.owner = "another";
    api.listeners.forEach(notify => notify());
  });
  expect(screen.queryByText(first.text)).toBeNull();
  expect(api.send).toHaveBeenCalledTimes(2);
});
