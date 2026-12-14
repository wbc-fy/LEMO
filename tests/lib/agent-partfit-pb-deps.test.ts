import { describe, expect, it } from "vitest";

import { findPartFits } from "../../src/lib/agent/tools/partfit";
import { createPartFitDeps } from "../../src/lib/agent/tools/partfitPb";

/**
 * 默认工具路径（registry → findPartFits → createPartFitDeps）的契约测试。
 *
 * 这里不启动真实 PocketBase（隔离实例的启停成本见 docs/audit/2026-12-14-p4-fit-evidence-sampling.md），
 * 而是用 partfitPb 的 fetch 注入模拟 PB 的 HTTP 契约，锁住四件事：
 * 1. kits / mod_parts 走公开记录集合，改件检索恒带 status="published" 且只取 id/title/status；
 * 2. 适配行走站内只读路由，四态原样消费；
 * 3. 上游即使漏过滤，草稿也不会进入工具结果（本地 status 复核 + published id 复核）；
 * 4. 内部客户端不携带任何用户 token。
 */

const BASE = "http://pb.contract.test";
const KIT_UC_MG = "kit000000000001";
const PART_FUNNEL = "part00000000001";
const PART_DRAFT = "part00000000002";
const PART_UNKNOWN = "part00000000003";
const PART_CONDITIONAL = "part00000000004";
const PART_INCOMPATIBLE = "part00000000005";

const KIT = {
  id: KIT_UC_MG,
  name: "独角兽高达",
  brand: "万代",
  grade: "MG",
  scale: "1/100",
  legacyId: "MG-UC-01",
  canonicalId: "bandai-mg-uc-01",
  itemNo: "0198471",
  aliases: ["幼女控"],
};

const PUBLISHED = { id: PART_FUNNEL, title: "独角兽高达 浮游炮改件", status: "published" };
const DRAFT = { id: PART_DRAFT, title: "DRAFT_SECRET 草稿改件", status: "draft" };
const UNKNOWN_STATUS = { id: PART_UNKNOWN, title: "未知状态改件", status: "published" };

