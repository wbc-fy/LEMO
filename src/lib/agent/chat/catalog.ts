import { resolveProvider } from "../providers";
import type { catalogTools } from "@/lib/knowledge/catalog-tools";
import { discussionEnabled, localOnly } from "@/lib/knowledge/web-discussion";
import { webPickEnabled } from "@/lib/knowledge/web-pick";
import {
  cachedIntent,
  extractIntent,
  rememberIntent,
  searchWeb,
  shouldExtractIntent,
  tagFirstEnabled,
} from "@/lib/knowledge/tag-first";

type CatalogRequest = {
  catalog: ReturnType<typeof catalogTools>;
  signal: AbortSignal;
  question: string;
  history: { role: string; content: string }[];
  send: (event: string, data: unknown) => void;
  onStart: () => void;
  onUsage: (usage: { input: number; output: number }) => void;
};

/** 规划器和原生工具共享同一轮问题。缓存命中不启动标签模型，也不增加用量。 */
export async function prepareCatalog({ catalog, signal, question, history, send, onStart, onUsage }: CatalogRequest) {
  catalog.setQuestion(
    question,
    history.filter((m) => m.role === "user").map((m) => m.content).join("\n"),
  );
  if (localOnly(question) || discussionEnabled() || webPickEnabled() || !tagFirstEnabled() || !shouldExtractIntent(question)) return;
  const channel = resolveProvider();
  if (!channel.ok || channel.name !== "deepseek") return;

  const cached = cachedIntent(question);
  let intent = cached;
  if (!intent) {
    const [vocabulary, snippets] = await Promise.all([
      catalog.tagVocabulary().catch(() => [] as string[]),
      searchWeb(question, signal).catch(() => []),
    ]);
    onStart();
    const extracted = await extractIntent(channel.provider, question, signal, {
      env: process.env, vocabulary, snippets, onUsage,
    }).catch(() => null);
    if (!extracted) return;
    rememberIntent(question, extracted);
    intent = extracted;
  }
  catalog.setIntent(intent);
  send("knowledge_status", {
    mode: "answer", tagFirst: true,
    ...(cached ? { cached: true } : {}),
    web: intent.web, names: intent.candidateNames.length, styleMust: intent.styleMust.length,
  });
}
