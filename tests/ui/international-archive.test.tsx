// @vitest-environment happy-dom
import { createElement, type ComponentType } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MessagesHub from "@/features/messages/MessagesHub";
import DMButton from "@/features/profile/DMButton";

const api = vi.hoisted(() => ({
  owner: "owner", token: "lweb_first", listeners: new Set<() => void>(),
  domestic: false, unsupported: vi.fn(), messages: vi.fn(),
  send: vi.fn(), people: vi.fn(), push: vi.fn(), show: vi.fn(),
}));
vi.mock("@/lib/config", () => ({
  get domesticEdition() { return api.domestic; },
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
