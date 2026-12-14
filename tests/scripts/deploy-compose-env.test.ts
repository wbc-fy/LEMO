/**
 * R-12 复审 / R-11：compose 环境变量透传断言。
 *
 * 背景：compose 的 `.env` 只做插值、**不自动透传**进容器——服务器 `.env` 里写了
 * `LEMO_LIMIT_*` / `LEMO_MEDIA_MAX_*`，若 `docker-compose.yml` 的 pocketbase
 * environment 段没列同名行，容器里 `$os.getenv` 读到的就是空串（静默回落到代码
 * 默认值），运营以为调了阈值实际没调。本测试把"配置里确实出现这些键"钉死。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** R-12 复审：限流阈值 + 窗口缩放（后者仅测试用） */
const LIMIT_KEYS = [
  "LEMO_LIMIT_COMMENT_PER_MIN",
  "LEMO_LIMIT_COMMENT_TARGET_PER_HOUR",
  "LEMO_LIMIT_DM_PER_MIN",
  "LEMO_LIMIT_DM_PEER_PER_HOUR",
  "LEMO_LIMIT_FOLLOW_PER_HOUR",
  "LEMO_LIMIT_FOLLOW_TARGET_PER_HOUR",
  "LEMO_LIMIT_REPORT_PER_DAY",
  "LEMO_LIMIT_REPORT_TARGET_PER_DAY",
  "LEMO_LIMIT_WINDOW_SCALE",
];

/** R-11：用户媒体配额上限 */
const MEDIA_KEYS = ["LEMO_MEDIA_MAX_BYTES", "LEMO_MEDIA_MAX_FILES"];

/** 2026-12-14：灰度 / 费用上限 / 索引预期必须透传到 web 容器。 */
const WEB_AGENT_KEYS = [
  "LEMO_KNOWLEDGE_GRAY_PERCENT",
  "LEMO_KNOWLEDGE_GRAY_ALLOWLIST",
  "LEMO_KNOWLEDGE_GRAY_SALT",
  "LEMO_AI_SPEND_CAP_CNY",
  "LEMO_AI_INPUT_PRICE_CNY_PER_1K",
  "LEMO_AI_OUTPUT_PRICE_CNY_PER_1K",
  "LEMO_KNOWLEDGE_EXPECT_INDEX_VERSION",
  "LEMO_KNOWLEDGE_EXPECT_CONFIG_SHA256",
  "LEMO_KNOWLEDGE_EXPECT_ENGINE",
];

function read(relative: string): string {
  return fs.readFileSync(path.join(root, relative), "utf8");
}

/** 只取 pocketbase 服务块（截至下一个顶层服务 backup） */
function pocketbaseBlock(compose: string): string {
  const start = compose.indexOf("\n  pocketbase:");
  const end = compose.indexOf("\n  backup:");
  expect(start, "docker-compose.yml 缺少 pocketbase 服务").toBeGreaterThan(-1);
  expect(end, "docker-compose.yml 缺少 backup 服务（用于切分服务块）").toBeGreaterThan(start);
  return compose.slice(start, end);
}

/** 只取 web 服务块（截至 worker 注释） */
function webBlock(compose: string): string {
  const start = compose.indexOf("\n  web:");
  const end = compose.indexOf("\n  # ---- M1-d", start);
  expect(start, "docker-compose.yml 缺少 web 服务").toBeGreaterThan(-1);
  expect(end, "docker-compose.yml 缺少 web 之后的切分注释").toBeGreaterThan(start);
  return compose.slice(start, end);
}

describe("compose 环境变量透传（R-12 复审）", () => {
  const compose = read("docker-compose.yml");
  const block = pocketbaseBlock(compose);

  it.each([...LIMIT_KEYS, ...MEDIA_KEYS])("pocketbase 服务透传 %s", (key) => {
    /* 形如 `      KEY: ${KEY:-}`，缺了插值写法也算没透传 */
    const pattern = new RegExp(
      "^\\s+" + key + ": \\$\\{" + key + ":-[^}]*\\}$",
      "m",
    );
    expect(block).toMatch(pattern);
  });

  it(".env.production.example 提供全部同名键（留空 = 默认值）", () => {
    const example = read(".env.production.example");
    for (const key of [...LIMIT_KEYS, ...MEDIA_KEYS]) {
      expect(example, `${key} 未在 .env.production.example 中声明`).toMatch(
        new RegExp("^" + key + "=.*$", "m"),
      );
    }
  });
});

describe("空回落与灰度/费用 env 透传（2026-12-14）", () => {
  const compose = read("docker-compose.yml");
  const example = read(".env.production.example");
  const web = webBlock(compose);

  it("回落模型用 `-` 语义：显式置空保持空，不回落到默认模型", () => {
    expect(web).toContain("LEMO_AI_FALLBACK_MODEL: ${LEMO_AI_FALLBACK_MODEL-}");
    expect(web).not.toContain("${LEMO_AI_FALLBACK_MODEL:-");
    expect(example).toMatch(/^LEMO_AI_FALLBACK_MODEL=$/m);
  });

  it.each(WEB_AGENT_KEYS)("web 服务透传 %s", (key) => {
    const pattern = new RegExp("^\\s+" + key + ": \\$\\{" + key + ":-[^}]*\\}$", "m");
    expect(web).toMatch(pattern);
  });

  it(".env.production.example 提供灰度/费用/索引预期同名键", () => {
    for (const key of WEB_AGENT_KEYS) {
      expect(example, `${key} 未在 .env.production.example 中声明`).toMatch(
        new RegExp("^" + key + "=.*$", "m"),
      );
    }
  });
});
