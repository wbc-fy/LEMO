// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as accept, GET } from "../../src/app/sso/route";
import { POST as take } from "../../src/app/api/lemo/shared-entry/route";

const from = "https://lemo67.com", to = "https://lemo67.net";
const path = "/api/lemo/shared-entry";
const code = "a1".repeat(24);
const body = "code=" + code;
const config = {
  NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1",
  NEXT_PUBLIC_LEMO_EDITION: "legacy",
  NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
  NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN: from,
  NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: to,
  NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo67.net",
  NEXT_PUBLIC_LEMO_TOOL_PB_URL: "https://api.lemo67.com",
};

beforeEach(() => {
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key,value);
  vi.stubGlobal("fetch", () => { throw Error("不得兑换或访问网络"); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function form(data = body, extra: Record<string,string> = {}, suffix = "", destination = to) {
  return new Request(destination + "/sso" + suffix, {
    method: "POST", body: data,
    headers: { origin: from, host: new URL(destination).host, "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", ...extra },
  });
}
function claim(cookie = "", extra: Record<string,string> = {}, data?: string, suffix = "", destination = to) {
  return new Request(destination + path + suffix, {
    method: "POST", body: data,
    headers: { cookie, origin: destination, host: new URL(destination).host,
      "sec-fetch-site": "same-origin", "sec-fetch-mode": "same-origin", "sec-fetch-dest": "empty", ...extra },
  });
}

async function handoff(result: Response) {
  expect(result.status).toBe(200);
  expect(result.headers.has("location")).toBe(false);
  const html = await result.text();
  const nonce = html.match(/<script nonce="([^"]+)">/)?.[1];
  expect(nonce).toBeTruthy();
  expect(result.headers.get("content-security-policy")).toContain("script-src 'nonce-" + nonce + "'");
  expect(html).toContain('location.replace("/")');
  expect(html.indexOf("sessionStorage.removeItem(")).toBeGreaterThan(0);
  expect(html.indexOf("sessionStorage.removeItem(")).toBeLessThan(html.indexOf("sessionStorage.setItem("));
  const proof = html.match(/sessionStorage\.setItem\("lemo\.shared\.entry\.v1","([a-f0-9]{64})"\)/)?.[1];
  if (!proof) throw Error("缺少本页证明");
  const cookie = result.headers.get("set-cookie")!.split(";")[0];
  expect(html).not.toContain(cookie.split("=")[1]);
  expect(cookie).not.toContain(proof);
  return { proof, cookie, html };
}

it("原站表单固定跳首页，Cookie 不携码，同源并发领取只有一次成功", async () => {
  const result = await accept(form());
  const { proof, cookie, html } = await handoff(result);
  expect(html).not.toContain(code);
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(result.headers.get("referrer-policy")).toBe("no-referrer");
  const set = result.headers.get("set-cookie")!;
  expect(set).toMatch(/^__Host-lemo_shared_entry_[a-f0-9]{32}=[a-f0-9]{64}; Max-Age=60; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
  expect(set).not.toContain(code);
  const invalid: Record<string,string>[] = [{ origin:from },{ "sec-fetch-site":"same-site" },{ "sec-fetch-mode":"navigate" },
    { "sec-fetch-dest":"iframe" },{ host:"untrusted.invalid" },{ authorization:"fake" }];
  for (const extra of invalid) {
    expect((await take(claim(cookie,extra))).status).toBe(403);
  }
  expect((await take(claim(cookie,{},"x"))).status).toBe(400);
  expect((await take(claim(cookie,{},undefined,"?code=x"))).status).toBe(400);
  expect((await take(claim(cookie + "; " + cookie,{},proof))).status).toBe(400);
  expect((await take(claim(cookie.split("=")[0],{},proof))).status).toBe(400);
  const replies = await Promise.all([take(claim(cookie,{},proof)), take(claim(cookie,{},proof))]);
  expect(replies.map(r => r.status).sort()).toEqual([200,401]);
  for (const reply of replies) {
    expect(reply.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(reply.headers.get("cache-control")).toContain("no-store");
    expect(reply.headers.has("access-control-allow-origin")).toBe(false);
    expect(reply.headers.has("location")).toBe(false);
    if (reply.ok && reply.status === 200) expect(await reply.json()).toEqual({ code });
    else expect(await reply.text()).toBe("");
  }
  expect((await accept(form())).status).toBe(409);
  expect((await take(claim())).status).toBe(204);
});

it("其他标签先刷新不消费交接，同时切入的两页只能取回各自短码", async () => {
  const first = await handoff(await accept(form("code=" + "e".repeat(48))));
  const second = await handoff(await accept(form("code=" + "f".repeat(48))));
  const cookies = first.cookie + "; " + second.cookie;
  const oldTab = await take(claim(cookies));
  expect(oldTab.status).toBe(204);
  expect(oldTab.headers.has("set-cookie")).toBe(false);
  expect((await take(claim(first.cookie,{},second.proof))).status).toBe(401);
  expect((await take(claim("",{},first.proof))).status).toBe(401);
  expect((await take(claim(cookies,{},"0".repeat(65)))).status).toBe(400);
  const b = await take(claim(cookies,{},second.proof));
  expect(await b.json()).toEqual({ code:"f".repeat(48) });
  expect(b.headers.get("set-cookie")?.split("=")[0]).toBe(second.cookie.split("=")[0]);
  const a = await take(claim(first.cookie,{},first.proof));
  expect(await a.json()).toEqual({ code:"e".repeat(48) });
});

it("过期、伪造或无待领凭据不返回短码", async () => {
  vi.useFakeTimers({ toFake:["Date"] });
  const result = await accept(form("code=" + "b".repeat(48)));
  const { cookie, proof } = await handoff(result);
  const unknown = await take(claim(cookie.split("=")[0] + "=" + "0".repeat(64),{},proof));
  expect(unknown.status).toBe(401);
  expect(unknown.headers.get("set-cookie")).toContain("Max-Age=0");
  vi.setSystemTime(Date.now()+60000);
  const expired = await take(claim(cookie,{},proof));
  expect(expired.status).toBe(401);
  expect(expired.headers.get("set-cookie")).toContain("Max-Age=0");
});

it("跨进程丢失待领记录时明确失败，只有清除凭据后才允许无待领响应", async () => {
  const result = await accept(form("code=" + "d".repeat(48)));
  const { cookie, proof } = await handoff(result);
  const scope = globalThis as typeof globalThis & { lemoSharedEntries?: unknown };
  const previous = scope.lemoSharedEntries;
  try {
    delete scope.lemoSharedEntries;
    const lost = await take(claim(cookie,{},proof));
    expect(lost.status).toBe(401);
    expect(lost.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await lost.text()).toBe("");
    expect((await take(claim())).status).toBe(204);
  } finally { scope.lemoSharedEntries = previous; }
});

it("拒绝跨站登录、嵌入、伪造代理目标、URL 携码及非原表单", async () => {
  const invalid: Record<string,string>[] = [{ origin:"null" },{ origin:to },{ origin:from+".invalid" },
    { "sec-fetch-site":"same-origin" },{ "sec-fetch-mode":"cors" },{ "sec-fetch-dest":"iframe" },
    { host:"fake.invalid" },{ "x-forwarded-host":"fake.invalid" },{ "x-forwarded-proto":"http" },{ authorization:"x" }];
  for (const headers of invalid) expect((await accept(form(body,headers))).status).toBe(403);
  expect((await accept(form(body,{ host:"lemo67.net" },"","https://other.invalid"))).status).toBe(403);
  for (const request of [form(body,{},"?code=" + code),form(body,{},"?next=https://fake.invalid"),
    form(body + "&code=" + code),form(body + "&next=/other"),form(body.slice(1)),form(body + "a"),
    form("code=" + "+".repeat(48)),form(body,{ "content-type":"text/plain" }),
    form(body,{ "content-length":"9999" }),form(body,{ "content-encoding":"gzip" }),form("x".repeat(8192))]) {
    const result = await accept(request);
    expect(result.status).toBe(400);
    expect(result.headers.has("set-cookie")).toBe(false);
    expect(result.headers.has("location")).toBe(false);
    expect(await result.text()).toBe("");
  }
  expect((await GET(new Request(to + "/sso"))).status).toBe(405);
});

it.each(Object.keys(config))("缺失 %s 时两端均隐藏", async key => {
  vi.stubEnv(key,undefined);
  expect((await accept(form())).status).toBe(404);
  expect((await take(claim())).status).toBe(404);
});

it("非 legacy 实例、错误目标或混用地址不能启用", async () => {
  for (const edition of ["cn","international","unknown"]) {
    vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION",edition);
    expect((await accept(form())).status).toBe(404);
  }
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION","legacy");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN","https://fake.invalid");
  expect((await accept(form())).status).toBe(404);
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN",to);
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL",config.NEXT_PUBLIC_POCKETBASE_URL);
  expect((await take(claim())).status).toBe(404);
});

it("本机验证只允许原表单的 127.0.0.1 到 localhost 配对", async () => {
  const source = "http://127.0.0.1:4011", target = "http://localhost:4012";
  vi.stubEnv("NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN",source);
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN",target);
  vi.stubEnv("NEXT_PUBLIC_POCKETBASE_URL","http://127.0.0.1:4013");
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL","http://127.0.0.1:4014");
  const result = await accept(form("code="+"c".repeat(48),{ origin:source },"",target));
  const { cookie, proof } = await handoff(result);
  const reply = await take(claim(cookie,{},proof,"",target));
  expect(await reply.json()).toEqual({ code:"c".repeat(48) });
});
