import { afterEach, beforeEach, expect, it, vi } from "vitest";

const site = "https://site.example", tools = "https://tools.example";
const web = "https://lemo67.net";
const code = "A".repeat(48), webCode = "B".repeat(48), subject = "s".repeat(32), sid = "d".repeat(64);
function grant(local: boolean) {
  const claims = { exp: Math.floor(Date.now() / 1000) + 300,
    ...(local ? { aud: "lemo-full", subject, toolSid: sid } : { aud: "lemo-web", sid }) };
  return { token: "lweb_x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".x",
    record: { id: (local ? "a" : "b").repeat(15), collectionName: "users" }, subject };
}
const a = grant(true), b = grant(false);
const storage = new Map<string, string>();
let entry: number, revoked: boolean;
const request = vi.fn(async (address: RequestInfo | URL, options?: RequestInit) => {
  const url = String(address);
  if (url === "/api/lemo/shared-entry") return entry === 200 ? Response.json({ code }) : new Response(null, { status: entry });
  const { origin, pathname } = new URL(url);
  if (origin !== site && origin !== tools) throw Error("未知来源");
  const account = origin === site ? a : b;
  if (pathname.endsWith("/web")) return Response.json(account === a ? { ...a, webCode } : b);
  if (new Headers(options?.headers).get("Authorization") !== account.token) throw Error("凭证发往错误站点");
  if (revoked) return new Response(null, { status: 401 });
  if (pathname.endsWith("/identity")) return Response.json({ record: account.record });
  return Response.json({ items: [], page: 1, totalItems: 0 });
});
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", "1");
  vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", "legacy");
  vi.stubEnv("NEXT_PUBLIC_LEMO_BACKEND", "pocketbase");
  vi.stubEnv("NEXT_PUBLIC_POCKETBASE_URL", site);
  vi.stubEnv("NEXT_PUBLIC_LEMO_TOOL_PB_URL", tools);
  vi.stubEnv("NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN", "https://lemo67.com");
  vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", web);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { location: new URL(web) }));
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) });
  vi.stubGlobal("fetch", request);
  storage.clear();
  storage.set("lemo.shared.entry.v1", "f".repeat(64));
  request.mockClear();
  entry = 200;
  revoked = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("同号报价使用各自的审核队列，切号、非法引用及撤权均不回落", async () => {
  const { createSiteClients } = await import("../../src/lib/api/core/site-client");
  const clients = createSiteClients();
  await clients.ready();
  vi.doMock("@/lib/pocketbase", () => ({
    pb: () => clients.site, toolPb: () => clients.tools, toolOwner: () => b.record.id,
  }));
  try {
    const { submitQuoteReview } = await import("@/lib/api/kits/prices");
    const id = "bandai002316367";
    const draft = {kit:"kit:"+id, platform:"jd", item:"123", variant:"标准版", shop:"测试",
      kind:"stock", title:"模型", sku:"", tmall:false, ship:"", cents:1100, captured:Date.now()} as const;
    request.mockClear();
    await submitQuoteReview(a.record.id,draft);
    await submitQuoteReview(a.record.id,{...draft,kit:id});
    expect(request).toHaveBeenCalledTimes(2);
    for (const [i,[url,options]] of request.mock.calls.entries()) {
      expect(String(url)).toBe((i ? tools : site)+"/api/collections/kit_quote_reviews/records"+(i ? "" : "?siteCatalog=1"));
      const body=JSON.parse(String(options?.body));
      expect(body).toMatchObject({kit:id, ownerId:i ? b.record.id : a.record.id, status:"pending"});
      expect(body).not.toHaveProperty("captured");
    }
    await expect(submitQuoteReview(b.record.id,draft)).rejects.toThrow();
    await expect(submitQuoteReview(a.record.id,{...draft,kit:"kit:bad"})).rejects.toThrow();
    await expect(clients.tools.collection("kit_quote_reviews").create({}, {query:{siteCatalog:"1"}})).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
    revoked=true;
    await expect(submitQuoteReview(a.record.id,draft)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(3);
    expect(String(request.mock.calls[2][0])).toContain(site+"/api/collections/kit_quote_reviews");
  } finally {
    vi.doUnmock("@/lib/pocketbase");
  }
});

it("实际 SDK 并行启动只领一次，站点和工具端分别按各自编号查询，拒绝错发令牌", async () => {
  const { createSiteClients } = await import("../../src/lib/api/core/site-client");
  const clients = createSiteClients();
  await Promise.all([clients.ready(), clients.ready()]);
  expect(request).toHaveBeenCalledTimes(5);
  expect(clients.site.authStore.isValid).toBe(true);
  expect(clients.tools.authStore.record?.id).toBe(b.record.id);
  await clients.site.collection("posts").getList(1, 1);
  await clients.site.send("/api/lemo/sms/status", { method: "GET" });
  await clients.tools.collection("kits").getList(1, 1);
  await clients.tools.collection("owned_models").getList(1, 1, { filter: "ownerId='" + b.record.id + "'" });
  expect(request.mock.calls.slice(5).map(([url]) => new URL(String(url)).origin)).toEqual([site, site, tools, tools]);
  const catalog = {query:{siteCatalog:"1"}};
  await clients.site.collection("kits").getList(1,20,{...catalog,filter:"siteCatalog=true"});
  await clients.site.collection("kits").create({name:"本站型号",siteCatalog:true},catalog);
  const urls = request.mock.calls.slice(-2).map(([url])=>new URL(String(url)));
  for (const url of urls) {
    expect(url.origin).toBe(site);
    expect(url.searchParams.get("siteCatalog")).toBe("1");
  }
  expect(urls[0].searchParams.get("filter")).toBe("siteCatalog=true");
  const upload = {query:{siteDirectory:"1"}};
  await clients.site.collection("kits").create({name:"配图",siteCatalog:true,photo:new Blob(["test"])},upload);
  expect(new URL(String(request.mock.calls.at(-1)?.[0])).searchParams.get("siteDirectory")).toBe("1");
  const count = request.mock.calls.length;
  await expect(clients.tools.collection("kits").getList(1,20,catalog)).rejects.toThrow();
  await expect(clients.tools.collection("kits").create({name:"配图"},upload)).rejects.toThrow();
  await expect(clients.site.collection("kits").getList()).rejects.toThrow();
  await expect(clients.site.collection("owned_models").getList()).rejects.toThrow();
  await expect(clients.tools.collection("private_messages").getList()).rejects.toThrow();
  await expect(clients.tools.collection("kits").getList(1, 1, { headers: { authorization: a.token } })).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(count);
  expect(await clients.logout()).toBe(true);
  expect(storage.size).toBe(0);
  expect(clients.tools.authStore.token).toBe("");
});

it("标签页刷新重验两端，业务请求撤权后立即清理两端", async () => {
  const { createSiteClients } = await import("../../src/lib/api/core/site-client");
  const first = createSiteClients();
  await first.ready();
  entry = 204;
  const next = createSiteClients();
  const refreshing = next.ready();
  // 水合期间快速跳转仍需保留待验票据，未验完不能在 SDK 暴露身份。
  expect(storage.size).toBe(1);
  expect(next.site.authStore.token).toBe("");
  expect(next.tools.authStore.token).toBe("");
  await refreshing;
  expect(request.mock.calls.slice(5).map(([url]) => url)).toEqual([
    site + "/api/lemo/international/identity", tools + "/api/lemo/international/identity",
  ]);
  expect(next.site.authStore.token).toBe(a.token);
  revoked = true;
  await expect(next.site.collection("posts").getList()).rejects.toThrow();
  expect(next.site.authStore.token).toBe("");
  expect(next.tools.authStore.token).toBe("");
  expect(storage.size).toBe(0);
  first.site.authStore.clear();
});

it("新账号交接失败必须清理旧凭证，之后刷新不得恢复前一账号", async () => {
  const { createSiteClients } = await import("../../src/lib/api/core/site-client");
  const first = createSiteClients();
  await first.ready();
  expect(storage.size).toBe(1);
  storage.set("lemo.shared.entry.v1", "e".repeat(64));
  entry = 401;
  const failed = createSiteClients();
  await failed.ready();
  expect(storage.size).toBe(0);
  entry = 204;
  const next = createSiteClients();
  await next.ready();
  expect(next.site.authStore.token).toBe("");
  expect(next.tools.authStore.token).toBe("");
  expect(request).toHaveBeenCalledTimes(6);
  expect(request.mock.calls[5][1]?.body).toBe("e".repeat(64));
  first.site.authStore.clear();
});
