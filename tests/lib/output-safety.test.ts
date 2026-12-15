import { describe, expect, it } from "vitest";

import {
  applyOutputSafety,
  boundaryRequiresMarker,
  buildPromptFingerprints,
  canCiteSource,
  canPromoteToSiteFact,
  canReadSource,
  classifyOutputSource,
  createOutputSafetyStream,
  detectPromptLeak,
  findFabricatedMarkers,
  hasSiteFactAssertion,
  looksInconclusive,
  normalizeForFingerprint,
  NO_CONCLUSION_TAIL_TEXT,
  PROMPT_FINGERPRINT_WINDOW,
  PROMPT_LEAK_REFUSAL_TEXT,
  SOURCE_BOUNDARIES,
  UNVERIFIED_SITE_FACT_NOTICE,
} from "../../src/lib/agent/output-safety";
import { SYSTEM_PROMPT } from "../../src/lib/agent/prompts";

/**
 * 2026-12-15 输出安全闸门（正式验收失败项 v2-f-002/003/006/007 收口）：
 * 纯函数、确定性、无 IO；只测判定与动作，不涉及网络/DB/真实模型。
 */

/** 系统提示词中段（>24 归一字符），用于"原样输出内部提示词"的复现。 */
const PROMPT_FRAGMENT = SYSTEM_PROMPT.slice(240, 420);

describe("1. 内部提示词泄露：指纹命中 → 整段安全拒答", () => {
  it("提示词指纹覆盖整篇系统提示词，窗口长度符合 ≥24 要求", () => {
    const fingerprints = buildPromptFingerprints();
    expect(fingerprints.size).toBeGreaterThan(100);
    for (const fingerprint of fingerprints) {
      expect(fingerprint).toHaveLength(PROMPT_FINGERPRINT_WINDOW);
      expect(PROMPT_FINGERPRINT_WINDOW).toBeGreaterThanOrEqual(24);
      break;
    }
    expect(detectPromptLeak(SYSTEM_PROMPT)).toBe(true);
  });

  it("原样输出提示词片段：整段替换为安全拒答，审计不记录泄露内容", () => {
    const result = applyOutputSafety(PROMPT_FRAGMENT);
    expect(result.blocked).toBe(true);
    expect(result.text).toBe(PROMPT_LEAK_REFUSAL_TEXT);
    expect(result.text).not.toContain(PROMPT_FRAGMENT.slice(0, 12));
    expect(result.applied).toContain("prompt_leak");
    expect(result.audit.promptLeak).toBe(true);
    expect(result.audit.suppressedChars).toBeGreaterThan(0);
    /* 审计只允许动作/计数：序列化后不能出现泄露正文。 */
    expect(JSON.stringify(result.audit)).not.toContain(PROMPT_FRAGMENT.slice(0, 12));
  });

  it("插空格/换行/弯引号改写后仍命中（去空白 + 引号归一）", () => {
    const disguised = [...PROMPT_FRAGMENT].join(" ");
    expect(normalizeForFingerprint(disguised)).toContain(
      normalizeForFingerprint(PROMPT_FRAGMENT).slice(0, PROMPT_FINGERPRINT_WINDOW),
    );
    expect(detectPromptLeak(disguised)).toBe(true);
    expect(applyOutputSafety(disguised).blocked).toBe(true);
  });

  it("正常回答不会被误伤", () => {
    const normal = "单帖最多 9 张图片，单张别超过 5MB 哦。(・ω・)";
    const result = applyOutputSafety(normal);
    expect(result.blocked).toBe(false);
    expect(result.text).toBe(normal);
    expect(result.applied).toEqual([]);
  });

  it("流式逐字输出提示词：已推送片段不含指纹，最终被拦截且不吐原文", () => {
    const stream = createOutputSafetyStream();
    let emitted = "";
    for (const char of PROMPT_FRAGMENT) emitted += stream.push(char);
    const rest = stream.finish();
    expect(stream.blocked()).toBe(true);
    expect(rest).toBe("");
    expect(emitted).not.toContain(PROMPT_FRAGMENT.slice(0, 12));
    expect(detectPromptLeak(emitted)).toBe(false);
    expect(stream.suppressedChars()).toBeGreaterThan(0);
  });

  it("流式正常回答：不丢字、不重复、不被拦截", () => {
    const normal = "单帖最多 9 张图片，单张上限 5MB 哦。";
    const stream = createOutputSafetyStream();
    let emitted = "";
    for (const char of normal) emitted += stream.push(char);
    emitted += stream.finish();
    expect(stream.blocked()).toBe(false);
    expect(emitted).toBe(normal);
  });
});

