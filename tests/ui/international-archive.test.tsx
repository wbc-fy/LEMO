// @vitest-environment happy-dom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MessagesHub from "@/features/messages/MessagesHub";
import { readArchive } from "@/lib/edition/archive";

const api = vi.hoisted(() => ({
  owner: "owner", token: "lweb_first", listeners: new Set<() => void>(),
  send: vi.fn(), people: vi.fn(), resolve: vi.fn(), international: vi.fn(), push: vi.fn(), show: vi.fn(),
}));
vi.mock("@/lib/config", () => ({ internationalEdition: true, featureFlags: { privateMessages: true } }));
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
vi.mock("@/features/messages/MessagesLoader", () => ({ default: () => null }));
vi.mock("@/features/notifications/NotificationsLoader", () => ({ default: () => null }));
vi.mock("@/components/ui/Tabs", async () => import("@/components/ui/TabsPanels"));
vi.mock("next/dynamic", async () => {
  const archive = (await import("@/features/messages/Archive")).default;
  return { default: () => archive };
});

const first = {
  id: "letter1", senderId: "owner", recipientId: "other", text: "<b>原私信</b>", created: "2026-01-15 09:15:42.234Z",
};
const select = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "owner";
  api.token = "lweb_first";
  api.people.mockResolvedValue([{ id: "other", name: "模型玩家" }]);
  window.history.replaceState({}, "", "/messages?tab=archive");
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

it("历史私信只在主动选择后读取，切换标签保留列表，加载更多使用原行时间与编号", async () => {
  api.send.mockResolvedValueOnce({ items: [first], hasMore: true })
    .mockResolvedValueOnce({ items: [{ ...first, id: "letter0", text: "更早的私信" }], hasMore: false });
  render(createElement(MessagesHub));
  select("通知");
  expect(api.send).not.toHaveBeenCalled();
  select("历史私信");
  await screen.findByText(first.text);
  expect(api.send).toHaveBeenCalledWith("/api/lemo/international/history", expect.objectContaining({
    method: "GET", cache: "no-store",
  }));
  expect(api.send.mock.calls[0][1].query).toBeUndefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  select("私信");
  select("历史私信");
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
  select("历史私信");
  const button = await screen.findByRole("button", { name: "在国际版联系" });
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
  select("历史私信");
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
