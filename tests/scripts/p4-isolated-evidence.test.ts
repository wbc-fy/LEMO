import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 隔离库证据脚本的 CLI 契约测试（不需要真实 PocketBase）。
 *
 * 锁住三件最容易出事的性质：
 * 1. **只允许回环**：--pb-url 指到非本机地址必须直接拒绝，绝不把写操作发到生产；
 * 2. **读路径最小投影**：dump-kits 只导出身份字段，不把 intro/作者/私有字段带进快照；
 * 3. **取证口径**：query-fits 逐组 POST /api/lemo/part-fits/query，
 *    并把 status/claim/test/conditions 原样落到输出，用于审计文档引用。
 */

const SCRIPT = fileURLToPath(new URL("../../scripts/p4-isolated-evidence.mjs", import.meta.url));

interface Call {
  method: string;
  path: string;
  authorization: string;
  body: string;
}

let server: Server;
let baseUrl = "";
let calls: Call[] = [];

const KIT = {
  id: "kit000000000001",
  name: "RX-78-2 高达",
  brand: "BANDAI",
  grade: "RG",
  scale: "1/144",
  legacyId: "2101510",
  /* 下面两个字段不该进快照（最小投影） */
  intro: "PRIVATE_INTRO_SHOULD_NOT_LEAK",
  authorId: "PRIVATE_AUTHOR_SHOULD_NOT_LEAK",
};

const BUILD_MODEL = {
  id: "bm0000000000001",
  modelId: "2101510",
  name: "展示层夹具",
  series: "RG",
  layout: { PRIVATE: "SHOULD_NOT_LEAK" },
};

const PART = { id: "part00000000001", title: "P4 证据夹具 · RG 肩甲延长件（运营实测样本）", status: "published" };

function json(response: import("node:http").ServerResponse, body: unknown) {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    let body = "";
    request.on("data", (chunk) => {
      body += String(chunk);
    });
    request.on("end", () => {
      calls.push({
        method: request.method ?? "",
        path: url.pathname,
        authorization: String(request.headers.authorization ?? ""),
        body,
      });
      if (url.pathname === "/api/collections/kits/records") {
        /* findFirst（filter）与 dump-kits（不带 filter）都回同一条夹具行，够验证契约。 */
        return json(response, { page: 1, perPage: 1, totalItems: 1, totalPages: 1, items: [KIT] });
      }
      if (url.pathname === "/api/collections/build_models/records") {
        return json(response, { page: 1, perPage: 500, totalItems: 1, totalPages: 1, items: [BUILD_MODEL] });
      }
      if (url.pathname === "/api/collections/mod_parts/records") {
        return json(response, { page: 1, perPage: 1, totalItems: 1, totalPages: 1, items: [PART] });
      }
      if (url.pathname === "/api/lemo/part-fits/query") {
        const parsed = JSON.parse(body || "{}") as { kitId?: string; partId?: string };
        const status = parsed.partId ? "conditional" : "confirmed";
        return json(response, {
          items: [
            {
              partId: PART.id,
              title: PART.title,
              author: "夹具设计师",
              kitId: parsed.kitId ?? "kit000000000001",
              name: KIT.name,
              status,
              conditions: status === "conditional" ? "需打磨接口" : "",
              claim: status,
              evidence: "https://example.com/evidence",
              test: { by: "ops-p4", date: "2026-12-14", evidence: "https://example.com/tested" },
            },
          ],
          hasMore: false,
        });
      }
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ message: "unexpected" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("p4-isolated-evidence CLI", () => {
  it("--help 打印用法且不发任何请求", async () => {
    calls = [];
    const result = await run(["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("127.0.0.1 / ::1 / localhost");
    expect(calls).toEqual([]);
  });

  it("拒绝非回环 --pb-url：绝不把写操作发到生产", async () => {
    calls = [];
    for (const url of ["https://pb.example.com", "http://10.0.0.8:8090", "http://192.168.1.5:8090"]) {
      const result = await run(["seed", "--pb-url", url, "--token", "tk"]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain("非本机地址");
    }
    expect(calls).toEqual([]);
  });

  it("缺少 --token / 未知参数 / 未知子命令都以退出码 2 拒绝", async () => {
    expect((await run(["seed", "--pb-url", baseUrl])).code).toBe(2);
    expect((await run(["dump-kits", "--pb-url", baseUrl, "--token", "tk", "--nope"])).code).toBe(2);
    expect((await run(["--pb-url", baseUrl, "--token", "tk"])).code).toBe(2);
  });

  it("dump-kits 只导出身份字段，且全部是 GET", async () => {
    calls = [];
    const result = await run(["dump-kits", "--pb-url", baseUrl, "--token", "tk-secret"]);
    expect(result.code).toBe(0);
    const snapshot = JSON.parse(result.stdout);
    expect(snapshot.counts).toEqual({ kits: 1, build_models: 1 });
    expect(snapshot.kits).toEqual([
      {
        id: KIT.id,
        name: KIT.name,
        brand: KIT.brand,
        grade: KIT.grade,
        scale: KIT.scale,
        legacyId: KIT.legacyId,
      },
    ]);
    expect(snapshot.build_models).toEqual([
      { id: BUILD_MODEL.id, modelId: BUILD_MODEL.modelId, name: BUILD_MODEL.name, series: BUILD_MODEL.series },
    ]);
    expect(result.stdout).not.toContain("PRIVATE_INTRO_SHOULD_NOT_LEAK");
    expect(result.stdout).not.toContain("PRIVATE_AUTHOR_SHOULD_NOT_LEAK");
    expect(result.stdout).not.toContain("SHOULD_NOT_LEAK");
    expect(result.stdout).not.toContain("tk-secret");
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.every((call) => call.authorization === "tk-secret")).toBe(true);
  });

  it("query-fits 逐组 POST 取证，并把 status/claim/test/conditions 原样落输出", async () => {
    calls = [];
    const result = await run(["query-fits", "--pb-url", baseUrl, "--token", "tk"]);
    expect(result.code).toBe(0);
    const evidence = JSON.parse(result.stdout);
    const posts = calls.filter((call) => call.path === "/api/lemo/part-fits/query");
    /* 8 组按 kitId 查 + 1 次按 partId 查多行形态 */
    expect(posts.length).toBe(9);
    expect(posts.every((call) => call.method === "POST")).toBe(true);
    expect(evidence.byKit.length).toBe(8);
    expect(evidence.summary.total).toBe(8);
    expect(evidence.summary.statuses.confirmed).toBe(8);
    expect(evidence.byKit[0].observed).toMatchObject({
      status: "confirmed",
      claim: "confirmed",
      test: { by: "ops-p4", date: "2026-12-14", evidence: "https://example.com/tested" },
      conditions: "",
    });
    expect(evidence.byPart.partKey).toBe("pA");
    expect(evidence.byPart.count).toBe(1);
    expect(evidence.byPart.items[0]).toMatchObject({ status: "conditional", conditions: "需打磨接口" });
    /* 每次按 kitId 取证只带一个键，证明没有把 partId/kitId 混发。 */
    expect(Object.keys(JSON.parse(posts[0].body))).toEqual(["kitId"]);
    expect(Object.keys(JSON.parse(posts[8].body))).toEqual(["partId"]);
  });
});
