import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { providerBudgetState } from "@/lib/agent/eval-budget";
import { providerCallStats } from "@/lib/agent/provider-stats";
import { resolveKnowledgeConfig } from "@/lib/knowledge/config";
import { resolveKnowledgeGrayConfig } from "@/lib/knowledge/gray";
import { providerDefaults } from "@/lib/agent/providers";

/* 供应商默认值解析：未知取值不抛错（诊断接口必须始终可用），回落历史默认。 */
function providerNameOf(env: Record<string, string | undefined>): "zhipu" | "deepseek" {
  const raw = (env.LEMO_AI_PROVIDER ?? "").trim().toLowerCase();
  return raw === "deepseek" ? "deepseek" : "zhipu";
}

/**
 * P2-G R1：评测用的**服务端自述**诊断端点。
 *
 * 为什么需要它：审查要求「不得仅依据运行器自身的环境变量认定被测服务配置正确」。
 * 运行器必须能看到**被测服务实际生效**的 provider/模型/生成参数/知识模式/索引身份，
 * 而不是假设自己传进去的环境变量生效了。
 *
 * 安全边界（默认关闭，生产不会暴露）：
 *  1. `LEMO_AGENT_DIAGNOSTICS !== "1"` → 直接 404（默认关闭）；
 *  2. 必须带内部凭证头 `X-Lemo-Internal-Key`，与 `LEMO_INTERNAL_SECRET` 全等；
 *     secret 未配置时返回 503，绝不放行；
 *  3. 只返回不可用于攻击的元数据：主机名、模型名、模式、冻结指纹、索引计数；
 *     **不返回密钥、不返回密钥前缀、不返回提示词或用户内容**；
 *  4. 密钥只以 SHA-256 前 12 位指纹出现，用于「确认用的是测试凭据而不是生产凭据」；
 *  5. 只允许 GET。
 */
export const dynamic = "force-dynamic";

function fingerprint(value: string): string | null {
  if (!value) return null;
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 12);
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/** 只读知识服务健康，用于确认「正式索引身份」；失败不影响其它字段。 */
async function probeIndex(baseUrl: string | null): Promise<Record<string, unknown> | null> {
  if (!baseUrl) return null;
  try {
    const res = await fetch(`${baseUrl}/healthz`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    if (!res.ok) return { reachable: false, status: res.status };
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return { reachable: false, status: res.status, parseError: true };
    return {
      reachable: true,
      status: res.status,
      statusField: body.status ?? null,
      mode: body.mode ?? null,
      indexVersion: body.index_version ?? null,
      retrievalConfigSha256: body.retrieval_config_sha256 ?? null,
      retrievalConfigVersion: body.retrieval_config_version ?? null,
      retrievalEngine: body.retrieval_engine ?? null,
      docs: body.docs ?? null,
      chunks: body.chunks ?? null,
      vectors: body.vectors ?? null,
      modelDim: body.model_dim ?? null,
      modelRevision: body.model_revision ?? null,
      authHealth: body.auth_health ?? null,
    };
  } catch (error) {
    return { reachable: false, error: String((error as Error)?.message ?? error) };
  }
}

export async function GET(req: Request) {
  if (process.env.LEMO_AGENT_DIAGNOSTICS !== "1") {
    return NextResponse.json({ ok: false, error: "未找到" }, { status: 404 });
  }
  const secret = (process.env.LEMO_INTERNAL_SECRET ?? "").trim();
  if (!secret) {
    return NextResponse.json({ ok: false, error: "诊断未配置内部凭证" }, { status: 503 });
  }
  const provided = (req.headers.get("x-lemo-internal-key") ?? "").trim();
  if (provided !== secret) {
    return NextResponse.json({ ok: false, error: "凭证无效" }, { status: 401 });
  }

  const knowledge = resolveKnowledgeConfig();
  const gray = resolveKnowledgeGrayConfig();
  const key = (process.env.LEMO_AI_API_KEY ?? "").trim();
  const index = await probeIndex(knowledge.baseUrl);

  return NextResponse.json({
    ok: true,
    at: new Date().toISOString(),
    build: {
      /* 由部署注入；缺省为 null，运行器会把它当作「代码身份未确认」 */
      head: (process.env.LEMO_BUILD_HEAD ?? "").trim() || null,
      nodeEnv: process.env.NODE_ENV ?? null,
      deploymentId: (process.env.LEMO_DEPLOYMENT_ID ?? "").trim() || null,
    },
    agent: {
      enabled: process.env.LEMO_AGENT_ENABLED === "true",
      provider: (process.env.LEMO_AI_PROVIDER ?? "zhipu").trim(),
      /* 2026-12-15：默认模型随供应商走（deepseek → deepseek-flash），未配置时仍按智谱历史默认。 */
      model: (process.env.LEMO_AI_MODEL ?? providerDefaults(providerNameOf(process.env)).model).trim(),
      /* 2026-12-14：没有默认回落模型；未配置/显式置空都显示空，运行器据此确认"禁止回落"。 */
      fallbackModel: (process.env.LEMO_AI_FALLBACK_MODEL ?? "").trim(),
      baseUrlHost: hostOf(
        (process.env.LEMO_AI_BASE_URL ?? providerDefaults(providerNameOf(process.env)).baseUrl).trim(),
      ),
      maxOutputTokens: Number(process.env.LEMO_AI_MAX_OUTPUT_TOKENS ?? 2048),
      /** 代码里没有显式 temperature（用服务端默认），这里如实给 null */
      temperature: null,
      timeoutMs: Number(process.env.LEMO_AI_TIMEOUT_MS ?? 60_000),
      dailyLimit: Number(process.env.LEMO_AI_DAILY_LIMIT ?? 20),
      globalDailyLimit: Number(process.env.LEMO_AI_GLOBAL_DAILY_LIMIT ?? 100),
      maxConcurrent: Number(process.env.LEMO_AI_MAX_CONCURRENT ?? 2),
      keyConfigured: Boolean(key),
      /** 只用于「与生产指纹不同」的判断，不能反推密钥 */
      keyFingerprint: fingerprint(key),
      /** 部署声明的凭据用途；运行器要求必须为 test 才允许跑正式评测 */
      keyScope: (process.env.LEMO_AI_KEY_SCOPE ?? "unspecified").trim(),
      calls: providerCallStats(),
      /* S1：评测专用 Provider 调用预算（默认 disabled；只读状态，不含额度业务数据） */
      evalBudget: providerBudgetState(),
    },
    knowledge: {
      enabled: knowledge.enabled,
      mode: knowledge.mode,
      baseUrlHost: hostOf(knowledge.baseUrl),
      timeoutMs: knowledge.timeoutMs,
      topK: knowledge.topK,
      maxEvidenceTokens: knowledge.maxEvidenceTokens,
      /* 按账号灰度自述：只给百分比/白名单人数/盐是否配置，绝不返回 uid 列表或盐值。 */
      gray: {
        percent: gray.percent,
        allowlistCount: gray.allowlist.length,
        saltConfigured: gray.saltConfigured,
      },
      expected: {
        configSha256: knowledge.expectation.configSha256,
        indexVersion: knowledge.expectation.indexVersion,
        engine: knowledge.expectation.engine,
      },
    },
    index,
  });
}
