import { afterEach, expect, it, vi } from "vitest";
import { loadPair, redeemSiteAccount, restorePair } from "../../src/lib/api/core/site-session";

const routes = { site: "https://site.test", tools: "https://tools.test" };
const code = "1".repeat(48);
const webCode = "2".repeat(48);
const subject = "a".repeat(32);
const sid = "f".repeat(64);
function reply(site: boolean, options = {}) {
  const claims = { exp: Math.floor(Date.now() / 1000) + 600, ...(site ?
    { aud: "lemo-full", subject, toolSid: sid } : { aud: "lemo-web", sid }), ...options };
  return { subject, token: "lweb_x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".x",
    record: { id: (site ? "s" : "d").repeat(15) } };
}
const site = reply(true), tools = reply(false);
const signal = new AbortController().signal;
const saved = JSON.stringify({ site, tools });
const proof = "9".repeat(64);
function enter() {
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", { getItem: () => proof, removeItem: vi.fn() });
}
const json = (value: unknown) => Response.json(value);
afterEach(() => { vi.unstubAllGlobals(); });

it("只向同源领取一次，两个 PB 分别兑换独立码和复核真实用户号", async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ code })).mockResolvedValueOnce(json({ ...site, webCode }))
    .mockResolvedValueOnce(json(tools)).mockResolvedValueOnce(json({ record: site.record })).mockResolvedValueOnce(json({ record: tools.record }));
  vi.stubGlobal("fetch", request);
  enter();
  const pair = await loadPair(routes, null, signal);
  expect(pair?.site.record.id).toBe(site.record.id);
  expect(pair?.tools.record.id).toBe(tools.record.id);
  expect(request.mock.calls.map(([url, init]) => [url, init.headers?.Authorization, init.body])).toEqual([
    ["/api/lemo/shared-entry", undefined, proof],
    [routes.site + "/api/lemo/international/web", undefined, JSON.stringify({ code })],
    [routes.tools + "/api/lemo/international/web", undefined, JSON.stringify({ webCode })],
    [routes.site + "/api/lemo/international/identity", site.token, undefined],
    [routes.tools + "/api/lemo/international/identity", tools.token, undefined],
  ]);
  for (const [, init] of request.mock.calls.slice(1)) expect(init).toMatchObject({ redirect: "error", credentials: "omit", cache: "no-store" });
  expect(JSON.stringify(pair)).not.toContain(webCode);
});

it("刷新凭证只复核不重新消费兑换码，撤权后拒绝恢复", async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ record: site.record })).mockResolvedValueOnce(json({ record: tools.record }))
    .mockResolvedValueOnce(json({ record: site.record })).mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", request);
  expect(await loadPair(routes, saved, signal)).toMatchObject({ site, tools });
  await expect(restorePair(routes, saved, signal)).rejects.toThrow();
  expect(request.mock.calls.some(([url]) => url.endsWith("/web"))).toBe(false);
});

it("切入标签页从请求体提交证明，交接丢失时禁止借旧账号恢复", async () => {
  const proof = "9".repeat(64);
  const storage = new Map([["lemo.shared.entry.v1",proof]]);
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  });
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  await expect(loadPair(routes, saved, signal)).rejects.toThrow();
  expect(storage.size).toBe(0);
  expect(request).toHaveBeenCalledExactlyOnceWith("/api/lemo/shared-entry",
    expect.objectContaining({ body: proof, credentials: "same-origin", redirect: "error", cache: "no-store" }));
  expect(await loadPair(routes, null, signal)).toBeNull();
  expect(request).toHaveBeenCalledOnce();
});

it("拒绝混配、过期和受众错误，拒绝前不发送任一令牌", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  for (const pair of [
    { site: tools, tools: site }, { site, tools: reply(false, { sid: "b".repeat(64) }) },
    { site, tools: reply(false, { exp: 0 }) }, { site, tools: { ...tools, subject: "c".repeat(32) } },
    { site: reply(true, { aud: "lemo-web" }), tools },
  ]) await expect(restorePair(routes, JSON.stringify(pair), signal)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("换票失败不能借旧会话登录，回执编号错误不能恢复", async () => {
  const request = vi.fn().mockResolvedValueOnce(json({ code })).mockResolvedValueOnce(json({ ...site, webCode: code }))
    .mockResolvedValueOnce(json({ record: tools.record })).mockResolvedValueOnce(json({record:tools.record}));
  vi.stubGlobal("fetch", request);
  enter();
  await expect(loadPair(routes, saved, signal)).rejects.toThrow();
  await expect(restorePair(routes, saved, signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(4);
});

it("切换会话丢弃迟到的第一次兑换，不能继续访问工具端", async () => {
  const controller = new AbortController();
  const request = vi.fn(async () => { controller.abort(); return json({ ...site, webCode }); });
  vi.stubGlobal("fetch", request);
  await expect(redeemSiteAccount(routes, code, controller.signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledOnce();
});

it("两站身份回执都正确，但等待第二端时有一张票过期也不能恢复", async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const short = reply(false, { exp: Math.floor(now / 1000) + 2 });
    const request = vi.fn().mockResolvedValueOnce(json({ record: site.record })).mockImplementationOnce(async () => {
      clock.mockReturnValue(now + 3000);
      return json({ record: short.record });
    });
    vi.stubGlobal("fetch", request);
    await expect(restorePair(routes, JSON.stringify({ site, tools: short }), signal)).rejects.toThrow("登录授权无效");
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

it("普通刷新并发核验，慢端完成前不交付，访客不空领", async () => {
  let finish!: (r: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(json({ record: tools.record }));
  vi.stubGlobal("fetch", request);
  expect(await loadPair(routes, null, signal)).toBeNull();
  expect(request).not.toHaveBeenCalled();
  let ready = false;
  const restored = loadPair(routes, saved, signal).then(pair => { ready = true; return pair; });
  expect(request.mock.calls.map(([url]) => url)).toEqual([routes.site, routes.tools].map(s => s + "/api/lemo/international/identity"));
  await Promise.resolve();
  expect(ready).toBe(false);
  finish(json({ record: site.record }));
  expect(await restored).toMatchObject({site, tools});
});

it("冷启动两端并发，一个连接中断不能掩盖另一端撤权", async () => {
  let finish!: (reply: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn().mockRejectedValueOnce(new TypeError("页面请求中断")).mockReturnValueOnce(slow);
  vi.stubGlobal("fetch", request);
  const verification = restorePair(routes, saved, signal);
  expect(request).toHaveBeenCalledTimes(2);
  finish(new Response(null, { status: 401 }));
  await expect(verification).rejects.toThrow("登录授权无效");
});

it("已登录标签页复核遇到撤权立即拒绝，不等另一端", async () => {
  const request = vi.fn().mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  await expect(restorePair(routes, saved, signal, true)).rejects.toThrow("登录授权无效");
  expect(request).toHaveBeenCalledTimes(2);
});
