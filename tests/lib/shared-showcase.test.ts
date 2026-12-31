// @vitest-environment happy-dom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { publicCabinetOwner } from "@/lib/api/cabinet/public-owner";
import { PublicQueue } from "../../apps/admin/PublicQueue";

const fake = vi.hoisted(() => ({ list: vi.fn(), flags: vi.fn(), token: "tool-credential", request: vi.fn() }));
vi.mock("@/lib/api/core/site-routing", () => ({ sharedAccount: true }));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => "site-owner", toolUserId: () => "tool-owner", toolToken: () => fake.token,
  pb: () => { throw Error("不可向站点索取工具令牌"); },
  toolPb: () => ({ authStore: { token: fake.token, onChange: () => () => {} }, send: fake.flags }),
  toolPublic: () => ({ collection: () => ({ getList: fake.list }) }),
}));
vi.mock("@/lib/edition/business", () => ({ businessApi: (path: string) => "https://tools.invalid" + path }));
vi.mock("@/components/ui/ActionDialog", () => ({ confirmAction: async () => true }));
vi.mock("../../apps/admin/shared", () => ({ errText: () => "失败" }));
vi.mock("../../apps/admin/MediaReview", () => ({ MediaReview: () => null }));
vi.mock("../../apps/admin/api/patrol", () => ({
  publicQueue: async () => ({ items: [{ kind: "owned_models", id: "row", updated: "now", data: {}, files: [], cloud: "a".repeat(28) }] }),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("访客只按准确公开账号读国内公开字段，缺失、同名或错配均拒绝", async () => {
  const row = { id: "a".repeat(15), handle: "cabinet_owner", name: "玩家", email: "private", isAdmin: true };
  fake.list.mockResolvedValueOnce({ items: [row], totalItems: 1 })
    .mockResolvedValueOnce({ items: [row], totalItems: 2 })
    .mockResolvedValueOnce({ items: [row], totalItems: 1 })
    .mockResolvedValueOnce({ items: [], totalItems: 0 });
  const result = await publicCabinetOwner(row.handle);
  expect(result).toMatchObject({ id: row.id, name: "玩家", isAdmin: false });
  expect(result).not.toHaveProperty("email");
  const options = fake.list.mock.calls[0][2];
  expect(options).toMatchObject({ cache: "no-store", credentials: "omit", redirect: "error" });
  expect(options.fields).not.toMatch(/email|phone|isAdmin|password/);
  expect(await publicCabinetOwner(row.handle)).toBeUndefined();
  expect(await publicCabinetOwner("other")).toBeUndefined();
  expect(await publicCabinetOwner(row.handle)).toBeUndefined();
});

it.each([true, false])("云图预览按国内权限判定，工具管理员=%s", async isAdmin => {
  vi.stubGlobal("fetch", fake.request);
  fake.flags.mockResolvedValue({ ok: true, isAdmin, isBanned: false });
  fake.request.mockResolvedValue(new Response(null, { status: 403 }));
  render(createElement(PublicQueue, { onChange: vi.fn() }));
  fireEvent.click(screen.getByText("查看待审评论、资料与展柜"));
  fireEvent.click(await screen.findByText(/核对云端图片/));
  if (!isAdmin) {
    await screen.findByRole("alert");
    expect(fake.request).not.toHaveBeenCalled();
    return;
  }
  await waitFor(() => expect(fake.request).toHaveBeenCalledOnce());
  expect(fake.request.mock.calls[0][0]).toMatch(/^https:\/\/tools\.invalid\/api\/cabinet\/photos\?/);
  expect(fake.request.mock.calls[0][1]).toMatchObject({
    credentials: "omit", redirect: "error", headers: { Authorization: fake.token },
  });
});
