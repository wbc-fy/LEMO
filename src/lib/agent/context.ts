import "server-only";

import { SYSTEM_PROMPT } from "./prompts";
import type { ChatMessage } from "./providers/types";

export type HistoryRow = { role: string; content: string };

const CHAR_BUDGET = 8000; // ≈8K tokens（CJK 一字约一 token）
const MAX_TURNS = 12; // 最近 6 轮

/** 历史截断：从新往旧取，超预算即停；system + 历史 + 本轮用户消息。 */
export function buildContextMessages(history: HistoryRow[], userText: string): ChatMessage[] {
  const picked: HistoryRow[] = [];
  let used = userText.length;
  for (let i = history.length - 1; i >= 0 && picked.length < MAX_TURNS; i--) {
    const r = history[i];
    if (r.role !== "user" && r.role !== "assistant") continue;
    if (used + r.content.length > CHAR_BUDGET) break;
    used += r.content.length;
    picked.unshift(r);
  }
  return [
    { role: "system", content: SYSTEM_PROMPT },
    ...picked.map((r) => ({ role: r.role as "user" | "assistant", content: r.content })),
    { role: "user", content: userText },
  ];
}