import type PocketBase from "pocketbase";
import { stripEmoji } from "../style";
import { PHOTO_MARK, CABINET_MARK } from "@lemo/mascot/memory";

export type StoredMessage = { id: string; role: string; content: string; citations?: unknown };

export async function readChatHistory(pb: PocketBase, cid: string): Promise<StoredMessage[]> {
  const stored = await pb.collection("agent_messages").getFullList({
    filter: pb.filter("conversationId = {:cid}", { cid }),
    sort: "created",
  });
  return stored.map((r) => ({
    id: String(r.id),
    citations: r.citations,
    role: String(r.role),
    content: String(r.content ?? ""),
  }));
}

// 重新生成只能用最后一条服务端问题。新回答保存成功后，才可删除它后面的旧回答。
function resolveRegenerateTarget(
  rows: StoredMessage[],
): { question: string; answerIds: string[]; before: StoredMessage[] } | null {
  const relevant = rows.filter((row) => row.role === "user" || row.role === "assistant");
  let questionIndex = -1;
  for (let i = relevant.length - 1; i >= 0; i -= 1) {
    if (relevant[i].role === "user") {
      questionIndex = i;
      break;
    }
  }
  if (questionIndex === -1) return null;
  const question = relevant[questionIndex].content.trim();
  if (!question) return null;
  /* 前端 regenerate 会移除本轮问题之后的**全部** assistant 占位（含多次失败）。
     服务端必须同范围删除，否则多次失败后重新加载历史会出现前端已删、服务端仍留的旧回答。 */
  const answerIds = relevant
    .slice(questionIndex + 1)
    .filter((row) => row.role === "assistant")
    .map((row) => row.id);
  return { question, answerIds, before: relevant.slice(0, questionIndex) };
}

export function prepareHistory(rows: StoredMessage[], message: string, regenerate: boolean) {
  const target = regenerate ? resolveRegenerateTarget(rows) : null;
  if (regenerate && !target) return { error: "missing" } as const;
  if (target && (target.question.startsWith(PHOTO_MARK) || target.question.startsWith(CABINET_MARK))) {
    return { error: "attachment" } as const;
  }
  const before = target ? target.before : rows;
  return {
    prior: before.at(-1),
    question: target?.question ?? message,
    supersededIds: target?.answerIds ?? [],
    // 问题单独注入预算，历史回答移除表情，避免影响新回答的风格。
    history: before.map(row => ({
      role: row.role, content: row.role === "assistant" ? stripEmoji(row.content) : row.content,
    })),
  };
}
