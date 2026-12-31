// @vitest-environment node
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import * as legacy from "../../scripts/green-review.mjs";
import * as protocol from "../../scripts/lib/green-protocol.mjs";
import * as worker from "../../services/moderation/green-review.mjs";
import * as shared from "../../services/moderation/green-protocol.mjs";

const text = vi.hoisted(() => vi.fn());
vi.mock("@alicloud/green20220302", () => ({
  default: {
    default: class { textModerationPlusWithOptions = text; },
    TextModerationPlusRequest: class {
      constructor(payload: object) { Object.assign(this, payload); }
    },
  },
}));
vi.mock("@alicloud/openapi-core", () => ({ default: { $OpenApiUtil: { Config: class {} } } }));
vi.mock("ali-oss", () => ({ default: class { constructor() { throw Error("禁止访问真实存储"); } } }));

afterEach(() => {
  vi.unstubAllGlobals();
  text.mockReset();
});

it("原脚本和协议路径直接复用同一实现，导入不启动审核", async () => {
  for (const key of ["detector","once","run","reviewDelay","verdict","failureKind"] as const)
    expect(legacy[key]).toBe(worker[key]);
  for (const key of ["once","verdict","failureKind"] as const)
    expect(protocol[key]).toBe(shared[key]);
  expect(await legacy.run({})).toBe("off");
  expect(text).not.toHaveBeenCalled();
});

it("拒绝将审核凭据发到指定网址", async () => {
  await expect(legacy.run({ LEMO_AI_REVIEW:"relaxed",LEMO_GREEN_TARGET:"https://example.invalid" })).rejects.toThrow("config");
});

it.each([[undefined,8090],["cn",8090],["global",8787]] as const)("沿用 %s 原 PB 领取与回写协议，命中风险不取图、不重试", async (target,port) => {
  const token = "x".repeat(32);
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    expect(url).toBe(`http://127.0.0.1:${port}/api/lemo/internal/green`);
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { "X-Lemo-Green": token } });
    const body = JSON.parse(String(options.body));
    calls.push(body);
    return Response.json({ result: body.action === "claim"
      ? { text: "合成正文", ticket: "t", nonce: "n", images: 1, expires: Date.now() + 60000 }
      : { state: "manual" } });
  });
  text.mockResolvedValue({ statusCode: 200, body: { code: 200, requestId: "mock", data: { riskLevel: "high" } } });
  expect(await legacy.run({ LEMO_AI_REVIEW: "relaxed", LEMO_GREEN_WORKER_TOKEN: token,
    LEMO_GREEN_TARGET: target, LEMO_GREEN_ID: "mock", LEMO_GREEN_SECRET: "mock" })).toBe("manual");
  expect(text).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ service: "ugc_moderation_byllm_pro", serviceParameters: JSON.stringify({ content: "合成正文" }) }),
    expect.objectContaining({ autoretry: false, maxAttempts: 1 }),
  );
  expect(calls).toEqual([{ action: "claim" }, { action: "finish", ticket: "t", nonce: "n", results: ["manual"], error: false }]);
});

it("独立打包只需旧命令和两份服务模块，关闭时 --watch 立即退出", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const dir = mkdtempSync(join(root, ".green-package-"));
  try {
    for (const file of ["scripts/green-review.mjs", "services/moderation/green-review.mjs", "services/moderation/green-protocol.mjs"]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(join(root, file), join(dir, file));
    }
    const child = spawnSync(process.execPath, ["scripts/green-review.mjs", "--watch"], {
      cwd: dir, windowsHide: true, timeout: 15000, encoding: "utf8",
      env: { NODE_ENV: "test", SystemRoot: process.env.SystemRoot, LEMO_AI_REVIEW: "off" },
    });
    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toBe("");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 20000);
