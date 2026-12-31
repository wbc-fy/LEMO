// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminLoader from "../../apps/admin/AdminLoader";
import LegacyLoader from "@/features/admin/AdminLoader";
import AdminPage, { metadata } from "@/app/admin/page";
import TagPage, { metadata as tagMetadata } from "@/app/admin/kit-tags/page";

const session = vi.hoisted(() => ({
  id: "first", loggedOut: false, ready: true, check: vi.fn<() => Promise<boolean>>(),
}));
vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => session }));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: () => session.id }));
vi.mock("../../apps/admin/api/overview", () => ({ checkAdmin: session.check }));
vi.mock("@/lib/api/admin/overview", () => ({ checkAdmin: session.check }));
vi.mock("@/features/auth/LoginPrompt", () => ({ default: ({ title }: { title: string }) => title }));
vi.mock("@/components/ui/useBackLayer", () => ({ useBackLayer: () => {} }));
vi.mock("@/components/ui/TopBar", () => ({
  default: ({ backHref, canGoBack }: { backHref: string; canGoBack?: () => boolean }) =>
    <button onClick={canGoBack}>{backHref}</button>,
}));

// 只替换面板的数据消费者，实际运行两个入口的守卫与队列装配。
vi.mock("../../apps/admin/AdminHome", () => ({
  default: ({ onOpen }: { onOpen: (target: string) => void }) =>
    <button onClick={() => onOpen("overdue")}>台账</button>,
}));
vi.mock("../../apps/admin/ReportsPanel", () => ({
  default: ({ overdueOnly }: { overdueOnly: boolean }) => <input aria-label="举报列表" defaultValue={overdueOnly ? "超时" : ""} />,
}));
vi.mock("@/features/reports/SafetyTickets", () => ({ SafetyReview: () => "工单面板" }));
vi.mock("@/features/reports/PrivacyRequests", () => ({ default: () => null }));
vi.mock("@/features/youth/Youth", () => ({ GuardianReview: () => null }));
vi.mock("../../apps/admin/AnnouncementsPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/ContentPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/JobsPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/OpsPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/AutomationPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/OrgsPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/ShopsPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/OverviewPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/PatrolPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/RecyclePanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/UsersPanel", () => ({ default: () => null }));
vi.mock("../../apps/admin/WordsPanel", () => ({ default: () => null }));

beforeEach(() => {
  session.id = "first";
  session.ready = true;
  session.loggedOut = false;
  session.check.mockReset().mockResolvedValue(false);
});
afterEach(cleanup);

it("旧入口共享同一守卫，未登录或身份未就绪时不探测权限", () => {
  expect(LegacyLoader).toBe(AdminLoader);
  expect(metadata.title).toBe("运营后台");
  session.loggedOut = true;
  const view = render(<AdminPage />);
  expect(screen.getByText("登录后使用运营后台")).toBeTruthy();
  session.loggedOut = false;
  session.ready = false;
  view.rerender(<AdminPage />);
  expect(session.check).not.toHaveBeenCalled();
  expect(screen.queryByText("台账")).toBeNull();
});

it("切换账号后忽略上一账号迟到的管理员授权", async () => {
  let grant!: (allowed: boolean) => void;
  session.check.mockReturnValueOnce(new Promise(resolve => { grant = resolve; }));
  const view = render(<AdminPage />);
  session.id = "second";
  view.rerender(<AdminPage />);
  await screen.findByText("当前账号不是运营管理员");
  await act(async () => grant(true));
  expect(session.check).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("台账")).toBeNull();
});

it("探针失败后显式重试，队列往返保留举报状态，切号立即卸载", async () => {
  session.check.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(true);
  const view = render(<AdminPage />);
  await screen.findByText("无法验证管理员身份");
  expect(screen.queryByText("台账")).toBeNull();
  fireEvent.click(screen.getByText("重新加载"));
  fireEvent.click(await screen.findByText("台账"));
  const list = screen.getByDisplayValue("超时");
  fireEvent.click(screen.getByText("工单"));
  expect(screen.getByText("工单面板")).toBeTruthy();
  expect(list.closest("[hidden]")).toBeTruthy();
  fireEvent.click(screen.getByText("举报"));
  expect(screen.getByLabelText("举报列表")).toBe(list);
  expect(screen.queryByText("工单面板")).toBeNull();
  fireEvent.click(screen.getByText("/me"));
  expect(screen.queryByLabelText("举报列表")).toBeNull();
  session.id = "second";
  view.rerender(<AdminPage />);
  expect(screen.queryByText("台账")).toBeNull();
  await screen.findByText("当前账号不是运营管理员");
});

it("标签页沿用独立权限探针和返回管理首页的路径", async () => {
  expect(tagMetadata.title).toBe("模型标签管理");
  render(<TagPage />);
  await screen.findByText("请使用管理员账号登录并检查网络。");
  expect(screen.getByText("/admin")).toBeTruthy();
  expect(session.check).toHaveBeenCalledTimes(1);
});
