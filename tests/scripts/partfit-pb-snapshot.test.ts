import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * 只读 PB 快照脚本的 CLI 契约测试（本地假 PB，不需要真实 PocketBase 二进制）。
 *
 * 锁住：默认不连接、只发 GET、字段最小投影、token 不落输出、sha256 可复算、
 * --parts published/all 的过滤口径、URL 内嵌凭据被拒绝。
 */

const SCRIPT = fileURLToPath(new URL("../../scripts/partfit-pb-snapshot.mjs", import.meta.url));

const KIT = {
  id: "kit000000000001",
  name: "独角兽高达",
  grade: "MG",
  scale: "1/100",
  brand: "万代",
  legacyId: "MG-UC-01",
  canonicalId: "bandai-mg-uc-01",
  itemNo: "0198471",
  aliases: ["幼女控"],
  intro: "PRIVATE_INTRO_SHOULD_NOT_LEAK",
  authorId: "PRIVATE_AUTHOR_SHOULD_NOT_LEAK",
};
const PUBLISHED = { id: "part00000000001", title: "浮游炮改件", status: "published", glbKey: "PRIVATE_KEY" };
const DRAFT = { id: "part00000000002", title: "DRAFT_SECRET", status: "draft" };

interface Call {
  method: string;
  path: string;
  authorization: string;
}

let server: Server;
let baseUrl = "";
let calls: Call[] = [];

function send(response: import("node:http").ServerResponse, body: unknown) {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    calls.push({
      method: request.method ?? "",
      path: url.pathname,
      authorization: String(request.headers.authorization ?? ""),
    });
    if (url.pathname.endsWith("/api/collections/kits/records")) {
      return send(response, { page: 1, perPage: 200, totalItems: 1, totalPages: 1, items: [KIT] });
    }
    if (url.pathname.endsWith("/api/collections/mod_parts/records")) {
      const filter = url.searchParams.get("filter") ?? "";
      const items = filter.includes('status = "published"') ? [PUBLISHED] : [PUBLISHED, DRAFT];
      return send(response, { page: 1, perPage: 200, totalItems: items.length, totalPages: 1, items });
    }
    response.writeHead(404, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ message: "unexpected" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  calls = [];
});

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[]): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, PARTFIT_PB_URL: "", PARTFIT_PB_TOKEN: "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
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

describe("partfit-pb-snapshot CLI", () => {
  it("显式 --pb-url 才连接；只发 GET；字段最小投影；sha256 可复算", async () => {
    const result = await run(["--pb-url", baseUrl]);
    expect(result.code).toBe(0);
    const snapshot = JSON.parse(result.stdout);
    expect(snapshot.schema).toBe("lemo.partfit.pb-snapshot/1");
    expect(snapshot.source.pbUrl).toBe(baseUrl);
    expect(snapshot.source.tokenUsed).toBe(false);
    expect(snapshot.counts).toEqual({ kits: 1, mod_parts: 1 });
    expect(snapshot.data.kits).toEqual([
      {
        id: KIT.id,
        name: KIT.name,
        grade: KIT.grade,
        scale: KIT.scale,
        brand: KIT.brand,
        legacyId: KIT.legacyId,
        canonicalId: KIT.canonicalId,
        itemNo: KIT.itemNo,
        aliases: KIT.aliases,
      },
    ]);
    expect(snapshot.data.mod_parts).toEqual([
      { id: PUBLISHED.id, title: PUBLISHED.title, status: "published" },
    ]);
    expect(result.stdout).not.toContain("PRIVATE_INTRO_SHOULD_NOT_LEAK");
    expect(result.stdout).not.toContain("PRIVATE_AUTHOR_SHOULD_NOT_LEAK");
    expect(result.stdout).not.toContain("PRIVATE_KEY");
    expect(snapshot.sha256).toBe(
      createHash("sha256").update(JSON.stringify(snapshot.data), "utf8").digest("hex")
    );
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.every((call) => call.authorization === "")).toBe(true);
  });

  it("--token 只进 Authorization 头，不落输出；--parts all 才含草稿", async () => {
    const result = await run(["--pb-url", baseUrl, "--token", "tk-secret-value", "--parts", "all"]);
    expect(result.code).toBe(0);
    const snapshot = JSON.parse(result.stdout);
    expect(snapshot.source.tokenUsed).toBe(true);
    expect(snapshot.source.partStatusFilter).toBe("all");
    expect(snapshot.counts.mod_parts).toBe(2);
    expect(snapshot.data.mod_parts.map((row: { status: string }) => row.status).sort()).toEqual([
      "draft",
      "published",
    ]);
    expect(result.stdout).not.toContain("tk-secret-value");
    expect(calls.some((call) => call.authorization === "tk-secret-value")).toBe(true);
  });

  it("缺少 --pb-url 时默认不连接，退出码 2", async () => {
    const result = await run([]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("缺少 --pb-url");
    expect(calls).toEqual([]);
  });

  it("拒绝 URL 内嵌凭据，避免 token/密码进快照或日志", async () => {
    const result = await run(["--pb-url", baseUrl.replace("http://", "http://user:pass@")]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("不得包含用户名/密码");
    expect(calls).toEqual([]);
  });
});
