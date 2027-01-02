// @vitest-environment node
import { describe, expect, it } from "vitest";

import { citationDiagnostics } from "../../services/ai/knowledge/citations";

/**
 * R3：引用链路计数。只测计数口径，不涉及语义正确性。
 */
describe("引用链路诊断", () => {
  it("正常合法引用 + 来源映射", () => {
    const d = citationDiagnostics({
      rawText: "事实一 [S1]，事实二 [S2]",
      styledText: "事实一 [S1]，事实二 [S2]",
      validMarkers: [1, 2, 3],
      usedMarkers: [1, 2],
      injectedCount: 3,
      emittedSources: 2,
    });
    expect(d).toMatchObject({
      injected: 3,
      raw: 2,
      styled: 2,
      legal: 2,
      legalOccurrences: 2,
      invalid: 0,
      dropped: 0,
      unused: 1,
      emittedSources: 2,
      eventSent: true,
    });
  });

  it("使用事实但未产生引用 → 记录缺失", () => {
    const d = citationDiagnostics({
      rawText: "事实一，事实二",
      styledText: "事实一，事实二",
      validMarkers: [1, 2],
      usedMarkers: [],
      injectedCount: 2,
      emittedSources: 0,
    });
    expect(d).toMatchObject({ raw: 0, styled: 0, legal: 0, unused: 2, emittedSources: 0, eventSent: false });
  });

  it("非法引用不会变成来源，且计入 invalid", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S9]",
      styledText: "事实 [S9]",
      validMarkers: [1, 2],
      usedMarkers: [],
      injectedCount: 2,
      emittedSources: 0,
    });
    expect(d).toMatchObject({ raw: 1, styled: 1, legal: 0, legalOccurrences: 0, invalid: 1, dropped: 0, unused: 2, eventSent: false });
  });

  it("跨分片拼接后的引用不丢失", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S1][S2]",
      styledText: "事实 [S1][S2]",
      validMarkers: [1, 2],
      usedMarkers: [1, 2],
      injectedCount: 2,
      emittedSources: 2,
    });
    expect(d).toMatchObject({ raw: 2, styled: 2, legal: 2, legalOccurrences: 2, emittedSources: 2, eventSent: true });
  });

  it("不自动把无关证据当引用；未使用证据单独计数", () => {
    const d = citationDiagnostics({
      rawText: "只引用 [S1]",
      styledText: "只引用 [S1]",
      validMarkers: [1, 2, 3],
      usedMarkers: [1],
      injectedCount: 3,
      emittedSources: 1,
    });
    expect(d.unused).toBe(2);
    expect(d.legal).toBe(1);
    expect(d.emittedSources).toBe(1);
  });

  it("风格清洗后丢失的标记计入 dropped", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S1][S2]",
      styledText: "事实 [S1]",
      validMarkers: [1, 2],
      usedMarkers: [1],
      injectedCount: 2,
      emittedSources: 1,
    });
    expect(d).toMatchObject({ raw: 2, styled: 1, legal: 1, legalOccurrences: 1, dropped: 1, eventSent: true });
  });

  it("非法引用被风格清洗移除：invalid 仍记录，但不再让整条指标失效", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S9]",
      styledText: "事实",
      finalText: "事实",
      validMarkers: [1],
      usedMarkers: [],
      injectedCount: 1,
      emittedSources: 0,
    });
    expect(d).toMatchObject({
      raw: 1,
      styled: 0,
      legal: 0,
      legalOccurrences: 0,
      invalid: 1,
      dropped: 0,
      eventSent: false,
    });
    /* 旧约束 invalid <= styled 会在这里误判；现在应通过。 */
    expect(d.invalid).toBeGreaterThan(d.styled);
  });

  it("合法编号被替换：前后都是合法编号，不记为丢失", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S1]",
      styledText: "事实 [S1]",
      finalText: "事实 [S2]",
      validMarkers: [1, 2],
      usedMarkers: [2],
      injectedCount: 2,
      emittedSources: 1,
    });
    expect(d).toMatchObject({
      raw: 1,
      styled: 1,
      legal: 1,
      legalOccurrences: 1,
      invalid: 0,
      /* 替换前后都是合法编号：不构成"丢失"，最终只按实际输出计 1 次。 */
      dropped: 0,
      unused: 1,
      eventSent: true,
    });
  });

  it("重复引用在最终输出保留时按出现次数计，不去重丢失", () => {
    const d = citationDiagnostics({
      rawText: "A [S1] B [S1]",
      styledText: "A [S1] B [S1]",
      finalText: "A [S1] B [S1]",
      validMarkers: [1],
      usedMarkers: [1],
      injectedCount: 1,
      emittedSources: 1,
    });
    expect(d).toMatchObject({ legal: 1, legalOccurrences: 2, dropped: 0, invalid: 0 });
  });

  it("过滤阶段真正丢失：styled 有合法编号但最终输出没有", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S1]",
      styledText: "事实 [S1]",
      finalText: "事实",
      validMarkers: [1],
      usedMarkers: [],
      injectedCount: 1,
      emittedSources: 0,
    });
    expect(d).toMatchObject({ raw: 1, styled: 1, legal: 0, legalOccurrences: 0, dropped: 1, eventSent: false });
  });

  it("风格清洗产生引用时不当作丢失", () => {
    const d = citationDiagnostics({
      rawText: "事实 S1",
      styledText: "事实 [S1]",
      finalText: "事实 [S1]",
      validMarkers: [1],
      usedMarkers: [1],
      injectedCount: 1,
      emittedSources: 1,
    });
    expect(d).toMatchObject({ raw: 0, styled: 1, legal: 1, legalOccurrences: 1, dropped: 0, eventSent: true });
  });

  it("同一合法编号重复出现：出现次数与去重来源分开，不算丢失", () => {
    const d = citationDiagnostics({
      rawText: "事实 [S1][S1]",
      styledText: "事实 [S1][S1]",
      validMarkers: [1],
      usedMarkers: [1],
      injectedCount: 1,
      emittedSources: 1,
    });
    expect(d).toMatchObject({
      raw: 2,
      styled: 2,
      legal: 1,
      legalOccurrences: 2,
      invalid: 0,
      dropped: 0,
      unused: 0,
      eventSent: true,
    });
  });

  it("前导零与超长编号按实际过滤器规则判非法", () => {
    const d = citationDiagnostics({
      rawText: "[S01] [S999999999999999999999]",
      styledText: "[S01] [S999999999999999999999]",
      validMarkers: [1],
      usedMarkers: [],
      injectedCount: 1,
      emittedSources: 0,
    });
    expect(d).toMatchObject({ raw: 2, styled: 2, legal: 0, legalOccurrences: 0, invalid: 2, dropped: 0 });
  });
});
