import { readCabinet } from "@/lib/agent/cabinet";
import { toolsOnly } from "@/lib/api/core/site-routing";
import { readMemory } from "@/lib/agent/memory";
import { readChatRequest, resolvePageContext } from "@/lib/agent/chat/request";
import { prepareHistory, readChatHistory, type StoredMessage } from "../../../../../services/ai/chat/history";
import { createReplyStream } from "../../../../../services/ai/chat/citations";
import { chatEvents, chatResponse } from "../../../../../services/ai/chat/events";
import { chatSettlement } from "@/lib/agent/chat/usage";
import { normalizeAgentPhoto, personalContext, withMemory, type PersonalData } from "../../../../../services/ai/personal";
import { addKitThumbnail } from "@/lib/knowledge/kit-thumbnails";
import PocketBase from "pocketbase";
import { NextResponse } from "next/server";

import { bearerFrom, pbBase, verifyBearer } from "@/lib/agent/auth";
import { attachInternalKey } from "@/lib/agent/pbInternal";
import { buildContextMessages } from "@/lib/agent/context";
import { prepareCatalog } from "@/lib/agent/chat/catalog";
import { answerWithEvidence, collectEvidence, type AnswerEvidence } from "../../../../../services/ai/chat/evidence";
import { expGain } from "@/lib/agent/level";
import { runAgent } from "@/lib/agent/orchestrator";
import { ANSWER_CAPABILITY_PROMPT } from "@/lib/agent/prompts";
import { consumeQuota } from "@/lib/agent/quota";
import { resolveAgentProvider } from "@/lib/agent/providers";
import { interpretKitQuestion } from "@/lib/agent/interpret";
import { plannedProvider } from "@/lib/knowledge/catalog-planner";
import { siteKnowledge } from "@/lib/knowledge/site-kits";
import { catalogTools, CATALOG_PROMPT } from "@/lib/knowledge/catalog-tools";
import { liveEnabled, retrievePublic } from "@/lib/knowledge/live";
import { ProviderError, type ProviderTiming, type UsageState } from "@/lib/agent/providers/types";
import type { ChatMessage } from "@/lib/agent/providers/types";
import { resolveKnowledgeConfig } from "@/lib/knowledge/config";
import { toClientCitations, type AuditCitation } from "@/lib/knowledge/citation-metadata";
import { estimateTokens, renderEvidenceBlock } from "@/lib/knowledge/evidence";
import { emptyKnowledgeMetrics, type KnowledgeMetrics } from "@/lib/knowledge/metrics";
import { looksLikePureCalculation } from "@/lib/knowledge/routing";
import { runKnowledgeTurn } from "@/lib/knowledge/turn";
import { rateLimitResponse } from "@/lib/server/rateLimit";

/** 纯计算任务：不检索、直接走工具链（保守判定，误判方向是"仍然检索"）。 */
const CALCULATION_SKIP_REASON = "pure_calculation";

const MAX_CONCURRENT = Math.max(1, Number(process.env.LEMO_AI_MAX_CONCURRENT ?? 2) || 2);
const TIMEOUT_MS = Math.max(5_000, Number(process.env.LEMO_AI_TIMEOUT_MS ?? 60_000) || 60_000);

let active = 0;
const PROCESS_STARTED_AT = new Date().toISOString();
let maxActive = 0;
let maxActiveSince = PROCESS_STARTED_AT;
const perUser = new Map<string, number>();
const inflight = new Set<string>();

function releaseSlot(uid: string, flightKey: string) {
  active = Math.max(0, active - 1);
  const n = (perUser.get(uid) ?? 1) - 1;
  if (n <= 0) perUser.delete(uid);
  else perUser.set(uid, n);
  inflight.delete(flightKey);
}

