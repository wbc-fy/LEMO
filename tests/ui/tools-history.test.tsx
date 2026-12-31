// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { communityPage } from "@lemo/auth/navigation";
import DraftsPage from "@/app/me/drafts/page";
import MyPartsPage from "@/app/me/parts/page";

const api = vi.hoisted(() => ({
  owner: "a", admin: false, tools: true,
  parts: vi.fn(), removePart: vi.fn(), patch: vi.fn(), confirm: vi.fn(), toast: vi.fn(),
  posts: vi.fn(), clear: vi.fn(), read: vi.fn(),
}));
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({ ready: true, isLoggedIn: true, user: { id: api.owner, isAdmin: api.admin } }),
}));
vi.mock("@/lib/api/core/site-routing", () => ({ get toolsOnly() { return api.tools; } }));
vi.mock("@/lib/pocketbase", () => ({ persistedUserId: () => api.owner, sessionUserId: () => api.owner }));
vi.mock("@/lib/api/modparts", () => ({
  loadMyModParts: api.parts, loadJobSummaries: async () => [], deleteModPart: api.removePart, setModPartStatus: api.patch,
}));
vi.mock("@/lib/api/posts", () => ({
  loadMyPosts: api.posts, readPostDraft: api.read, clearPostDraft: api.clear, postDraftOwnerId: () => api.owner,
}));
vi.mock("@/features/copyright/Declaration", () => ({ blankRights: {} }));
vi.mock("@/features/publish/PublicationPreview", () => ({ PublicationPreview: () => null }));
vi.mock("@/features/modparts/ModPartCard", () => ({ modPartCover: () => null }));
vi.mock("@/lib/phoneGate", () => ({ canPublish: vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: api.toast }) }));
vi.mock("@/components/ui/Cover", () => ({ default: () => null }));
vi.mock("@/components/ui/TopBar", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/ui/useBackLayer", () => ({ useBackLayer: vi.fn() }));
vi.mock("@/components/ui/ActionDialog", () => ({ confirmAction: api.confirm }));
vi.mock("@/components/ui/Sheet", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "a";
  api.tools = true;
  api.admin = false;
  api.parts.mockResolvedValue({ ok: true, data: [
    { id: "p", authorId: "a", title: "旧作品", status: "published", effectPhotos: [] },
    { id: "d", authorId: "a", title: "旧草稿", status: "draft", effectPhotos: ["cover"] },
  ] });
  api.read.mockReturnValue({ title: "本机资料", content: "仅供本人备份" });
  api.confirm.mockResolvedValue(true);
  api.removePart.mockResolvedValue({ ok: true });
});

afterEach(cleanup);

it("本机草稿只读可删除，不开启社区、发帖或云端草稿，确认时重新核对身份", async () => {
  expect(communityPage("/me/drafts")).toBe(false);
  for (const path of ["/me/posts", "/me/drafts/other", "/messages", "/messages/peer", "/posts/a"])
    expect(communityPage(path)).toBe(true);
  const { container } = render(<DraftsPage />);
  expect(await screen.findByText("仅供本人备份")).toBeTruthy();
  expect(container.querySelector('a[href^="/publish"]')).toBeNull();
  expect(api.posts).not.toHaveBeenCalled();
  expect(api.parts).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("删除"));
  api.owner = "b";
  fireEvent.click(screen.getByText("确认删除"));
  await waitFor(() => expect(api.toast).toHaveBeenCalledWith(expect.stringContaining("账号已切换"), "error"));
  expect(api.clear).not.toHaveBeenCalled();
});

it("普通账号能删除本人的历史改件，不能新发、补传、撤回或上架", async () => {
  const { container } = render(<MyPartsPage />);
  await screen.findByText("旧作品");
  expect(api.parts).toHaveBeenCalledWith({ all: true });
  expect(container.querySelector('a[href^="/publish"]')).toBeNull();
  expect(screen.queryByText("撤回为草稿")).toBeNull();
  expect(screen.getByText("提交申请 ›").getAttribute("href")).toBe("/me/privacy/rights");
  fireEvent.click(screen.getByLabelText("更多操作：旧作品"));
  fireEvent.click(screen.getAllByText("删除作品")[0]);
  await waitFor(() => expect(api.removePart).toHaveBeenCalledExactlyOnceWith("p"));
  expect(api.patch).not.toHaveBeenCalled();
});

it("删除确认期间换号，不使用新账号发出旧请求", async () => {
  api.confirm.mockImplementation(async () => { api.owner = "b"; return true; });
  render(<MyPartsPage />);
  await screen.findByText("旧作品");
  fireEvent.click(screen.getAllByText("删除作品")[0]);
  await waitFor(() => expect(api.toast).toHaveBeenCalledWith(expect.stringContaining("账号已变化"), "error"));
  expect(api.removePart).not.toHaveBeenCalled();
});

it.each([[true, true], [false, false]])("工具管理员及完整原站继续使用原有改件管理，工具站 %s 管理员 %s", async (tools, admin) => {
  api.tools = tools;
  api.admin = admin;
  render(<MyPartsPage />);
  await screen.findByText("旧作品");
  expect(screen.getByText("撤回为草稿")).toBeTruthy();
  expect(screen.getByText("确认授权并上架")).toBeTruthy();
  expect(screen.getByText("新建作品").getAttribute("href")).toBe("/publish/mod-part");
});
