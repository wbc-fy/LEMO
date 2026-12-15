import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { findPartFits } from "../../src/lib/agent/tools/partfit";
import { createPartFitDeps } from "../../src/lib/agent/tools/partfitPb";
import { startPocketBase } from "../pocketbase/instance.mjs";

/**
 * 默认工具路径真库联调（隔离 PocketBase，随机回环端口 + 临时目录）。
 *
 * 目的：验证 registry 的默认依赖链 `findPartFits(..., createPartFitDeps())`
 * 真的能拉到 kits / mod_parts / 站内适配路由，并确认草稿改件不会出现在结果里。
 * 夹具只写入临时实例，结束后删除；不接触生产库。
 *
 * 运行前提：`backend/pocketbase.exe`（或 PB_BINARY）存在且版本与 backend/Dockerfile 一致。
 * 二进制缺失时整组跳过（CI 无二进制也能跑 npm test），不会被当成通过的真库证据。
 */

const BINARY = process.env.PB_BINARY
  ? process.env.PB_BINARY
  : fileURLToPath(
      new URL(`../../backend/${process.platform === "win32" ? "pocketbase.exe" : "pocketbase"}`, import.meta.url)
    );
const HAS_BINARY = existsSync(BINARY);

interface LifecycleShim {
  after(callback: () => unknown): void;
  passed: boolean;
  diagnostic(message: string): void;
}

describe.skipIf(!HAS_BINARY)("find_part_fits 默认 deps 真库联调（隔离 PB）", () => {
  it(
    "默认 deps 拉到 kits/parts 与适配路由；草稿改件绝不出现",
    { timeout: 240_000 },
    async () => {
      const cleanups: Array<() => unknown> = [];
      let serverLog = "";
      const shim: LifecycleShim = {
        after(callback) {
          cleanups.push(callback);
        },
        passed: true,
        diagnostic(message) {
          serverLog += `\n${message}`;
        },
      };

      const previousServerUrl = process.env.LEMO_PB_SERVER_URL;
      try {
        const { superuser, baseUrl } = await startPocketBase(shim as never, {
          LEMO_INTERNAL_ALLOW_OPEN: "1",
        });

        const password = randomBytes(18).toString("hex");
        const user = await superuser.create("users", {
          handle: "p4fixture",
          name: "P4 夹具作者",
          password,
          passwordConfirm: password,
          verified: true,
        });
        const kit = await superuser.create("kits", {
          name: "独角兽高达",
          brand: "万代",
          grade: "MG",
          scale: "1/100",
          legacyId: "MG-UC-01",
        });
        const published = await superuser.create("mod_parts", {
          authorId: user.id,
          title: "独角兽高达 浮游炮改件",
          /* 发布触发器要求有图或 glbKey；夹具用非 ticket 形态的键，避免绑定上传任务 */
          glbKey: "fixtures/p4-published.glb",
          license: "online",
          status: "published",
        });
        const draft = await superuser.create("mod_parts", {
          authorId: user.id,
          title: "DRAFT_SECRET 草稿改件",
          license: "online",
          status: "draft",
        });
        await superuser.create("mod_part_kits", { partId: published.id, kitId: kit.id });
        await superuser.create("mod_part_kits", { partId: draft.id, kitId: kit.id });

        /* 默认依赖走 pbBase()：在创建默认客户端之前把内部基址指向隔离实例 */
        process.env.LEMO_PB_SERVER_URL = baseUrl;

        const byKit = await findPartFits({ kit: "MG-UC-01" }, createPartFitDeps());
        expect(byKit.status).toBe("ok");
        expect(byKit.kit).toEqual({ id: kit.id, name: "独角兽高达" });
        expect(byKit.items.map((item) => item.partTitle)).toEqual(["独角兽高达 浮游炮改件"]);
        expect(byKit.items[0].fitStatus).toBe("unverified");
        expect(JSON.stringify(byKit)).not.toContain("DRAFT_SECRET");

        const byExactPart = await findPartFits(
          { part: "独角兽高达 浮游炮改件" },
          createPartFitDeps()
        );
        expect(byExactPart.status).toBe("ok");
        expect(byExactPart.part).toEqual({ id: published.id, title: "独角兽高达 浮游炮改件" });
        expect(JSON.stringify(byExactPart)).not.toContain("DRAFT_SECRET");

        const byFuzzyPart = await findPartFits({ part: "浮游炮" }, createPartFitDeps());
        expect(byFuzzyPart.status).toBe("ambiguous");
        expect(byFuzzyPart.part).toBeUndefined();
        expect(byFuzzyPart.choices?.map((choice) => choice.id)).toContain(published.id);
        expect(JSON.stringify(byFuzzyPart)).not.toContain("DRAFT_SECRET");

        const byDraftTitle = await findPartFits({ part: "DRAFT_SECRET 草稿改件" }, createPartFitDeps());
        expect(byDraftTitle.status).toBe("empty");
        expect(JSON.stringify(byDraftTitle)).not.toContain("DRAFT_SECRET");

        /* 只读快照脚本：对隔离实例跑一次，验证字段投影、sha256 与 token 不落输出 */
        const snapshotScript = fileURLToPath(
          new URL("../../scripts/partfit-pb-snapshot.mjs", import.meta.url)
        );
        const runSnapshot = (...extra: string[]) =>
          execFileSync(
            process.execPath,
            [snapshotScript, "--pb-url", baseUrl, "--token", superuser.token, ...extra],
            { cwd: process.cwd(), encoding: "utf8", timeout: 60_000 }
          );

        const publishedSnapshot = runSnapshot();
        expect(publishedSnapshot).not.toContain(superuser.token);
        const publishedJson = JSON.parse(publishedSnapshot);
        expect(publishedJson.schema).toBe("lemo.partfit.pb-snapshot/1");
        expect(publishedJson.counts).toEqual({ kits: 1, mod_parts: 1 });
        expect(publishedJson.data.mod_parts.map((row: { id: string }) => row.id)).toEqual([published.id]);
        expect(publishedJson.data.kits[0]).toEqual({
          id: kit.id,
          name: "独角兽高达",
          grade: "MG",
          scale: "1/100",
          brand: "万代",
          legacyId: "MG-UC-01",
          canonicalId: "",
          itemNo: "",
          aliases: [],
        });
        expect(publishedJson.sha256).toBe(
          createHash("sha256").update(JSON.stringify(publishedJson.data), "utf8").digest("hex")
        );

        const allSnapshot = JSON.parse(runSnapshot("--parts", "all"));
        expect(allSnapshot.source.partStatusFilter).toBe("all");
        expect(allSnapshot.data.mod_parts.map((row: { id: string }) => row.id).sort()).toEqual(
          [published.id, draft.id].sort()
        );
        expect(allSnapshot.data.mod_parts.find((row: { id: string }) => row.id === draft.id)?.status).toBe(
          "draft"
        );
      } catch (error) {
        if (serverLog) console.error(serverLog);
        throw error;
      } finally {
        if (previousServerUrl === undefined) delete process.env.LEMO_PB_SERVER_URL;
        else process.env.LEMO_PB_SERVER_URL = previousServerUrl;
        for (const cleanup of cleanups.reverse()) {
          try {
            await cleanup();
          } catch {
            /* 清理失败不掩盖断言结果 */
          }
        }
      }
    }
  );
});
