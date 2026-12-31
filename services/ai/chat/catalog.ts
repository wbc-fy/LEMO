import { resolveProvider } from "../providers";
import type { AgentProvider } from "../providers/types";

type CatalogRequest<I> = {
  catalog: {
    setQuestion(question:string,history:string):void;
    tagVocabulary():Promise<string[]>;
    setIntent(intent:I):void;
  };
  signal: AbortSignal;
  question: string;
  history: { role: string; content: string }[];
  send: (event: string, data: unknown) => void;
  onStart: () => void;
  onUsage: (usage: { input: number; output: number }) => void;
};

type Plan = {web:boolean; candidateNames:string[]; styleMust:string[]};
export function createCatalogPlanner<I extends Plan, S>({
  enabled, cachedIntent, rememberIntent, searchWeb, extractIntent,
}: {
  enabled(question:string):boolean;
  cachedIntent(question:string):I | undefined;
  rememberIntent(question:string,intent:I):void;
  searchWeb(question:string,signal:AbortSignal):Promise<S[]>;
  extractIntent(provider:AgentProvider, question:string, signal:AbortSignal, options:{
    env:NodeJS.ProcessEnv; vocabulary:string[]; snippets:S[]; onUsage:CatalogRequest<I>["onUsage"];
  }):Promise<I | null>;
}) {
  /** 规划器和原生工具共享同一轮问题。缓存命中不启动标签模型，也不增加用量。 */
  return async function prepareCatalog({ catalog, signal, question, history, send, onStart, onUsage }: CatalogRequest<I>) {
    catalog.setQuestion(
      question,
      history.filter((m) => m.role === "user").map((m) => m.content).join("\n"),
    );
    if (!enabled(question)) return;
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
  };
}