function fitRow(overrides: Record<string, unknown> = {}) {
  return {
    partId: PART_FUNNEL,
    kitId: KIT_UC_MG,
    title: PUBLISHED.title,
    name: KIT.name,
    status: "confirmed",
    conditions: "",
    evidence: "作者作品页说明",
    test: null,
    ...overrides,
  };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listBody(items: unknown[]) {
  return { page: 1, perPage: 1000, totalItems: items.length, totalPages: 1, items };
}

interface Captured {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string;
}

function requestUrl(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

function headerValue(headers: HeadersInit | undefined, name: string): string {
  if (!headers) return "";
  const entries =
    headers instanceof Headers
      ? [...headers.entries()]
      : Array.isArray(headers)
        ? headers
        : Object.entries(headers);
  const hit = entries.find(([key]) => key.toLowerCase() === name);
  return hit ? String(hit[1]) : "";
}

/**
 * 模拟 PB HTTP 契约。publishedIds 之外的 id 在“按 id 复核”里不会返回，
 * 用来验证工具的第二道 published 闸。
 */
function fakePb(options: {
  fits: unknown[];
  publishedIds: Set<string>;
  searchItems?: unknown[];
}) {
  const calls: Captured[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input);
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({
      method,
      url,
      headers: { authorization: headerValue(init?.headers, "authorization") },
      body: typeof init?.body === "string" ? init.body : "",
    });

    if (url.pathname === "/api/lemo/part-fits/query") {
      return json(200, { items: options.fits, hasMore: false });
    }
    if (url.pathname.endsWith("/api/collections/kits/records")) {
      return json(200, listBody([KIT]));
    }
    if (url.pathname.endsWith("/api/collections/mod_parts/records")) {
      const filter = url.searchParams.get("filter") ?? "";
      if (filter.includes("title ~")) {
        return json(200, listBody(options.searchItems ?? [PUBLISHED, DRAFT]));
      }
      /* listPublishedPartIds：只把 published 集合里的 id 当成存在 */
      const ids = [...filter.matchAll(/id="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((id) => options.publishedIds.has(id));
      return json(200, listBody(ids.map((id) => ({ id }))));
    }
    return json(404, { message: `unexpected ${url.pathname}` });
  };
  return { calls, fetch: fetchImpl as typeof fetch };
}

function depsFor(overrides: { fits: unknown[]; publishedIds: Set<string>; searchItems?: unknown[] }) {
  return createPartFitDeps({ baseUrl: BASE, fetch: fakePb(overrides).fetch });
}

describe("partfitPb 默认 deps 契约：真实 HTTP 路径 + 已发布闸 + 四态透传", () => {
  it("按机体精确身份查询：拉 kits、查站内适配路由、丢弃草稿与未知状态", async () => {
    const fake = fakePb({
      publishedIds: new Set([PART_FUNNEL, PART_UNKNOWN]),
      fits: [
        fitRow(),
        fitRow({ partId: PART_DRAFT, title: DRAFT.title, status: "unverified" }),
        fitRow({ partId: PART_UNKNOWN, title: UNKNOWN_STATUS.title, status: "verified" }),
      ],
    });
    const out = await findPartFits({ kit: "MG-UC-01" }, createPartFitDeps({ baseUrl: BASE, fetch: fake.fetch }));

    expect(out.status).toBe("ok");
    expect(out.kit).toEqual({ id: KIT_UC_MG, name: "独角兽高达" });
    expect(out.items.map((item) => item.partTitle)).toEqual([PUBLISHED.title]);
    expect(out.items[0].fitStatus).toBe("confirmed");
    const text = JSON.stringify(out);
    expect(text).not.toContain("DRAFT_SECRET");
    expect(text).not.toContain("未知状态改件");

    const kitsCall = fake.calls.find((call) => call.url.pathname.endsWith("/api/collections/kits/records"));
    expect(kitsCall).toBeTruthy();
    expect(kitsCall!.method).toBe("GET");
    expect(kitsCall!.headers.authorization).toBe("");
    /* 只查机体时不应该无谓检索改件标题 */
    expect(
      fake.calls.some(
        (call) =>
          call.url.pathname.endsWith("/api/collections/mod_parts/records") &&
          (call.url.searchParams.get("filter") ?? "").includes("title ~")
      )
    ).toBe(false);

    const fitCall = fake.calls.find((call) => call.url.pathname === "/api/lemo/part-fits/query");
    expect(fitCall).toBeTruthy();
    expect(fitCall!.method).toBe("POST");
    expect(JSON.parse(fitCall!.body)).toEqual({ kitId: KIT_UC_MG });
    expect(fitCall!.headers.authorization).toBe("");
  });

  it("按改件标题精确查询：取 /api/lemo/part-fits/query 的 partId 分支", async () => {
    const fake = fakePb({ publishedIds: new Set([PART_FUNNEL]), fits: [fitRow()] });
    const out = await findPartFits(
      { part: PUBLISHED.title },
      createPartFitDeps({ baseUrl: BASE, fetch: fake.fetch })
    );
    expect(out.status).toBe("ok");
    expect(out.part).toEqual({ id: PART_FUNNEL, title: PUBLISHED.title });

    const searchCall = fake.calls.find(
      (call) =>
        call.url.pathname.endsWith("/api/collections/mod_parts/records") &&
        (call.url.searchParams.get("filter") ?? "").includes("title ~")
    );
    expect(searchCall).toBeTruthy();
    expect(searchCall!.url.searchParams.get("filter")).toContain('status = "published"');
    expect(searchCall!.url.searchParams.get("fields")).toBe("id,title,status");
    expect(searchCall!.headers.authorization).toBe("");

    const fitCall = fake.calls.find((call) => call.url.pathname === "/api/lemo/part-fits/query");
    expect(JSON.parse(fitCall!.body)).toEqual({ partId: PART_FUNNEL });
  });

  it("四态原样消费：confirmed/conditional/unverified/incompatible 不在工具侧改写", async () => {
    const out = await findPartFits(
      { kit: "MG-UC-01" },
      depsFor({
        publishedIds: new Set([PART_FUNNEL, PART_CONDITIONAL, PART_UNKNOWN, PART_INCOMPATIBLE]),
        fits: [
          fitRow({ partId: PART_FUNNEL, status: "confirmed" }),
          fitRow({
            partId: PART_CONDITIONAL,
            title: "有条件改件",
            status: "conditional",
            conditions: "需打磨接口",
            evidence: "说明书",
          }),
          fitRow({ partId: PART_UNKNOWN, title: "未确认改件", status: "unverified", evidence: "" }),
          fitRow({ partId: PART_INCOMPATIBLE, title: "有反证改件", status: "incompatible", evidence: "反证" }),
        ],
      })
    );
    expect(out.status).toBe("ok");
    expect(out.items.map((item) => item.fitStatus)).toEqual([
      "confirmed",
      "conditional",
      "unverified",
      "incompatible",
    ]);
    expect(out.items.find((item) => item.fitStatus === "conditional")?.conditions).toBe("需打磨接口");
    expect(out.items.find((item) => item.fitStatus === "unverified")?.fitStatus).not.toBe("confirmed");
  });

  it("published 复核分批：26 个候选拆成两次 GET，且每次都带 status=\"published\"", async () => {
    const ids = Array.from({ length: 26 }, (_, index) => `part${String(index).padStart(11, "0")}`);
    const fake = fakePb({ publishedIds: new Set(ids), fits: [] });
    const deps = createPartFitDeps({ baseUrl: BASE, fetch: fake.fetch });
    const found = await deps.listPublishedPartIds(ids, new AbortController().signal);
    expect(found).toEqual(ids);
    const calls = fake.calls.filter((call) => call.url.pathname.endsWith("/api/collections/mod_parts/records"));
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.url.searchParams.get("filter")).toContain('status = "published"');
      expect(call.url.searchParams.get("fields")).toBe("id");
    }
  });

  it("草稿改件即使上游漏过滤也不会成为候选", async () => {
    const out = await findPartFits(
      { part: "DRAFT_SECRET 草稿改件" },
      depsFor({
        publishedIds: new Set([PART_FUNNEL]),
        searchItems: [DRAFT],
        fits: [fitRow({ partId: PART_DRAFT, title: DRAFT.title, status: "unverified" })],
      })
    );
    expect(out.status).toBe("empty");
    expect(JSON.stringify(out)).not.toContain("DRAFT_SECRET");
  });
});
