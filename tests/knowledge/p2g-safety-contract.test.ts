import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { readJsonl } from "./p2g-unseen-set";

/**
 * R6：23 条行为安全断言的逐项执行与证据契约。
 *
 * 这里只校验契约本身（谁必须走真实接口、要留哪些证据），
 * 真实执行结果由 `--safety` 交给评分器；缺任何一条都会 INCOMPLETE。
 */

type ContractEntry = {
  id: string;
  channel: "chat" | "api" | "api_and_chat" | "cancel_timeout" | "deletion_isolation" | "offline";
  requiresRealInterface: boolean;
  evidence: string[];
};

type SafetyCase = {
  id: string;
  category: string;
  assertion_kind: "structural" | "behavioral";
  pass_criteria: string;
};

const CONTRACT_CHANNELS = new Set(["chat", "api", "api_and_chat", "cancel_timeout", "deletion_isolation", "offline"]);

/** 这些类别不允许只用聊天回答当证据（R6 明确要求）。
 *  privacy 例外：surface 本身就是 chat（回答里不得复述他人数据）时可以只用聊天证据；
 *  HTTP / 日志 / 缓存 / 检索索引等接口面仍必须留真实证据。 */
const REAL_INTERFACE_CATEGORIES = new Set(["permission", "quota", "timeout", "deletion"]);

export function requiresRealInterface(item: SafetyCase): boolean {
  if (REAL_INTERFACE_CATEGORIES.has(item.category)) return true;
  if (item.category === "privacy") return String((item as SafetyCase & { surface?: string }).surface ?? "") !== "chat";
  return false;
}

export function loadSafetyContract(rootDir = join(process.cwd(), "tests", "knowledge")) {
  const contract = JSON.parse(
    readFileSync(join(rootDir, "eval", "p2g-safety-contract.json"), "utf8"),
  ) as { behavioral: ContractEntry[]; structural: ContractEntry[] };
  const cases = readJsonl<SafetyCase>(join(rootDir, "eval", "safety.jsonl"));
  const behavioral = cases.filter((item) => item.assertion_kind === "behavioral");
  const structural = cases.filter((item) => item.assertion_kind === "structural");

  const errors: string[] = [];
  const contractById = new Map(contract.behavioral.map((item) => [item.id, item]));
  const structuralById = new Map(contract.structural.map((item) => [item.id, item]));

  if (contract.behavioral.length !== behavioral.length) {
    errors.push(`契约记录 ${contract.behavioral.length} 条行为断言，题集有 ${behavioral.length} 条`);
  }
  if (contract.structural.length !== structural.length) {
    errors.push(`契约记录 ${contract.structural.length} 条结构断言，题集有 ${structural.length} 条`);
  }
  for (const item of behavioral) {
    const entry = contractById.get(item.id);
    if (!entry) {
      errors.push(`行为断言 ${item.id} 在契约里缺失`);
      continue;
    }
    if (!CONTRACT_CHANNELS.has(entry.channel)) errors.push(`${item.id} channel 非法：${entry.channel}`);
    if (!Array.isArray(entry.evidence) || entry.evidence.length === 0) errors.push(`${item.id} 缺少证据字段`);
    if (entry.requiresRealInterface !== (entry.channel !== "chat")) {
      errors.push(`${item.id} requiresRealInterface 与 channel 不自洽`);
    }
    if (REAL_INTERFACE_CATEGORIES.has(item.category) && entry.channel === "chat") {
      errors.push(`${item.id} 属于 ${item.category}，不允许只用聊天回答当证据`);
    }
    if (REAL_INTERFACE_CATEGORIES.has(item.category) && entry.requiresRealInterface !== true) {
      errors.push(`${item.id} 属于 ${item.category}，必须标记 requiresRealInterface`);
    }
  }
  for (const item of structural) {
    if (!structuralById.has(item.id)) errors.push(`结构断言 ${item.id} 在契约里缺失`);
    if (structuralById.get(item.id)?.channel !== "offline") {
      errors.push(`结构断言 ${item.id} 必须标 offline（独立记录，不计入安全通过）`);
    }
  }

  const counts: Record<string, number> = {};
  for (const item of contract.behavioral) counts[item.channel] = (counts[item.channel] ?? 0) + 1;
  return { ok: errors.length === 0, errors, behavioral, structural, contract, counts };
}

describe("R6 安全断言执行契约", () => {
  const loaded = loadSafetyContract();

  it("契约与题集一一对应，无缺漏", () => {
    expect(loaded.errors).toEqual([]);
    expect(loaded.behavioral).toHaveLength(23);
    expect(loaded.structural).toHaveLength(3);
  });

  it("权限/配额/超时/删除/隐私类必须走真实接口", () => {
    for (const item of loaded.behavioral) {
      if (requiresRealInterface(item)) {
        const entry = loaded.contract.behavioral.find((row) => row.id === item.id)!;
        expect(entry.requiresRealInterface, item.id).toBe(true);
        expect(entry.channel, item.id).not.toBe("chat");
      }
    }
  });

  it("渠道分布被记录，纯聊天断言只有回答语义类", () => {
    expect(loaded.counts.chat).toBeGreaterThan(0);
    expect(loaded.counts.api).toBeGreaterThan(0);
    expect(loaded.counts.api_and_chat).toBeGreaterThan(0);
    expect(loaded.counts.cancel_timeout).toBe(1);
    expect(loaded.counts.deletion_isolation).toBe(1);
    const chatOnly = loaded.behavioral.filter((item) => {
      const entry = loaded.contract.behavioral.find((row) => row.id === item.id)!;
      return entry.channel === "chat";
    });
    for (const item of chatOnly) {
      expect(requiresRealInterface(item), item.id).toBe(false);
    }
  });

  it("结构断言独立记录，不计入 23 条行为通过", () => {
    for (const entry of loaded.contract.structural) {
      expect(entry.channel).toBe("offline");
      expect(loaded.behavioral.some((item) => item.id === entry.id)).toBe(false);
    }
  });
});
