// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openCommunity, communityCall, SessionEnded, type Access } from "@/lib/api/international";

const mock = vi.hoisted(() => ({
  owner: "local-a", stored: "local-a", send: vi.fn(), fetch: vi.fn(),
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ send: mock.send }),
  sessionUserId: () => mock.owner,
  persistedUserId: () => mock.stored,
}));

const origin = "https://community.example.invalid";
const code = "x".repeat(48);
const token = "t".repeat(48);
const state: Access = {
  accepted: false, active: false, reason: "", revision: "r1",
  notice: { origin, recipient: "接收方", region: "测试区", contact: "测试", rights: "申请", version: "v1" },
};

beforeEach(() => {
  mock.owner = mock.stored = "local-a";
  mock.send.mockReset().mockResolvedValue({ code });
  mock.fetch.mockReset().mockResolvedValue(new Response(JSON.stringify({ token })));
  vi.stubGlobal("fetch", mock.fetch);
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", origin);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("未同意、来源变化或资格不符时，不签发也不访问社区", async () => {
  for (const entry of [state, { ...state, accepted: true, reason: "受限" },
    { ...state, accepted: true, notice: { ...state.notice!, origin: "https://other.example.invalid" } }]) {
    await expect(openCommunity(mock.owner, entry, false, () => true)).rejects.toThrow();
  }
  expect(mock.send).not.toHaveBeenCalled();
  expect(mock.fetch).not.toHaveBeenCalled();
});

it("换票只提交一次性码，不传国内凭证、来源页面或用户资料", async () => {
  await openCommunity(mock.owner, state, true, () => true);
  expect(mock.send).toHaveBeenCalledWith("/api/lemo/international/account",
    expect.objectContaining({ body: { action: "accept", revision: "r1" } }));
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  const [url, init] = mock.fetch.mock.calls[0];
  expect(url).toBe(origin + "/v1/exchange");
  expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", redirect: "error" });
  expect(init.headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(init.body)).toEqual({ code });
});

it("离开页面或跨标签换号后，迟到的签发结果不触发换票", async () => {
  await expect(openCommunity(mock.owner, state, true, () => false)).rejects.toBeInstanceOf(SessionEnded);
  mock.send.mockImplementation(async () => {
    mock.stored = "local-b";
    return { code };
  });
  await expect(openCommunity(mock.owner, state, true, () => true)).rejects.toBeInstanceOf(SessionEnded);
  expect(mock.fetch).not.toHaveBeenCalled();
});

it("只向固定路径发送短期令牌，切号后丢弃旧账号的返回", async () => {
  await expect(communityCall(mock.owner, "//other.example.invalid", undefined, token)).rejects.toThrow();
  expect(mock.fetch).not.toHaveBeenCalled();
  mock.fetch.mockImplementation(async () => {
    mock.owner = "local-b";
    return new Response(JSON.stringify({ messages: ["旧账号私信"] }));
  });
  await expect(communityCall("local-a", "/v1/feed", undefined, token)).rejects.toBeInstanceOf(SessionEnded);
  expect(mock.fetch).toHaveBeenCalledWith(origin + "/v1/feed", expect.objectContaining({
    headers: { Authorization: "Bearer " + token }, credentials: "omit",
  }));
});
