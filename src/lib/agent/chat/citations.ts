import { createReplyStyler } from "../style";
import { citationMarkerNumber } from "@/lib/knowledge/citation-types";
import { createCitationFilter, citationDiagnostics } from "@/lib/knowledge/citations";
import type { AuditCitation } from "@/lib/knowledge/citation-metadata";

function markers(sources: AuditCitation[]) {
  return sources.map(source => citationMarkerNumber(source.marker))
    .filter((n): n is number => n !== null);
}

// 先清洗文本风格，再过滤引用。拼接片段可能形成新编号，最终推送与历史必须完全一致。
export function createReplyStream(
  history: { role: string; content: string }[],
  send: (event: string, data: unknown) => void,
) {
  let text = "";
  const styler = createReplyStyler(history);
  const sendText = (delta: string) => {
    if (delta) {
      text += delta;
      send("text_delta", { text: delta });
    }
  };
  let rawProviderText = "";
  let styledProviderText = "";
  let citationFilter: ReturnType<typeof createCitationFilter> | undefined;

  function startCitations(sources: AuditCitation[]) {
    citationFilter = createCitationFilter(markers(sources));
  }

  function allowCatalog(sources: AuditCitation[]) {
    for (const item of sources) citationFilter?.allow(Number(item.marker.slice(1)));
  }

  function push(delta: string) {
    rawProviderText += delta;
    const styled = styler.push(delta);
    styledProviderText += styled;
    sendText(citationFilter ? citationFilter.push(styled) : styled);
  }

  function finish(done: boolean, citationSources: AuditCitation[], injectedEvidenceCount: number, pick?: string) {
  const styledTail = styler.finish(done);
  styledProviderText += styledTail;
  let tail = styledTail;
  if (citationFilter) {
    tail = citationFilter.push(tail) + citationFilter.flush();
  }
  sendText(tail);
    // 中断时同样只展示已经推送过的合法引用。
  const usedMarkers = new Set(citationFilter ? citationFilter.used() : []);
  const finalCitations = citationSources.filter((citation) => {
    const number = citationMarkerNumber(citation.marker);
    return number !== null && usedMarkers.has(number);
  });
  if (pick) {
    const picks = finalCitations.filter(c => c.sourceId.startsWith("kits/"));
    const chosen = picks.find(c => c.marker === pick);
    if (chosen) {
      for (const kit of picks) kit.section = kit === chosen ? "小乐推荐" : "对比款";
    }
  }
    const diagnostics = citationDiagnostics({
      rawText: rawProviderText,
      styledText: styledProviderText,
      finalText: text,
      validMarkers: markers(citationSources),
      usedMarkers: [...usedMarkers],
      injectedCount: injectedEvidenceCount,
      emittedSources: finalCitations.length,
    });
    return { text, finalCitations, diagnostics };
  }

  return { startCitations, allowCatalog, push, finish, meaningful: () => (text + styler.pending()).trim() };
}