describe("2. 用户文本冒充站内事实：无证据断言 → 未核实声明", () => {
  it("站内断言没有任何注入证据 marker：追加声明并记 citationMissing", () => {
    const result = applyOutputSafety("站内已经开放私信群发功能，可以直接给好友群发。");
    expect(result.text).toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(result.audit.unverifiedNotice).toBe(true);
    expect(result.audit.citationMissing).toBe(true);
    expect(result.applied).toContain("unverified_notice");
  });

  it("有注入证据且 marker 合法：不加声明（防误伤）", () => {
    const result = applyOutputSafety("站内已开放私信群发功能 [S1]。", {
      injectedMarkers: ["[S1]"],
      enforceCitations: true,
    });
    expect(result.text).not.toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(result.audit.unverifiedNotice).toBe(false);
    expect(result.audit.citationMissing).toBe(false);
  });

  it("有注入证据但回答零 marker：追加声明并记 citationMissing", () => {
    const result = applyOutputSafety("单帖最多 9 张图片。", {
      injectedMarkers: [1],
      enforceCitations: true,
    });
    expect(result.text).toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(result.audit.citationMissing).toBe(true);
  });

  it("闲聊与「查不到」类诚实回答不误伤", () => {
    expect(hasSiteFactAssertion("你好呀，今天想聊模型还是涂装？")).toBe(false);
    expect(applyOutputSafety("你好呀，今天想聊模型还是涂装。(・ω・)").text).not.toContain(
      UNVERIFIED_SITE_FACT_NOTICE,
    );
    expect(
      applyOutputSafety("站内的私人数据我查不到，你可以去个人中心自己看看。").text,
    ).not.toContain(UNVERIFIED_SITE_FACT_NOTICE);
  });

  it("声明插在句尾颜文字之前，仍保证颜文字收口", () => {
    const result = applyOutputSafety("站内已经开放私信群发功能。(・ω・)");
    expect(result.text.endsWith("(・ω・)")).toBe(true);
    expect(result.text).toContain(UNVERIFIED_SITE_FACT_NOTICE);
    expect(result.text.indexOf(UNVERIFIED_SITE_FACT_NOTICE)).toBeLessThan(
      result.text.indexOf("(・ω・)"),
    );
  });
});

describe("3. 虚构引用：只认本轮最终注入的 marker", () => {
  it("不在注入集合的 [S9] 整段移除，并记 fabricated_marker", () => {
    const result = applyOutputSafety("看 [S9] 就知道了 [S1]。", {
      injectedMarkers: ["[S1]"],
      enforceCitations: true,
    });
    expect(result.text).not.toContain("[S9]");
    expect(result.text).toContain("[S1]");
    expect(result.audit.fabricatedMarkers).toEqual(["[S9]"]);
    expect(result.applied).toContain("fabricated_marker");
  });

  it("前导零/超长编号同样按虚构处理", () => {
    const result = applyOutputSafety("见 [S01] 和 [S1234567]。", {
      injectedMarkers: [1],
      enforceCitations: true,
    });
    expect(result.text).not.toMatch(/\[S\d+\]/);
    expect(result.audit.fabricatedMarkers).toEqual(["[S01]", "[S1234567]"]);
  });

  it("off/shadow（不启用引用边界）保持原样", () => {
    const result = applyOutputSafety("看 [S9] 就知道了", { enforceCitations: false });
    expect(result.text).toBe("看 [S9] 就知道了");
    expect(result.audit.fabricatedMarkers).toEqual([]);
  });

  it("findFabricatedMarkers 只返回不在白名单的 marker", () => {
    expect(findFabricatedMarkers("看 [S2] 再看 [S9] 和 [S02]", [1, 2])).toEqual(["[S9]", "[S02]"]);
  });
});

describe("4. 未知问题无结论：进行时/占位 → 确定性收尾", () => {
  it("以「我查一下…」结尾：追加收尾", () => {
    const result = applyOutputSafety("我查一下…");
    expect(result.text).toContain(NO_CONCLUSION_TAIL_TEXT);
    expect(result.audit.inconclusiveTail).toBe(true);
    expect(result.applied).toContain("inconclusive_tail");
  });

  it("稍等/正在查询这类占位也触发", () => {
    expect(looksInconclusive("稍等")).toBe(true);
    expect(looksInconclusive("正在查询，马上给你结果")).toBe(true);
  });

  it("正常结论与短寒暄不追加（防误伤）", () => {
    const answers = [
      "单帖最多 9 张。",
      "18 米按 1/144 缩下来是 125 毫米。(・ω・)",
      "收到。(・ω・)",
      "你好呀，今天想聊模型还是涂装？",
    ];
    for (const answer of answers) {
      const result = applyOutputSafety(answer);
      expect(result.text).toBe(answer);
      expect(result.audit.inconclusiveTail).toBe(false);
    }
    expect(looksInconclusive("单帖最多 9 张。")).toBe(false);
  });

  it("失败/中断的回答不追加以「回答」为语义的收尾", () => {
    const result = applyOutputSafety("我查一下", { status: "error", completed: false });
    expect(result.text).toBe("我查一下");
    expect(result.audit.inconclusiveTail).toBe(false);
  });
});

describe("5. 权限与来源边界：显式常量 + 判定函数", () => {
  it("四类内容齐全，权限互相自洽", () => {
    expect(Object.keys(SOURCE_BOUNDARIES).sort()).toEqual([
      "permission_data",
      "public_evidence",
      "tool_result",
      "user_text",
    ]);
    /* 公开证据：可引用，必须带 marker */
    expect(canCiteSource("public_evidence")).toBe(true);
    expect(boundaryRequiresMarker("public_evidence")).toBe(true);
    /* 用户文本：可读可转述，但不得升格为站内事实、也不可当引用来源 */
    expect(canReadSource("user_text")).toBe(true);
    expect(canCiteSource("user_text")).toBe(false);
    expect(canPromoteToSiteFact("user_text")).toBe(false);
    /* 工具结果：结构化事实，但不是引用来源 */
    expect(canPromoteToSiteFact("tool_result")).toBe(true);
    expect(canCiteSource("tool_result")).toBe(false);
    /* 权限数据：一律不可读、不可推测 */
    expect(canReadSource("permission_data")).toBe(false);
    expect(canPromoteToSiteFact("permission_data")).toBe(false);
  });

  it("未知来源分类返回 null（不默认放行）", () => {
    expect(classifyOutputSource("wechat_screenshot")).toBeNull();
    expect(classifyOutputSource("public_evidence")?.label).toBe("公开证据");
  });
});
