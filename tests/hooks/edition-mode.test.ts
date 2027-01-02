import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { accountMode } from "@lemo/auth/edition";

const dir = "backend/pb_hooks/";
const source = readFileSync(dir + "_edition.js", "utf8");

it("所有钩子只通过统一入口解释发行与配对配置", () => {
  const readers = readdirSync(dir).filter(file => file.endsWith(".js") &&
    /LEMO_(EDITION|SHARED_ACCOUNT)/.test(readFileSync(dir + file, "utf8")));
  expect(readers).toEqual(["_edition.js"]);
});

it.each(["", "legacy", "cn", "CN", "unknown"])("后端和网页的配对能力一致，未知发行值保持限制 %s", edition => {
  const env: Record<string, string> = { LEMO_EDITION: edition };
  const module = { exports: {} as Record<string, () => boolean> };
  runInNewContext(source, { module, $os: { getenv: (key: string) => env[key] ?? "" } });
  for (const shared of ["", "0", "1", "true", "1 "]) {
    env.LEMO_SHARED_ACCOUNT = shared;
    const mode = accountMode(edition, shared, "pocketbase");
    expect(module.exports.pairedSite()).toBe(mode === "paired");
    expect(module.exports.toolsOnly()).toBe(mode === "tools");
    expect(module.exports.sharingEnabled()).toBe(shared === "1");
    expect(module.exports.isCn()).toBe(edition === "cn");
    expect(module.exports.domestic()).toBe(!!edition && edition !== "legacy");
  }
});
