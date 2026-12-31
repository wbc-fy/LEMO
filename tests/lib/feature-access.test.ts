// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { requestCompliance, requestDuty } from "../../apps/admin/api/patrol";
import { requestLoginCode, requestPasswordReset, resetPassword } from "@/lib/api/sms";
import { listKitQuotes, submitQuoteReview } from "@/lib/api/kits/prices";
import { changeDeviceChannels, getDeviceChannels } from "@/lib/api/push";

const db = vi.hoisted(() => ({
  session: "a", stored: "a", send: vi.fn(), filter: vi.fn(), getFullList: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => db.session, persistedUserId: () => db.stored,
  pb: () => ({ send: db.send, filter: db.filter, collection: () => db }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  db.session = db.stored = "a";
});

it("登录短信保留用户同意版本和取消信号，不跟随重定向，不重试", async () => {
  const { signal } = new AbortController();
  db.send.mockRejectedValue(new Error("offline"));
  await expect(requestLoginCode("phone", "token", "rev", signal)).rejects.toThrow("offline");
  expect(db.send).toHaveBeenCalledTimes(1);
  expect(db.send).toHaveBeenCalledWith("/api/lemo/sms/phone-send", {
    method: "POST", requestKey: null, redirect: "error", signal,
    body: { smsPhone: "phone", turnstileToken: "token", acceptedRevision: "rev" },
  });
});

it("找回验证码请求不发送密码，重置只发到专用接口", async () => {
  const { signal } = new AbortController();
  const fields = { handle: "user", smsPhone: "phone" };
  const reset = { ...fields, password: "example", passwordConfirm: "example", smsCode: "code" };
  await requestPasswordReset({ ...reset, turnstileToken: "challenge" }, signal);
  await resetPassword(reset, signal);
  const options = { method: "POST", signal, requestKey: null };
  expect(db.send.mock.calls).toEqual([
    ["/api/lemo/sms/request-reset", { ...options, body: { ...fields, turnstileToken: "challenge" } }],
    ["/api/lemo/sms/reset", { ...options, body: reset }],
  ]);
});

it("巡查以当前发起人覆盖传入账号，跨标签切号时拒绝晚到回执", async () => {
  db.send.mockImplementation(async () => { db.stored = "b"; return { ok: true }; });
  await expect(requestDuty({ action: "status", accountId: "other" })).rejects.toThrow();
  expect(db.send).toHaveBeenCalledWith("/api/lemo/patrol", {
    method: "POST", body: { action: "status", accountId: "a" },
    requestKey: null, cache: "no-store", redirect: "error",
  });
  await expect(requestCompliance("a", {})).rejects.toThrow();
  await expect(requestDuty({})).rejects.toThrow();
  expect(db.send).toHaveBeenCalledTimes(1);
});

it("网页和安卓沿用状态查询、迁移旧端点、解除绑定三种消息格式", async () => {
  const endpoint = "current";
  const update = { endpoint, previous: "old", inbox: false, activity: true };
  await getDeviceChannels(endpoint);
  await changeDeviceChannels(update);
  await changeDeviceChannels({ endpoint, remove: true });
  expect(db.send.mock.calls).toEqual([{ endpoint, status: true }, update, { endpoint, remove: true }].map(body =>
    ["/api/lemo/push/device", { method: "POST", body, requestKey: null }]));
});

it("90 天报价边界既不重复也不遗漏，固定字段和排序", async () => {
  db.filter.mockReturnValueOnce("recent").mockReturnValueOnce("archive");
  await listKitQuotes("kit", 2400, "recent");
  await listKitQuotes("kit", 2400, "archive");
  expect(db.filter.mock.calls).toEqual([
    ["kit={:id} && hour >= {:start}", { id: "kit", start: 240 }],
    ["kit={:id} && hour < {:start}", { id: "kit", start: 240 }],
  ]);
  expect(db.getFullList.mock.calls).toEqual(["recent", "archive"].map(filter => [{
    filter, fields: "kit,hour,jd,taobao,pinduoduo", sort: "-hour", requestKey: null, signal: expect.any(AbortSignal),
  }]));
});

it("报价仅进待审队列，不上传浏览器采集时间", async () => {
  const draft = {
    kit: "kit", platform: "jd", kind: "stock", cents: 1200, shop: "demo", title: "title",
    variant: "standard", sku: "", item: "123", ship: "", tmall: false,
  } as const;
  await submitQuoteReview("a", { ...draft, captured: 42 });
  expect(JSON.parse(JSON.stringify(db.create.mock.calls[0][0]))).toEqual({ ...draft, ownerId: "a", status: "pending" });
  expect(db.create).toHaveBeenCalledTimes(1);
});
