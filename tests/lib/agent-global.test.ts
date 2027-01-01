// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import PocketBase, { BaseAuthStore } from "pocketbase";
import { afterEach, expect, it, vi } from "vitest";
import { readChatRequest, resolvePageContext } from "@/lib/agent/chat/request";
import { useAgentStore } from "@/features/agent/agentStore";

const state = vi.hoisted(() => ({ tools: "tool-ticket" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/core/site-routing", () => ({
  sharedAccount: true,
  configuredRoutes: () => ({ pb: { tools: "https://tools.invalid" } }),
  nextSide: () => "site",
}));
vi.mock("@/lib/pocketbase", () => ({
  pb: () => ({ authStore: { token: "site-ticket", record: { id: "site" }, isValid: true } }),
  toolPb: () => tools, toolToken: () => state.tools, toolOwner: () => "owner",
  sessionUserId: () => "site", toolUserId: () => "owner",
}));
vi.mock("@/features/mascot/mascotStore", () => ({ mascotReact: vi.fn() }));
vi.mock("@/features/agent/entry", () => ({ readEntryContext: () => undefined }));
const tools = new PocketBase("https://tools.invalid", new BaseAuthStore());
tools.authStore.save("tool-ticket");
const site = new PocketBase("https://site.invalid", new BaseAuthStore());
site.authStore.save("site-ticket");
afterEach(() => { vi.unstubAllGlobals(); state.tools = "tool-ticket"; });

it.each(["ok", "switch", "revoked", "other"])("本人主动附带展柜，工具票不离开工具端 %s", async mode => {
  const sent: Request[] = [];
  const reads: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/agent/chat") {
      sent.push(new Request("https://site.invalid" + url, init));
      return Response.json({}, { status: 503 });
    }
    reads.push(url);
    if (mode === "switch") state.tools = "replacement";
    if (mode === "revoked") return new Response(null, { status: 401 });
    return Response.json({ totalItems: 1, items: [{ ownerId: mode === "other" ? "else" : "owner", modelName: "模型", price: 123 }] });
  });
  await useAgentStore.getState().send("查展柜", { cabinet: { keyword: "" } });
  expect(reads).toHaveLength(2);
  for (const url of reads) {
    expect(new URL(url).origin).toBe("https://tools.invalid");
    expect(new URL(url).searchParams.get("filter")).toContain("owner");
  }
  expect(sent.length).toBe(mode === "ok" ? 1 : 0);
  if (sent.length) {
    const req = sent[0];
    expect(req.headers.get("authorization")).toContain("site-ticket");
    expect(JSON.stringify([...req.headers])).not.toContain("tool-ticket");
    const body = await req.clone().json();
    expect(JSON.stringify(body.cabinet)).not.toMatch(/owner|price|ticket/);
    expect(body.cabinet.virtual.items).toEqual([{ name: "模型" }]);
    expect(await readChatRequest(req)).toMatchObject({ privateTurn: true });
    body.cabinet.virtual.items[0].photo = "private";
    const invalid = await readChatRequest(new Request(req.url, {method:"POST",body:JSON.stringify(body)}));
    expect(invalid).toMatchObject({status:400});
  }
});

it("预拼装上下文只取公开工具资料，不转发本站身份", async () => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toContain("https://tools.invalid/api/collections/build_models/");
    expect(new Headers(init.headers).has("authorization")).toBe(false);
    return Response.json({ name: "拼装" });
  });
  expect(await resolvePageContext(site, { page: "/build", modelId: "m".repeat(15) })).toMatchObject({ resourceName: "拼装" });
});

it("完整站保留原模型、知识及联网参数，公开资料只读且默认不开付费服务", () => {
  const original = readFileSync("docker-compose.yml", "utf8");
  const paired = readFileSync("services/backend-global/compose.yml", "utf8");
  for (const [, key] of original.matchAll(/^      LEMO_((?:AGENT|AI|KNOWLEDGE|WEB_SEARCH)_\w+):/gm)) {
    if (["AI_REVIEW", "AI_DAILY_LIMIT", "AI_GLOBAL_DAILY_LIMIT"].includes(key)) continue;
    expect(paired).toContain("LEMO_" + key + ": ${GLOBAL_" + key + ":");
  }
  expect(paired).toContain("GLOBAL_AGENT_ENABLED:-false");
  for (const target of ["/run/lemo-prices","/app/.model-sync/prices"])
    expect(paired).toContain("${GLOBAL_PRICE_DIR:-./prices}:" + target + ":ro");
  for (const path of ["docs/help", ".model-sync/kit-facts", ".model-sync/public-covers"])
    expect(paired).toContain("../../" + path + ":/app/" + path + ":ro");
});