/** POST /api/agent/chat —— SSE 流式对话。Caddy 主域已对 /api/agent/* 绕过 encode。 */
export async function POST(req: Request) {
  if (toolsOnly || process.env.LEMO_AGENT_ENABLED !== "true") {
    return NextResponse.json({ ok: false, error: "小乐对话尚未开放，先去工具箱玩玩" }, { status: 503 });
  }
  const token = bearerFrom(req);
  if (!token) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  const bearer = await verifyBearer(token);
  if (bearer.kind === "unreachable") {
    return NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 });
  }
  if (bearer.kind === "invalid") {
    return NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 });
  }
  const uid = bearer.uid;
  /* R-06：登录后按 uid 限流，防同一账号高频打模型/吃全局额度。 */
  const limited = rateLimitResponse(req, "agent-chat", 12, 60_000, uid);
  if (limited) return limited;

  const parsed = await readChatRequest(req);
  if (parsed instanceof NextResponse) return parsed;
  const { privateTurn, label, isRegen } = parsed;
  const { conversationId, requestId, message, image, cabinet } = parsed.data;

  const flightKey = `${uid}:${requestId}`;
  if (inflight.has(flightKey)) {
    return NextResponse.json({ ok: false, error: "这条问题正在回答中" }, { status: 409 });
  }
  if (active >= MAX_CONCURRENT || (perUser.get(uid) ?? 0) >= 1) {
    return NextResponse.json({ ok: false, error: "小乐正在忙，稍等一下再问" }, { status: 429 });
  }

  /* 并发槽在第一个 await 之前同步预占：否则「检查 → 扣额度 → 建会话」之间
     的多个 await 会让同用户并发请求全部通过，单人 1 / 全局 2 形同虚设。
     任何提前 return 或流结束都走 releaseSlot，保证不泄漏。 */
  active += 1;
  if (active > maxActive) {
    maxActive = active;
    maxActiveSince = new Date().toISOString();
  }
  perUser.set(uid, (perUser.get(uid) ?? 0) + 1);
  inflight.add(flightKey);
  let handedOff = false;
  const release = () => releaseSlot(uid, flightKey);

  try {
    /* 每请求独立 PB 实例带用户 token：不给 SSR 共享单例设会话（pocketbase.ts:82 教义） */
    const pb = new PocketBase(pbBase());
    pb.authStore.save(token, { id: uid, collectionId: "users", collectionName: "users" });
    /* P2-E：citations 是服务端可信元数据，不能由浏览器直写 PB 伪造。
       agent-citations.pb.js 只放行带内部凭证的写入；这里给本服务端的 PB 请求补头。 */
    attachInternalKey(pb);

    /* 先确认会话归属、再扣额度：此前先扣后校验，会话不属于本人（404）时额度白扣。
       新会话在额度通过后才创建，避免额度拒绝时留下空会话。 */
    let cid = conversationId ?? null;
    if (cid) {
      try {
        await pb.collection("agent_conversations").getOne(cid);
      } catch {
        return NextResponse.json({ ok: false, error: "会话不存在或不属于你" }, { status: 404 });
      }
    }

    const personal: PersonalData = {};
    if (image) {
      try { personal.image = await normalizeAgentPhoto(image); }
      catch { return NextResponse.json({ ok:false, error:"图片无法读取，请换一张清晰照片" }, {status:400}); }
    }
    if (cabinet) {
      try { personal.cabinet = cabinet.physical ? cabinet : await readCabinet(pb, uid, cabinet.keyword); }
      catch { return NextResponse.json({ ok:false, error:"本次未能读取你的展柜，请稍后再试" }, {status:503}); }
    }
    /* 幂等键 = 客户端 requestId：重试/双击只扣一次额度（PB 侧 UNIQUE(ownerId,requestId)） */
    const quota = await consumeQuota(token, requestId);
    if (quota.kind === "unreachable") {
      return NextResponse.json({ ok: false, error: "额度服务暂不可用，请稍后重试" }, { status: 503 });
    }
    if (quota.kind === "quota") {
      return NextResponse.json({ ok: false, error: quota.message }, { status: 400 });
    }
    /* P1（复审）：重复 requestId 不扣额度，也**绝不能再跑一遍模型**。
       最小契约 = 明确告诉客户端这是重复请求（不做 SSE 回放）：
       不建会话/消息、不调 runAgent、不涨亲密度。 */
    if (quota.duplicate) {
      return NextResponse.json(
        { ok: false, code: "duplicate_request", error: "这条问题已经提交过了，请勿重复提交" },
        { status: 409 }
      );
    }

    const { settleEarly, settleTurn } = chatSettlement(token, requestId);

    if (!cid) {
      try {
        const row = await pb.collection("agent_conversations").create({
          ownerId: uid,
          title: message.slice(0, 30),
          lastMessageAt: new Date().toISOString(),
        });
        cid = row.id;
      } catch {
        await settleEarly("conversation_create_failed");
        return NextResponse.json({ ok: false, error: "会话创建失败，请稍后重试" }, { status: 503 });
      }
    }

    const pageContext = await resolvePageContext(pb, parsed.data.context);

    let rows: StoredMessage[] = [];
    try {
      rows = await readChatHistory(pb, cid);
    } catch {
      await settleEarly("history_read_failed");
      return NextResponse.json({ ok: false, error: "历史读取失败，请稍后重试" }, { status: 503 });
    }

    const turn = prepareHistory(rows, message, isRegen);
    if (turn.error) {
      await settleEarly("regenerate_no_question");
      if (turn.error === "attachment") {
        return NextResponse.json({ ok: false, error: "图片和展柜仅授权一次，请重新附上资料后发送" }, { status: 400 });
      }
      return NextResponse.json(
        { ok: false, code: "regenerate_no_question", error: "这条会话里找不到可重新生成的问题" },
        { status: 400 },
      );
    }
    const { history, supersededIds, prior } = turn;
    if (!isRegen) {
      try {
        await pb.collection("agent_messages").create({
          conversationId: cid, ownerId: uid, role: "user", content: label + message, status: "done",
        });
      } catch {
        await settleEarly("user_message_persist_failed");
        return NextResponse.json({ ok: false, error: "消息落库失败，请稍后重试" }, { status: 503 });
      }
    }

    const question = interpretKitQuestion(turn.question, !!image);

    /* 会话置顶：历史列表按 lastMessageAt 排序；失败不挡对话（回落 updated） */
    try {
      await pb.collection("agent_conversations").update(cid, { lastMessageAt: new Date().toISOString() });
    } catch {
      /* 老库无 lastMessageAt 字段时忽略 */
    }

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const { send, close } = chatEvents(controller);
        const reply = createReplyStream(history, send);
        const toolResults: { name: string; result: unknown }[] = [];
        let input = 0;
        let output = 0;
        /* tag-first 的标签调用发生在 runAgent 之前，单独累计，最终一并结算。 */
        let intentInput = 0;
        let intentOutput = 0;
        /* 是否真的收到过 provider 的 usage 事件：区分"未知用量"与"真实零消耗"。
           异常/中断退出时若没收到过 usage，就不能把它当成 0 消耗记账口径。 */
        let usageState: UsageState = "unknown";
        /* 生成通道是否已真正启动（进入 runAgent 的 provider 调用）。
           检索期间取消/总超时的请求从未调模型，必须结算为 complete 0/0；
           已启动但没拿到 usage 时仍保持 unknown/partial，不能伪装成零消耗。 */
        let providerStarted = false;
        let status = "done";
        let errorMessage: string | undefined;
        let providerStatus: number | null = null;
        let providerCode: string | null = null;
        let providerType: string | null = null;
        let retryAfterMs: number | null = null;
        const providerTimings: ProviderTiming[] = [];
        const pushedTimings = new Set<string>();
        /** A：编排器已上抛的 timing 不再在 catch 里重复添加。 */
        const pushTiming = (timing: ProviderTiming) => {
          const key = JSON.stringify(timing);
          if (pushedTimings.has(key)) return;
          pushedTimings.add(key);
          providerTimings.push(timing);
        };
        let injectedEvidenceCount = 0;
        /* 首字用时：从进入流到第一个 text_delta / tool_start，失败请求也记（观测用） */
        const startedAt = Date.now();
        let firstTokenMs = 0;
        const markFirstOutput = () => {
          if (!firstTokenMs) firstTokenMs = Date.now() - startedAt;
        };

        // 检索与生成共享本轮来源，关闭流之前完成引用校验。
        let citationSources: AuditCitation[] = [];
        let catalog: ReturnType<typeof catalogTools> | undefined;
        const activeAtStart = active;
        let knowledgeMetrics: KnowledgeMetrics = emptyKnowledgeMetrics({
          mode: "off",
          limit: MAX_CONCURRENT,
          activeAtStart,
          skipReason: "disabled",
          processStartedAt: PROCESS_STARTED_AT,
          maxActive,
          maxActiveSince,
        });
        try {
          const signal = AbortSignal.any([req.signal, AbortSignal.timeout(TIMEOUT_MS)]);
          // start 先发：客户端立刻拿到 conversationId 与剩余额度
          send("start", { conversationId: cid, remaining: quota.remaining });

          // P2-C：start 之后、runAgent 之前完成健康核验 + 检索（共享 1500ms 预算，每轮最多一次）
          const knowledgeConfig = resolveKnowledgeConfig();
          // 展柜和图片不交给联网规划器。普通追问仍可参考同会话文字。
          const useKnowledge = knowledgeConfig.enabled && !privateTurn;
          const isAnswer = knowledgeConfig.mode === "answer";
          knowledgeMetrics = emptyKnowledgeMetrics({
            mode: knowledgeConfig.mode,
            limit: MAX_CONCURRENT,
            activeAtStart,
            skipReason: knowledgeConfig.enabled ? "skipped" : "disabled",
            processStartedAt: PROCESS_STARTED_AT,
            maxActive,
            maxActiveSince,
          });
          let evidence: AnswerEvidence | undefined;
          /* answer 模式的能力/数据访问限制**所有路径**都要带，包括纯计算短路与检索失败。
             无证据提示不在这里拼：等统一预算裁剪后，按最终真正注入的证据决定。 */
          let capabilityHint = isAnswer ? ANSWER_CAPABILITY_PROMPT : "";

          // R6：纯计算任务保守短路 —— 不发起健康检查，也不检索
          const skipForCalculation = useKnowledge && looksLikePureCalculation(question);
          if (useKnowledge && !skipForCalculation && liveEnabled() && isAnswer) {
            catalog = catalogTools(signal, prior?.role === "assistant" ? prior : undefined, siteKnowledge(token,signal));
            await prepareCatalog({
              catalog, question, history, signal, send,
              onStart: () => { providerStarted = true; },
              onUsage: usage => {
                intentInput += usage.input;
                intentOutput += usage.output;
              },
            });
            capabilityHint += CATALOG_PROMPT;
          } else if (useKnowledge && !skipForCalculation && liveEnabled()) {
            const started = Date.now();
            const result = await retrievePublic(question).catch(() => null);
            const elapsed = Date.now() - started;
            const evidenceItems = result?.items ?? [];
            const count = evidenceItems.length;
            knowledgeMetrics.retrievalState = "started";
            knowledgeMetrics.skipped = false;
            knowledgeMetrics.skipReason = null;
            knowledgeMetrics.retrieved = true;
            knowledgeMetrics.health.outcome = result ? "ok" : "unavailable";
            knowledgeMetrics.retrieval = {
              outcome: result ? "ok" : "failed", reason: result ? null : "unavailable", status: null,
              evidenceStatus: count ? "sufficient" : "none", hits: count, elapsedMs: elapsed,
            };
            knowledgeMetrics.evidence.candidates = {
              items: count, chars: evidenceItems.reduce((n, item) => n + item.excerpt.length, 0),
              tokens: count ? estimateTokens(renderEvidenceBlock(evidenceItems)) : 0,
            };
            knowledgeMetrics.timings.knowledgeTurnMs = elapsed;
            send("knowledge_status", { mode: knowledgeConfig.mode, hits: count, evidence: count,
              outcome: result ? "ok" : "failed", elapsedMs: elapsed });
          } else if (useKnowledge && !skipForCalculation) {
            const turn = await runKnowledgeTurn({
              config: knowledgeConfig,
              query: question,
              signal,
              budgetMs: knowledgeConfig.timeoutMs,
            });
            const collected = collectEvidence(turn, knowledgeConfig.mode, {
              ...knowledgeMetrics.concurrency, maxActive, maxActiveSince,
            });
            evidence = collected.evidence;
            knowledgeMetrics = collected.metrics;
            send("knowledge_status", collected.status);
          } else if (skipForCalculation) {
            knowledgeMetrics = emptyKnowledgeMetrics({
              mode: knowledgeConfig.mode,
              limit: MAX_CONCURRENT,
              activeAtStart,
              skipReason: CALCULATION_SKIP_REASON,
              processStartedAt: PROCESS_STARTED_AT,
              maxActive,
              maxActiveSince,
            });
            send("knowledge_status", { mode: knowledgeConfig.mode, outcome: CALCULATION_SKIP_REASON });
          }

          // R5：知识检索自身超时可降级继续；但用户取消 / Agent 总超时不得继续生成
          if (req.signal.aborted || signal.aborted) {
            throw new DOMException("aborted", "AbortError");
          }

          // R2：answer 用统一预算；off/shadow 与合并前完全一致
          let context: ChatMessage[];
          if (isAnswer && !privateTurn) {
            const answer = answerWithEvidence({
              history, question, pageContext, capabilityHint, hasCatalog: !!catalog, evidence,
            });
            context = answer.context;
            injectedEvidenceCount = answer.count;
            knowledgeMetrics.evidence.injected = answer.injected;
            citationSources = answer.citations;
            send("knowledge_status", { mode: "answer", budget: answer.budget });
          } else {
            context = buildContextMessages(history, question, {
              appendUser: true,
              pageContext,
            });
          }

          if (isAnswer) reply.startCitations(citationSources);

          providerStarted = true;
          const channel = resolveAgentProvider();
          const memory = await readMemory(pb, uid).catch(() => null);
          signal.throwIfAborted();
          if (privateTurn) context = personalContext(context, personal);
          const base = withMemory(channel.provider, memory?.text ?? "", privateTurn);
          const provider = catalog && channel.name === "deepseek" ? plannedProvider(base, catalog) : base;
          const events = runAgent({ messages: context, provider, signal, publicTools: catalog?.tools });
          let searchStart = 0;
          for await (const ev of events) {
            // 模型的参数、未引用候选和厂商原文只留在本轮服务端上下文。
            if ((ev.type === "tool_start" || ev.type === "tool_result") && catalog?.tools.some(t => t.name === ev.name)) {
              if (ev.type === "tool_start") {
                searchStart = Date.now();
                continue;
              }
              const failed = !!ev.result && typeof ev.result === "object" && "error" in ev.result;
              citationSources = catalog.citations;
              reply.allowCatalog(citationSources);
              injectedEvidenceCount = citationSources.length;
              const elapsed = Date.now() - searchStart;
              const metric = {
                items: injectedEvidenceCount,
                chars: citationSources.reduce((n,item)=>n+item.excerpt.length,0),
                tokens: citationSources.reduce((n,item)=>n+estimateTokens(item.excerpt),0),
              };
              knowledgeMetrics.health.outcome = "ok";
              knowledgeMetrics.evidence = { candidates: metric, injected: metric };
              knowledgeMetrics.skipped = false;
              knowledgeMetrics.skipReason = null;
              knowledgeMetrics.retrievalState = "started";
              knowledgeMetrics.retrieved = true;
              knowledgeMetrics.timings.knowledgeTurnMs += elapsed;
              knowledgeMetrics.retrieval = {
                outcome: failed && !injectedEvidenceCount ? "failed" : "ok", reason: failed && !injectedEvidenceCount ? "unavailable" : null, status:null,
                evidenceStatus: injectedEvidenceCount ? "sufficient" : "none", hits: injectedEvidenceCount,
                elapsedMs: knowledgeMetrics.timings.knowledgeTurnMs,
              };
              send("knowledge_status", { mode:"answer", tool:ev.name, hits:injectedEvidenceCount, elapsedMs:elapsed,
                outcome:failed?"failed":"ok", online: Array.isArray(ev.result) ? ev.result.filter(r=>r?.online===true).length : 0 });
              continue;
            }
            if (ev.type === "text_delta") {
              markFirstOutput();
              reply.push(ev.text);
            } else if (ev.type === "tool_start") {
              markFirstOutput();
              send("tool_start", { name: ev.name });
            } else if (ev.type === "tool_result") {
              toolResults.push({ name: ev.name, result: ev.result });
              send("tool_result", { name: ev.name, result: ev.result });
            } else if (ev.type === "usage") {
              input = ev.input;
              output = ev.output;
              /* 以编排器的判定为准：provider 没给过 usage 时 known=false（部分/未知用量） */
              usageState = ev.state;
            } else if (ev.type === "provider_timing") {
              pushTiming(ev.timing);
            } else if (ev.type === "done") {
              break;
            }
          }
          /* T3/B：先看正文缓冲区（styler 里尚未输出的字素/括号），再判断有效正文。
             模型选用的颜文字不计入有效正文；纯工具调用仍放行。 */
          const meaningful = reply.meaningful();
          if (status === "done" && meaningful === "" && toolResults.length === 0) {
            status = "error";
            errorMessage = "小乐这次没有生成有效内容，请重试";
          }
        } catch (e) {
          /* T2：取消分支同样保留已取得的异常 timing（ProviderError 自带），
             否则用户主动取消会把最后的阶段信息丢掉。 */
          if (e instanceof ProviderError) {
            providerStatus = e.status;
            providerCode = e.providerCode;
            providerType = e.providerType;
            retryAfterMs = e.retryAfterMs;
            if (e.timing) pushTiming(e.timing);
          }
          if (req.signal.aborted) {
            status = "aborted";
          } else {
            status = "error";
            errorMessage = e instanceof ProviderError ? e.message : "小乐开了个小差，请重试";
          }
        } finally {
          const { text, finalCitations, diagnostics } = reply.finish(
            status === "done", citationSources, injectedEvidenceCount, catalog?.pick,
          );
          knowledgeMetrics.citations = diagnostics;
          if (finalCitations.length > 0) {
            // 附加缩略图失败时仍推送已校验的客户端引用，继续落库、结算和释放并发槽。
            const clientSources = toClientCitations(finalCitations);
            const citations = await addKitThumbnail(clientSources).catch(() => clientSources);
            send("citations", { citations });
          }
          if (errorMessage !== undefined) {
            send("error", {
              message: errorMessage,
              ...(providerStatus !== null ? { providerStatus } : {}),
              ...(providerCode !== null ? { providerCode } : {}),
              ...(providerType !== null ? { providerType } : {}),
              ...(retryAfterMs !== null ? { retryAfterMs } : {}),
            });
          }
          /* 生成通道从未启动（检索期间用户取消 / Agent 总超时 / 更早的失败）：
             确认没有调用模型，结算为真实零用量 complete 0/0。
             已启动但没拿到 usage 时保持 unknown/partial，交给 PB 记账口径。 */
          if (!providerStarted) {
            input = 0;
            output = 0;
            usageState = "complete";
          }
          let messageId = "";
          try {
            const row = await pb.collection("agent_messages").create({
              conversationId: cid, ownerId: uid, role: "assistant", content: text,
              status, toolResults, inputTokens: input, outputTokens: output,
              citations: finalCitations,
            });
            messageId = row.id;
          } catch {
            /* 落库失败不吞流：前端仍拿到回答，历史缺一条可接受 */
          }
          // 失败、中断也要结算。沿用原请求号，等待结算完成再关闭事件流。
          await settleTurn({
            input, output, intentInput, intentOutput, status, firstTokenMs, usageState, startedAt,
            knowledgeMetrics, providerTimings,
            concurrency: {
              ...knowledgeMetrics.concurrency,
              activeAtEnd: active,
              maxActive,
              maxActiveSince,
              processStartedAt: PROCESS_STARTED_AT,
              limit: MAX_CONCURRENT,
              scope: "process_since_start",
            },
          });
          if (status === "done") {
            /* 重新生成成功：删除本轮问题之后的全部旧 assistant（与前端替换范围一致），
               历史里只留最新一条；新回答没落库则不删。 */
            if (supersededIds.length > 0 && messageId) {
              for (const id of supersededIds) {
                try {
                  await pb.collection("agent_messages").delete(id);
                } catch {
                  /* 旧回答已不在，忽略 */
                }
              }
            }
            /* 养成记账：亲密度+心情+累计对话（单人并发=1，读改写安全；失败不挡对话）。
               重新生成不算新对话，不刷亲密度/次数，避免连点刷级。 */
            if (!isRegen) {
              try {
                const prefs = pb.collection("agent_preferences");
                let pref: { id: string; exp?: number; chatCount?: number } | null = null;
                try {
                  pref = await prefs.getFirstListItem(pb.filter("ownerId = {:u}", { u: uid }));
                } catch {
                  pref = null;
                }
                const gain = expGain(toolResults.length);
                const now = new Date().toISOString();
                if (pref) {
                  await prefs.update(pref.id, {
                    exp: (pref.exp ?? 0) + gain,
                    mood: "happy",
                    chatCount: (pref.chatCount ?? 0) + 1,
                    lastInteractAt: now,
                  });
                } else {
                  await prefs.create({ ownerId: uid, exp: gain, mood: "happy", chatCount: 1, lastInteractAt: now });
                }
              } catch {
                /* 养成记账失败不挡对话 */
              }
            }
            send("done", { conversationId: cid, messageId });
          }
          release();
          close();
        }
      },
    });

    const response = chatResponse(stream);
    handedOff = true;
    return response;
  } finally {
    if (!handedOff) release();
  }
}
