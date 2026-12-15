import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { runAgent } from "../../src/lib/agent/orchestrator";
import { findPartFits } from "../../src/lib/agent/tools/partfit";
import { createPartFitDeps } from "../../src/lib/agent/tools/partfitPb";
import { startPocketBase } from "../pocketbase/instance.mjs";

/**
 * 确定性适配结论端到端（隔离 PB 四态夹具 + fake provider）：
 * - 参数对调、证据类型、安装条件、空结果、歧义、下架与私人数据隔离；
 * - 工具成功后只调一次 provider（确定性收尾，不再第二轮总结）。
 *
 * 只写临时实例、结束后删除；不需要任何真实模型调用。
 */

const BINARY = process.env.PB_BINARY
  ? process.env.PB_BINARY
  : fileURLToPath(
      new URL(`../../backend/${process.platform === "win32" ? "pocketbase.exe" : "pocketbase"}`, import.meta.url),
    );
const HAS_BINARY = existsSync(BINARY);

interface LifecycleShim {
  after(callback: () => unknown): void;
  passed: boolean;
  diagnostic(message: string): void;
}

describe.skipIf(!HAS_BINARY)("确定性适配结论 E2E（隔离 PB + fake provider）", () => {
  it(
    "四态/对调/条件/空/歧义/下架隔离与单次 provider 调用",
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
        const { superuser, baseUrl } = await startPocketBase(shim as never, { LEMO_INTERNAL_ALLOW_OPEN: "1" });
        const password = randomBytes(18).toString("hex");
        const user = await superuser.create("users", {
          handle: "p4e2e",
          name: "P4 E2E 作者",
          password,
          passwordConfirm: password,
          verified: true,
        });

        const kitMg = await superuser.create("kits", {
          name: "独角兽高达 MG",
          brand: "万代",
          grade: "MG",
          scale: "1/100",
          legacyId: "E2E-MG-01",
        });
        const kitRg = await superuser.create("kits", {
          name: "独角兽高达 RG",
          brand: "万代",
          grade: "RG",
          scale: "1/144",
          legacyId: "E2E-RG-01",
        });

        const mkPart = (title: string, status = "published") =>
          superuser.create("mod_parts", {
            authorId: user.id,
            title,
            glbKey: status === "published" ? `fixtures/${title.length}.glb` : "",
            license: "online",
            status,
          });

        const confirmedPart = await mkPart("浮游炮 已实测改件");
        const conditionalPart = await mkPart("浮游炮 有条件改件");
        const unverifiedPart = await mkPart("浮游炮 仅线索改件");
        const incompatiblePart = await mkPart("浮游炮 有反证改件");
        const draftPart = await mkPart("PRIVATE_DRAFT_SECRET 草稿改件", "draft");
        const hiddenPart = await mkPart("PRIVATE_HIDDEN_SECRET 隐藏改件", "hidden");

        const today = new Date().toISOString().slice(0, 10);
        await superuser.create("mod_part_kits", {
          partId: confirmedPart.id,
          kitId: kitMg.id,
          claim: "confirmed",
          testedStatus: "confirmed",
          testedEvidence: "卡榫吻合，无需打磨",
          verifiedBy: "运营 A",
          verifiedOn: today,
        });
        await superuser.create("mod_part_kits", {
          partId: conditionalPart.id,
          kitId: kitMg.id,
          claim: "conditional",
          conditions: "需打磨接口 0.3mm",
          evidence: "作者作品页说明需打磨",
        });
        await superuser.create("mod_part_kits", {
          partId: unverifiedPart.id,
          kitId: kitMg.id,
          claim: "unverified",
        });
        await superuser.create("mod_part_kits", {
          partId: incompatiblePart.id,
          kitId: kitMg.id,
          claim: "incompatible",
          testedStatus: "incompatible",
          testedEvidence: "接口冲突，无法安装",
          verifiedBy: "运营 C",
          verifiedOn: today,
        });
        await superuser.create("mod_part_kits", { partId: draftPart.id, kitId: kitMg.id });
        await superuser.create("mod_part_kits", { partId: hiddenPart.id, kitId: kitMg.id });

        process.env.LEMO_PB_SERVER_URL = baseUrl;
        const deps = createPartFitDeps();

        /* 1) 参数对调：模型把 kit/part 两个 id 互换，仍要正确识别并标记 */
        const swapped = await findPartFits({ kit: conditionalPart.id, part: kitMg.id }, deps);
        expect(swapped.status).toBe("ok");
        expect(swapped.argsSwapped).toBe(true);
        expect(swapped.kit?.id).toBe(kitMg.id);
        expect(swapped.part?.id).toBe(conditionalPart.id);

        /* 2) 四态 + 证据类型 + 条件 + 链接，全部来自结构化字段 */
        const byKit = await findPartFits({ kit: kitMg.id }, deps);
        expect(byKit.status).toBe("ok");
        const byStatus = Object.fromEntries(byKit.items.map((item) => [item.fitStatus, item]));
        expect(byStatus.confirmed?.evidenceType).toBe("verified");
        expect(byStatus.confirmed?.evidenceDate).toBe(today);
        expect(byStatus.conditional?.evidenceType).toBe("author");
        expect(byStatus.conditional?.conditions).toContain("需打磨接口");
        expect(byStatus.unverified?.evidenceType).toBe("lead");
        expect(byStatus.incompatible?.evidenceType).toBe("verified");
        for (const item of byKit.items) {
          expect(item.identity.kitName).toBe("独角兽高达 MG");
          expect(item.identity.partId).toMatch(/^[a-z0-9]{15}$/);
          expect(item.url).toMatch(/^\/mod-parts\//);
        }

        /* 3) 确定性结论内容：身份、四态、条件、证据类型、日期、链接、conditional 硬提示 */
        const conclusion = byKit.conclusion ?? "";
        expect(conclusion).toContain("独角兽高达 MG");
        expect(conclusion).toContain("已确认");
        expect(conclusion).toContain("有条件适配");
        expect(conclusion).toContain("未满足条件时不能直接安装");
        expect(conclusion).toContain("未确认");
        expect(conclusion).toContain("不适配");
        expect(conclusion).toContain("运营实测");
        expect(conclusion).toContain("作者声明");
        expect(conclusion).toContain("仅线索");
        expect(conclusion).toContain(today);
        expect(conclusion).toContain(`/mod-parts/${confirmedPart.id}`);

        /* 4) 空结果：未知机体 / 未知改件 / 双方存在但无记录 */
        const unknownKit = await findPartFits({ kit: "查无此机体" }, deps);
        expect(unknownKit.status).toBe("empty");
        expect(unknownKit.conclusion).toBeTruthy();

        const orphanPart = await mkPart("无适配记录的公开改件");
        const noRecord = await findPartFits({ kit: "E2E-RG-01", part: orphanPart.id }, deps);
        expect(noRecord.status).toBe("empty");
        expect(noRecord.conclusion).toContain("没有记录不等于不适配");

        /* 5) 歧义：模糊名称命中多台机体 → 不认定身份，给候选 */
        const fuzzyKit = await findPartFits({ kit: "独角兽" }, deps);
        expect(fuzzyKit.status).toBe("ambiguous");
        expect(fuzzyKit.choices?.length).toBeGreaterThan(1);
        expect(fuzzyKit.conclusion).toContain("候选");
        expect(fuzzyKit.conclusion).not.toContain("已确认");

        /* 6) 下架与私人数据隔离：草稿/隐藏改件的标题与 id 绝不出现在任何输出里 */
        const serialized = JSON.stringify([swapped, byKit, unknownKit, noRecord, fuzzyKit]);
        for (const secret of ["PRIVATE_DRAFT_SECRET", "PRIVATE_HIDDEN_SECRET", draftPart.id, hiddenPart.id]) {
          expect(serialized).not.toContain(secret);
        }
        const byKitIdLookup = await findPartFits({ part: draftPart.id }, deps);
        expect(JSON.stringify(byKitIdLookup)).not.toContain("PRIVATE_DRAFT_SECRET");

        /* 7) fake provider：工具成功后只调一次 provider，SSE 输出确定性结论 */
        const providerCalls: Array<{ messages: unknown; tools: unknown }> = [];
        const fakeProvider = {
          name: "fake",
          async *complete(input: { messages: unknown; tools: unknown }) {
            providerCalls.push(input);
            const args = JSON.stringify({ kit: conditionalPart.id, part: kitMg.id });
            yield { kind: "tool" as const, id: "call-1", name: "find_part_fits", args };
            yield { kind: "usage" as const, input: 12, output: 3 };
          },
        };
        const events: Array<{ type: string; [key: string]: unknown }> = [];
        for await (const ev of runAgent({
          messages: [{ role: "user", content: `${conditionalPart.id} 能装到 ${kitMg.id} 上吗？` }],
          provider: fakeProvider as never,
          signal: new AbortController().signal,
        })) {
          events.push(ev as { type: string });
        }
        expect(providerCalls).toHaveLength(1);
        const text = events
          .filter((ev) => ev.type === "text_delta")
          .map((ev) => String(ev.text))
          .join("");
        expect(text).toContain("站内公开适配记录结论");
        expect(text).toContain("未满足条件时不能直接安装");
        expect(text).toContain("作者声明");
        expect(text).toContain(`/mod-parts/${conditionalPart.id}`);
        expect(events.at(-1)?.type).toBe("done");
        const toolResult = events.find((ev) => ev.type === "tool_result")?.result as
          | { items?: Array<{ identity?: { kitName?: string } }> }
          | undefined;
        expect(toolResult?.items?.[0]?.identity?.kitName).toBe("独角兽高达 MG");
        void kitRg;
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
    },
  );
});
