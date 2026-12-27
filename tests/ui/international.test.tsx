// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openCommunity, SessionEnded, type Access } from "@/lib/api/international";
import { loadSession, communityCall, SessionEnded as CommunityEnded } from "@/lib/edition/session";

const mock = vi.hoisted(() => ({
  owner: "local-a", stored: "local-a", token: "local", send: vi.fn(), fetch: vi.fn(), submit: vi.fn(),
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ send: mock.send, authStore: { token: "local" } }),
  persistedToken: () => mock.token,
  sessionUserId: () => mock.owner,
  persistedUserId: () => mock.stored,
}));

const origin = "https://lemo67.net";
const code = "x".repeat(48);
const state: Access = {
  accepted: false, active: false, reason: "", revision: "r1",
  notice: { origin, recipient: "接收方", region: "测试区", contact: "测试", rights: "申请", version: "v1" },
};

beforeEach(() => {
  mock.owner = mock.stored = "local-a";
  mock.token = "local";
  mock.send.mockReset().mockResolvedValue({ code });
  mock.fetch.mockReset();
  mock.submit.mockReset();
  vi.stubGlobal("fetch", mock.fetch);
  vi.stubGlobal("location", { origin: "https://lemo67.com" });
  vi.spyOn(history, "replaceState").mockImplementation(() => {});
  vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function(this: HTMLFormElement) {
    mock.submit(this.action, this.method, this.target, [...new FormData(this)]);
  });
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", origin);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("未同意、来源变化或资格不符时，不签发也不访问社区", async () => {
  for (const entry of [state, { ...state, accepted: true, reason: "受限" },
    { ...state, accepted: true, notice: { ...state.notice!, origin: "https://other.example.invalid" } }]) {
    await expect(openCommunity(mock.owner, entry, false, () => true)).rejects.toThrow();
  }
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "https://lemo67.net.other.invalid");
  await expect(openCommunity(mock.owner, { ...state, notice: { ...state.notice!, origin: "https://lemo67.net.other.invalid" } }, true, () => true)).rejects.toThrow();
  expect(mock.send).not.toHaveBeenCalled();
  expect(mock.submit).not.toHaveBeenCalled();
  expect(mock.fetch).not.toHaveBeenCalled();
});

it.each([true, false])("切换时仅向独立域名顶层提交一次性码，首次授权为 %s", async agree => {
  await openCommunity(mock.owner, { ...state, accepted: !agree }, agree, () => true);
  expect(mock.send).toHaveBeenCalledWith("/api/lemo/international/account",
    expect.objectContaining({ body: { action: agree ? "accept" : "issue", revision: "r1" } }));
  expect(mock.submit).toHaveBeenCalledTimes(1);
  expect(mock.submit).toHaveBeenCalledWith(origin + "/sso", "post", "_self", [["code", code]]);
  expect(document.querySelector("form")).toBeNull();
  expect(mock.fetch).not.toHaveBeenCalled();
});

it("离开页面或跨标签换号后，迟到的签发结果不触发换票", async () => {
  mock.token = "new-login";
  await expect(openCommunity(mock.owner, state, true, () => true)).rejects.toBeInstanceOf(SessionEnded);
  expect(mock.send).not.toHaveBeenCalled();
  mock.token = "local";
  await expect(openCommunity(mock.owner, state, true, () => false)).rejects.toBeInstanceOf(SessionEnded);
  mock.send.mockImplementation(async () => {
    mock.stored = "local-b";
    return { code };
  });
  await expect(openCommunity(mock.owner, state, true, () => true)).rejects.toBeInstanceOf(SessionEnded);
  expect(mock.submit).not.toHaveBeenCalled();
});

it("独立站只使用同源 Cookie 和社区编号，切号后丢弃上个账号的返回", async () => {
  const subject = "a".repeat(32);
  const peer = "b".repeat(32);
  mock.fetch.mockResolvedValueOnce(Response.json({ subject, admin: false, revision: "1".repeat(32) }));
  await loadSession();
  await expect(communityCall(subject, "//other.invalid")).rejects.toThrow();
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  mock.fetch.mockImplementationOnce(async () => {
    await loadSession();
    return Response.json({ messages: ["旧账号私信"] });
  }).mockResolvedValueOnce(Response.json({ subject: peer, admin: false, revision: "1".repeat(32) }));
  await expect(communityCall(subject, "/v1/feed")).rejects.toBeInstanceOf(CommunityEnded);
  await expect(communityCall(subject, "/v1/posts", {})).rejects.toBeInstanceOf(CommunityEnded);
  expect(mock.fetch).toHaveBeenCalledWith("/v1/feed", expect.objectContaining({
    headers: { "X-Lemo-Subject": subject }, credentials: "same-origin", mode: "same-origin", redirect: "error",
  }));
  mock.fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(communityCall(peer, "/v1/feed")).rejects.toBeInstanceOf(CommunityEnded);
  await expect(communityCall(peer, "/v1/feed")).rejects.toBeInstanceOf(CommunityEnded);
  expect(mock.fetch).toHaveBeenCalledTimes(4);
});
