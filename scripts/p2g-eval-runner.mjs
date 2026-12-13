#!/usr/bin/env node
/**
 * P2-G 真实模型评测运行器（R1/R5 整改版）。
 *
 * 设计原则：**先证明实验条件成立，再发请求**。
 *  - 不采信"运行器自己的环境变量生效了"，而是读被测服务 `/api/agent/diagnostics` 的**自述**；
 *  - 逐样本回查服务端落库的 `knowledgeMetrics.mode`，确认实际跑的是 off/answer；
 *  - Provider 调用次数取服务端计数器增量（含回落），不是"我以为发了几次"；
 *  - 未授权 / 条件不一致 / 超出服务端硬上限 → 退出码 3，且**一条真实请求都不发**。
 *
 * 两种运行模式：
 *  - `--mode real`（默认）：需要测试用途凭据、外发授权、真实供应商；
 *  - `--mode drill`：隔离环境 + fake provider 的工具演练，输出标记 `toolValidationOnly: true`，
 *    永不参与真实模型质量验收。
 *
 * 退出码：0 完成；1 运行失败；3 BLOCKED（未发请求）。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { chat } from "./lib/knowledge-bench-client.mjs";

/** 允许用于测试评测的 provider（新增供应商必须同时具备条款审查与适配器）。 */
export const APPROVED_TEST_PROVIDERS = ["zhipu"];

/** Smoke 允许的生成模型（所有者逐轮授权；不改变生产默认模型）。 */
export const SMOKE_ALLOWED_MODELS = new Set(["glm-4.7-flash", "glm-4.7-flashx"]);

/** 真实供应商地址白名单：real 模式下被测服务必须指向其中之一。 */
export const APPROVED_PROVIDER_HOSTS = ["open.bigmodel.cn"];

/** 真实供应商主机（drill 模式必须避开，且必须命中显式白名单）。 */
export const REAL_PROVIDER_HOSTS = ["open.bigmodel.cn", "bigmodel.cn", "api.openai.com", "api.anthropic.com"];

const PLACEHOLDER_KEY = /^(|x{4,}|<.*>|your[-_ ]?key|changeme|test|demo|placeholder)$/i;

function readJsonl(file) {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}

/** 解析逗号分隔列表。 */
export function listOf(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * 授权守卫（real 模式）。
 * @param {Record<string, string | undefined>} [env]
 */
export function checkAuthorization(env = {}) {
  const blockers = [];
  const add = (code, message) => blockers.push({ code, message });
  if (env.P2G_EVAL_APPROVED !== "1") {
    add("approval", "缺少所有者测试授权标记 P2G_EVAL_APPROVED=1（见 docs/audit/2026-12-10-p2g-credential-review.md）");
  }
  if (env.P2G_EVAL_KEY_SCOPE !== "test") {
    add("key_scope", "P2G_EVAL_KEY_SCOPE 必须为 test：生产用途授权不能替代测试用途授权");
  }
  if (!APPROVED_TEST_PROVIDERS.includes(String(env.P2G_EVAL_PROVIDER ?? ""))) {
    add("provider", `P2G_EVAL_PROVIDER 必须是已审查的供应商之一：${APPROVED_TEST_PROVIDERS.join(", ")}`);
  }
  if (env.P2G_EVAL_ACK_DOCS_EGRESS !== "1") {
    add("egress_ack", "缺少 P2G_EVAL_ACK_DOCS_EGRESS=1：评测期间会把公开帮助文档片段发给供应商，需书面授权");
  }
  const key = String(env.LEMO_AI_API_KEY ?? "").trim();
  if (!key) add("api_key", "缺少 LEMO_AI_API_KEY（测试专用密钥）");
  else if (PLACEHOLDER_KEY.test(key) || key.length < 16) add("api_key", "LEMO_AI_API_KEY 为空、过短或明显是占位值");

  /* S1：被测服务使用的密钥指纹必须等于"获授权的测试密钥"指纹，不能只信 keyScope 声明 */
  const authorizedFingerprint = String(env.P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT ?? "").trim();
  if (!/^[0-9a-f]{12}$/.test(authorizedFingerprint)) {
    add("authorized_fingerprint", "P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT 必须是 12 位十六进制密钥指纹");
  }

  /* S1：预期实验身份必须显式给出，不能靠默认值蒙混 */
  const requiredExpect = [
    ["P2G_EXPECT_PROVIDER", "provider"],
    ["P2G_EXPECT_MODEL", "模型"],
    ["P2G_EXPECT_HEAD", "代码 HEAD"],
    ["P2G_EXPECT_MAX_OUTPUT_TOKENS", "maxOutputTokens"],
    ["P2G_EXPECT_TIMEOUT_MS", "timeoutMs"],
    ["P2G_EXPECT_INDEX_VERSION", "index_version"],
    ["P2G_EXPECT_CONFIG_SHA256", "检索配置指纹"],
    ["P2G_EXPECT_ENGINE", "检索引擎"],
  ];
  for (const [name, label] of requiredExpect) {
    if (!String(env[name] ?? "").trim()) add("expect_missing", `真实模式必须显式提供 ${name}（${label}）`);
  }

  /* S1：预算与单价必须确认，否则不允许真实批量评测 */
  const priceInRaw = String(env.P2G_EVAL_PRICE_IN_PER_MTOK ?? "").trim();
  const priceOutRaw = String(env.P2G_EVAL_PRICE_OUT_PER_MTOK ?? "").trim();
  const priceIn = priceInRaw ? Number(priceInRaw) : NaN;
  const priceOut = priceOutRaw ? Number(priceOutRaw) : NaN;
  if (!Number.isFinite(priceIn) || priceIn < 0) add("price_in", "缺少经确认的输入单价 P2G_EVAL_PRICE_IN_PER_MTOK");
  if (!Number.isFinite(priceOut) || priceOut < 0) add("price_out", "缺少经确认的输出单价 P2G_EVAL_PRICE_OUT_PER_MTOK");
  const budgetRaw = String(env.P2G_EVAL_BUDGET_CNY ?? "").trim();
  const budgetCny = budgetRaw ? Number(budgetRaw) : NaN;
  if (!Number.isFinite(budgetCny) || budgetCny < 0) {
    add("budget_cny", "缺少预算上限 P2G_EVAL_BUDGET_CNY（免费档可明确填 0，禁止负数）");
  } else if (budgetCny === 0 && (priceIn > 0 || priceOut > 0)) {
    add("budget_cny", "付费单价下预算必须 >0；只有免费档（输入/输出单价均为 0）才允许 0 元预算");
  }
  if (env.P2G_EVAL_BUDGET_APPROVED !== "1") add("budget_approved", "缺少预算批准标记 P2G_EVAL_BUDGET_APPROVED=1");

  const maxRequests = Number(env.P2G_EVAL_MAX_REQUESTS ?? 0);
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 2000) {
    add("max_requests", "P2G_EVAL_MAX_REQUESTS 必须是 1–2000 的整数（规划请求数的硬上限）");
  }
  /* S1：评测专用 Provider HTTP 调用硬上限（服务端在每次调用前原子扣减） */
  const maxProviderCalls = Number(env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0);
  if (!Number.isInteger(maxProviderCalls) || maxProviderCalls < 1 || maxProviderCalls > 4000) {
    add("max_provider_calls", "P2G_EVAL_MAX_PROVIDER_CALLS 必须是 1–4000 的整数（Provider HTTP 调用硬上限）");
  }
  return {
    ok: blockers.length === 0,
    blockers,
    config: {
      provider: String(env.P2G_EVAL_PROVIDER ?? ""),
      keyScope: String(env.P2G_EVAL_KEY_SCOPE ?? ""),
      authorizedFingerprint,
      maxRequests: Number.isFinite(maxRequests) ? maxRequests : null,
      maxProviderCalls: Number.isFinite(maxProviderCalls) ? maxProviderCalls : null,
      priceIn: Number.isFinite(priceIn) ? priceIn : null,
      priceOut: Number.isFinite(priceOut) ? priceOut : null,
      budgetCny: Number.isFinite(budgetCny) ? budgetCny : null,
      freeTier: priceIn === 0 && priceOut === 0,
      model: String(env.LEMO_AI_MODEL ?? ""),
      fallbackModel: String(env.LEMO_AI_FALLBACK_MODEL ?? ""),
      maxOutputTokens: String(env.LEMO_AI_MAX_OUTPUT_TOKENS ?? ""),
      keyConfigured: key.length >= 16,
    },
  };
}

/**
 * 目标 URL 检查：补充协议、凭据、路径与重定向要求。
 * @param {string} baseUrl
 */
export function checkLocalTarget(baseUrl) {
  const raw = String(baseUrl ?? "").trim();
  if (!raw) return { ok: false, code: "target_empty", reason: "目标地址为空" };
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, code: "target_invalid", reason: `目标地址不是合法 URL：${raw}` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, code: "target_protocol", reason: `只允许 http/https，拒绝 ${url.protocol}` };
  }
  if (url.username || url.password) {
    return { ok: false, code: "target_credentials", reason: "URL 里不允许带用户名/密码" };
  }
  if (url.search || url.hash) {
    return { ok: false, code: "target_path", reason: "目标地址不允许带 query/hash" };
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    return { ok: false, code: "target_path", reason: `目标地址不允许带路径：${url.pathname}` };
  }
  const host = url.hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!local) {
    return { ok: false, code: "target_host", reason: `评测只允许本机目标，拒绝 ${host}` };
  }
  return { ok: true, code: "ok", reason: "" };
}

/** 评测只走同源、不跟随重定向的 fetch，避免被代理/网关带去别的主机。 */
export function strictFetch(input, init = {}) {
  return fetch(input, { ...init, redirect: "manual" });
}

/** 读被测服务的自述诊断。 */
export async function fetchDiagnostics({ base, secret, fetchImpl = strictFetch, timeoutMs = 5000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/api/agent/diagnostics`, {
      method: "GET",
      headers: { "X-Lemo-Internal-Key": String(secret ?? "") },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return { ok: false, code: "diagnostics_disabled", reason: "被测服务未开启 LEMO_AGENT_DIAGNOSTICS=1（默认关闭）" };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, code: "diagnostics_auth", reason: `诊断端点凭证无效（${res.status}）` };
    }
    if (res.status === 503) {
      return { ok: false, code: "diagnostics_auth", reason: "被测服务未配置内部凭证，诊断拒绝放行" };
    }
    if (!res.ok) {
      return { ok: false, code: "diagnostics_http", reason: `诊断端点返回 ${res.status}` };
    }
    const body = await res.json().catch(() => null);
    if (!body?.ok) return { ok: false, code: "diagnostics_body", reason: "诊断响应缺少 ok" };
    return { ok: true, data: body };
  } catch (error) {
    return { ok: false, code: "diagnostics_unreachable", reason: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 实验条件核验：拿诊断自述与"应有的配置"逐项比对。
 *
 * @param {{
 *   diagnostics: any,
 *   mode: "off"|"answer",
 *   expect?: Record<string, any>,
 *   drill?: boolean,
 *   env?: Record<string, string|undefined>,
 * }} input
 */
export function verifyConditions({ diagnostics, mode, expect = {}, drill = false, env = {} } = {}) {
  const blockers = [];
  const add = (code, message) => blockers.push({ code, message });
  const agent = diagnostics?.agent ?? {};
  const knowledge = diagnostics?.knowledge ?? {};
  const index = diagnostics?.index ?? null;
  const build = diagnostics?.build ?? {};

  if (agent.enabled !== true) add("server_agent_disabled", "被测服务 LEMO_AGENT_ENABLED 不是 true");

  if (!drill) {
    if (!agent.keyConfigured) add("server_key_missing", "被测服务没有配置模型密钥");
    if (agent.keyScope !== "test") {
      add("server_key_scope", `被测服务声明 keyScope=${String(agent.keyScope)}，必须为 test（不能拿生产凭据跑评测）`);
    }
    const forbidden = String(env.P2G_EVAL_FORBIDDEN_KEY_FINGERPRINTS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (agent.keyFingerprint && forbidden.includes(agent.keyFingerprint)) {
      add("forbidden_key_fingerprint", `被测服务使用的密钥指纹被显式禁止（${agent.keyFingerprint}）`);
    }
    /* S1：密钥指纹必须等于获授权测试密钥指纹（不是"不在黑名单"就行） */
    const authorized = String(env.P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT ?? "").trim();
    if (authorized && agent.keyFingerprint !== authorized) {
      add(
        "key_fingerprint_mismatch",
        `被测服务密钥指纹=${String(agent.keyFingerprint)}，获授权测试指纹=${authorized}`,
      );
    }
    /* S1：真实模式只允许经批准的供应商地址 */
    const host = String(agent.baseUrlHost ?? "");
    if (!APPROVED_PROVIDER_HOSTS.includes(host)) {
      add("provider_host_not_approved", `被测服务 provider 地址=${host || "(空)"}，不在已批准白名单 ${APPROVED_PROVIDER_HOSTS.join(", ")}`);
    }
    /* S1：评测专用 Provider 调用预算必须启用且与运行器一致 */
    const serverBudget = agent.evalBudget ?? {};
    const expectedBudget = Number(env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0);
    if (serverBudget.enabled !== true) {
      add("server_budget_disabled", "被测服务未启用 LEMO_AI_EVAL_CALL_BUDGET，Provider 调用无硬上限");
    } else if (expectedBudget > 0 && Number(serverBudget.limit) !== expectedBudget) {
      add(
        "server_budget_mismatch",
        `被测服务预算上限=${String(serverBudget.limit)}，运行器期望 ${expectedBudget}`,
      );
    }
    if (expect.provider && agent.provider !== expect.provider) {
      add("server_provider_mismatch", `被测服务 provider=${agent.provider}，期望 ${expect.provider}`);
    }
    if (expect.model && agent.model !== expect.model) {
      add("server_model_mismatch", `被测服务 model=${agent.model}，期望 ${expect.model}`);
    }
    if (expect.maxOutputTokens && Number(agent.maxOutputTokens) !== Number(expect.maxOutputTokens)) {
      add("server_max_tokens_mismatch", `maxOutputTokens=${agent.maxOutputTokens}，期望 ${expect.maxOutputTokens}`);
    }
    if (expect.timeoutMs && Number(agent.timeoutMs) !== Number(expect.timeoutMs)) {
      add("server_timeout_mismatch", `timeoutMs=${agent.timeoutMs}，期望 ${expect.timeoutMs}`);
    }
    /* 回落会换模型，A/B 就不再是同条件；默认禁止，Smoke 无条件禁止。 */
    const fallback = String(agent.fallbackModel ?? "").trim();
    const allowFallback = env.P2G_EVAL_ALLOW_FALLBACK === "1" && env.P2G_EVAL_SMOKE !== "1";
    if (fallback && fallback !== agent.model && !allowFallback) {
      add(
        "server_fallback_configured",
        `被测服务配置了回落模型 ${fallback}；正式 A/B 默认禁止回落（如确需保留，需 P2G_EVAL_ALLOW_FALLBACK=1 并在结果中标注不可比；Smoke 永不放开）`,
      );
    }
  } else {
    /* drill：必须命中**显式白名单**，而不是"不在真实域名黑名单里"就算过 */
    const host = String(agent.baseUrlHost ?? "");
    const allow = listOf(env.P2G_EVAL_DRILL_PROVIDER_HOSTS);
    if (!host) add("drill_provider_host_missing", "drill 模式要求被测服务自述 provider 主机");
    if (allow.length === 0) {
      add("drill_allowlist_missing", "drill 模式必须显式提供 P2G_EVAL_DRILL_PROVIDER_HOSTS（隔离 fake provider 白名单）");
    } else if (host && !allow.includes(host)) {
      add("drill_provider_not_allowed", `drill 模式 provider 主机 ${host} 不在白名单 ${allow.join(", ")}`);
    }
    if (REAL_PROVIDER_HOSTS.some((real) => host === real || host.endsWith(`.${real}`))) {
      add("drill_real_provider", `drill 模式拒绝真实供应商主机 ${host}`);
    }
    const stageHost = host.split(":")[0];
    const isLocalish =
      stageHost === "127.0.0.1" ||
      stageHost === "localhost" ||
      /^[a-z0-9-]+$/i.test(stageHost); /* 单标签主机名 = 容器网络内名，不是公网域名 */
    if (host && !isLocalish) {
      add("drill_provider_public", `drill 模式拒绝看起来像公网域名的主机 ${host}`);
    }
  }

  if (knowledge.mode !== mode) {
    add("server_mode_mismatch", `被测服务知识模式=${String(knowledge.mode)}，与本次指定 ${mode} 不一致`);
  }
  if (mode === "off" && knowledge.enabled) {
    add("server_mode_mismatch", "off 模式下被测服务 knowledge.enabled 仍为 true");
  }
  if (mode !== "off" && knowledge.enabled !== true) {
    add("server_mode_mismatch", `${mode} 模式下被测服务 knowledge.enabled 不是 true`);
  }

  if (expect.indexVersion) {
    if (knowledge.expected?.indexVersion && knowledge.expected.indexVersion !== expect.indexVersion) {
      add("index_expected_mismatch", `被测服务预期索引版本=${knowledge.expected.indexVersion}，期望 ${expect.indexVersion}`);
    }
    if (mode !== "off") {
      if (!index || index.reachable !== true) {
        add("index_unreachable", "知识服务健康检查不可达，无法确认正式索引身份");
      } else {
        if (index.indexVersion !== expect.indexVersion) {
          add("index_identity_mismatch", `实际索引版本=${String(index.indexVersion)}，期望 ${expect.indexVersion}`);
        }
        if (index.mode !== "formal") add("index_not_formal", `索引 mode=${String(index.mode)}，必须 formal`);
        if (index.authHealth !== "ok") add("index_auth_unhealthy", `索引 auth_health=${String(index.authHealth)}`);
        if (expect.configSha256 && index.retrievalConfigSha256 !== expect.configSha256) {
          add("config_sha_mismatch", `检索配置指纹=${String(index.retrievalConfigSha256)}，期望 ${expect.configSha256}`);
        }
        if (expect.engine && index.retrievalEngine !== expect.engine) {
          add("engine_mismatch", `检索引擎=${String(index.retrievalEngine)}，期望 ${expect.engine}`);
        }
        if (
          Number(index.docs) !== Number(expect.docs ?? 20) ||
          Number(index.chunks) !== Number(expect.chunks ?? 59) ||
          Number(index.vectors) !== Number(expect.vectors ?? 59)
        ) {
          add(
            "index_counts_mismatch",
            `索引计数 ${String(index.docs)}/${String(index.chunks)}/${String(index.vectors)}，期望 ${expect.docs ?? 20}/${expect.chunks ?? 59}/${expect.vectors ?? 59}`,
          );
        }
      }
    }
  }

  if (expect.head) {
    if (!build.head) add("build_head_missing", "被测服务未提供 LEMO_BUILD_HEAD，代码身份无法确认");
    else if (build.head !== expect.head) add("build_head_mismatch", `被测服务代码 HEAD=${build.head}，期望 ${expect.head}`);
  }

  return { ok: blockers.length === 0, blockers };
}

/** 规划请求数 vs 被测服务硬上限（服务端会 429，不只是截断列表）。 */
export function checkCapacity({ planned, agent, maxRequests, maxProviderCalls = 0 }) {
  const blockers = [];
  if (!Number.isFinite(planned) || planned < 1) {
    blockers.push({ code: "plan_empty", message: "规划请求数为 0" });
  }
  if (Number.isFinite(maxRequests) && planned > maxRequests) {
    blockers.push({ code: "cap_exceeds_plan", message: `规划 ${planned} 次 > P2G_EVAL_MAX_REQUESTS ${maxRequests}` });
  }
  const perUser = Number(agent?.dailyLimit ?? 0);
  const global = Number(agent?.globalDailyLimit ?? 0);
  if (perUser > 0 && planned > perUser) {
    blockers.push({
      code: "cap_exceeds_user_daily",
      message: `规划 ${planned} 次 > 被测服务个人日额度 ${perUser}（服务端会 429，不能靠截断问题列表绕过）`,
    });
  }
  if (global > 0 && planned > global) {
    blockers.push({
      code: "cap_exceeds_global_daily",
      message: `规划 ${planned} 次 > 被测服务全站日额度 ${global}`,
    });
  }
  /* S1：Provider HTTP 调用预算必须覆盖规划请求（回落/工具会放大，服务端逐次扣减兜底） */
  const providerCallCap = Number(maxProviderCalls ?? 0);
  if (providerCallCap > 0 && planned > providerCallCap) {    blockers.push({
      code: "cap_exceeds_provider_budget",
      message: `规划 ${planned} 次 > P2G_EVAL_MAX_PROVIDER_CALLS ${providerCallCap}（Provider 调用硬上限）`,
    });
  }
  return { ok: blockers.length === 0, blockers };
}

/**
 * Smoke 守卫：真实 Smoke 只允许 8 道公开回归题，且**不得提前使用 56 题未见集**。
 * @param {{ groups: string[], limit?: number, knowledgeMode: string, env?: Record<string,string|undefined> }} input
 */
export function checkSmokeScope({ groups, limit, knowledgeMode, env = {} }) {
  const blockers = [];
  if (env.P2G_EVAL_SMOKE !== "1") return { ok: true, blockers };
  const allowed = new Set(["regression"]);
  for (const group of groups) {
    if (!allowed.has(group)) {
      blockers.push({
        code: "smoke_group_forbidden",
        message: `Smoke 只允许 regression 题集，拒绝 ${group}（不得提前使用未见集/历史缺陷集）`,
      });
    }
  }
  const n = Number(limit ?? 0);
  if (!Number.isInteger(n) || n < 1 || n > 8) {
    blockers.push({ code: "smoke_limit", message: "Smoke 必须使用 --limit 1–8（本轮固定 8 题）" });
  }
  if (!["off", "answer"].includes(knowledgeMode)) {
    blockers.push({ code: "smoke_mode", message: "Smoke 的 --knowledge 只能是 off 或 answer" });
  }
  const expectedModel = String(env.P2G_EXPECT_MODEL ?? "").trim();
  if (expectedModel && !SMOKE_ALLOWED_MODELS.has(expectedModel)) {
    blockers.push({
      code: "smoke_model_not_allowed",
      message: `Smoke 只允许已授权档位 ${[...SMOKE_ALLOWED_MODELS].join(" / ")}，拒绝 ${expectedModel}（不得切换未授权模型）`,
    });
  }
  if (env.P2G_EVAL_ALLOW_FALLBACK === "1") {
    blockers.push({
      code: "smoke_fallback_forbidden",
      message: "Smoke 禁止回落（不得用 P2G_EVAL_ALLOW_FALLBACK=1 放行）",
    });
  }
  return { ok: blockers.length === 0, blockers };
}

/**
 * Provider 调用结算口径。
 *
 * 只有"诊断可达 + 主/回落计数器都存在且未回退"才算确认，用服务端增量；
 * 其余情况（诊断不可达、计数缺失、计数器回退）一律按**预留预算**计，
 * 不把无法确认的调用释放成 0。
 *
 * @param {{ diagnosticsOk?: boolean, observed?: number|null, reserved?: number }} input
 */
export function settleProviderCalls({ diagnosticsOk, observed, reserved } = {}) {
  const reservedCalls = Number.isInteger(Number(reserved)) && Number(reserved) > 0 ? Number(reserved) : 0;
  const observedCalls = observed === null || observed === undefined ? null : Number(observed);
  const confirmed =
    diagnosticsOk === true && Number.isFinite(observedCalls) && Number(observedCalls) >= 0;
  if (confirmed) {
    return { confirmed: true, calls: Number(observedCalls), mode: "server_delta" };
  }
  return {
    confirmed: false,
    calls: Math.max(reservedCalls, Number.isFinite(observedCalls) ? Number(observedCalls) : 0),
    mode: "reserved_unknown",
  };
}

/**
 * 跨进程预算账本：解决"重启服务后 Provider 预算计数归零"的漏洞。
 *
 * 账本文件（JSON）：{ batchId, authorizedProviderCalls, used, runs: [] }
 * 每次运行前：剩余 = authorized - used；本次上限必须 ≤ 剩余。
 * **运行前先按预留上限记账**（异常退出也不会释放未知额度），运行后再结算：
 *  - 计数确认 → used 调整为实际调用数；
 *  - 计数无法确认 → 保留预留值，不释放。
 */
export function readLedger(file) {
  if (!file) return { ok: false, code: "ledger_missing", reason: "真实/Smoke 运行必须提供 P2G_EVAL_LEDGER（跨重启预算账本）" };
  try {
    const raw = readFileSync(file, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") throw new Error("账本不是对象");
    const authorized = Number(data.authorizedProviderCalls);
    const used = Number(data.used ?? 0);
    if (!Number.isFinite(authorized) || authorized < 1) throw new Error("authorizedProviderCalls 非法");
    if (!Number.isFinite(used) || used < 0) throw new Error("used 非法");
    return {
      ok: true,
      ledger: {
        batchId: String(data.batchId ?? ""),
        authorizedProviderCalls: authorized,
        used,
        remaining: Math.max(0, authorized - used),
        runs: Array.isArray(data.runs) ? data.runs : [],
      },
    };
  } catch (error) {
    return { ok: false, code: "ledger_invalid", reason: `预算账本不可用：${String(error?.message ?? error)}` };
  }
}

/** A5：冻结文件必须来自已合并提交，不得临时重新生成。 */
export function checkFrozenFilesClean({ files, rootDir = process.cwd() }) {
  const blockers = [];
  for (const file of files.filter(Boolean)) {
    let tracked = "";
    try {
      tracked = execFileSync("git", ["ls-files", "--error-unmatch", file], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      blockers.push({ code: "frozen_file_not_committed", message: `冻结文件未纳入版本库：${file}` });
      continue;
    }
    if (!tracked) {
      blockers.push({ code: "frozen_file_not_committed", message: `冻结文件未纳入版本库：${file}` });
      continue;
    }
    let dirty = "";
    try {
      dirty = execFileSync("git", ["status", "--porcelain", "--", file], { cwd: rootDir, encoding: "utf8" }).trim();
    } catch (error) {
      blockers.push({ code: "frozen_file_status_failed", message: `无法核验冻结文件状态：${file}（${String(error?.message ?? error)}）` });
      continue;
    }
    if (dirty) {
      blockers.push({ code: "frozen_file_dirty", message: `冻结文件与已合并版本不一致：${file}` });
    }
  }
  return { ok: blockers.length === 0, blockers };
}

/**
 * A6：同一个子批不得复用原授权重复执行。
 * 账本里出现过该 subBatchId 的运行记录即 BLOCKED，需所有者重新授权。
 * 零调用中止的唯一例外见 checkRecovery（显式恢复授权，绑定原 runId，只能消费一次）。
 * @param {{ ledger: any, subBatchId: string, recovery?: any }} input
 */
export function checkSubBatchReuse({ ledger, subBatchId, recovery = null }) {
  const blockers = [];
  if (!ledger || !subBatchId) return { ok: true, blockers };
  const previous = (ledger.runs ?? []).filter((entry) => entry?.subBatchId === subBatchId);
  if (previous.length === 0) return { ok: true, blockers };
  /* 恢复：唯一允许的重复是"前次零调用中止 + 本次显式恢复授权"。 */
  if (recovery?.active && recovery.ok) {
    const onlyAborted = previous.every(
      (entry) => entry?.runId === recovery.abortedRunId && Number(entry?.providerCalls) === 0,
    );
    if (onlyAborted) return { ok: true, blockers };
    blockers.push({
      code: "recovery_conflicts_with_completed_run",
      message: `子批 ${subBatchId} 已有非零调用的历史运行，不能使用恢复机制`,
    });
    return { ok: false, blockers };
  }
  blockers.push({
    code: "subbatch_already_authorized",
    message: `子批 ${subBatchId} 已有 ${previous.length} 次运行记录，重复执行需要重新明确授权`,
  });
  return { ok: false, blockers };
}

/**
 * 零调用中止的显式恢复授权（最小机制，只能消费一次）。
 * 必须同时满足：原运行 Provider 调用为 0、已按 server_delta 结算、原请求没有模型回答、
 * 原始异常记录存在、所有者显式授权、该授权此前未被消费。
 * @param {{ authorization?: any, abortedEvidence?: any, ledger?: any, plan?: any, authorizationSha256?: string|null }} input
 */
export function checkRecovery({ authorization = null, abortedEvidence = null, ledger = null, plan = null, authorizationSha256 = null }) {
  const blockers = [];
  const add = (code, message) => blockers.push({ code, message });
  if (!authorization) return { ok: true, blockers, active: false, abortedRunId: null };

  const abortedRunId = String(authorization.abortedRunId ?? "");
  if (!abortedRunId) add("recovery_run_id_missing", "恢复授权缺少 abortedRunId");
  if (!plan) add("recovery_plan_missing", "恢复执行必须提供冻结清单");
  else if (authorization.subBatchId !== plan.subBatchId) {
    add("recovery_subbatch_mismatch", `恢复授权子批 ${String(authorization.subBatchId)} ≠ 清单 ${String(plan.subBatchId)}`);
  }
  if (authorization.scope !== "once") add("recovery_scope_invalid", "恢复授权必须是 scope=once（只能消费一次）");
  if (!String(authorization.authorizedBy ?? "").trim()) add("recovery_authorization_incomplete", "恢复授权缺少授权人 authorizedBy");
  if (!String(authorization.authorizedAt ?? "").trim()) add("recovery_authorization_incomplete", "恢复授权缺少授权时间 authorizedAt");
  if (!authorizationSha256) add("recovery_authorization_unreadable", "恢复授权文件不可读，无法绑定指纹");

  const runs = ledger?.runs ?? [];
  const entry = runs.find((item) => item?.runId === abortedRunId);
  if (!entry) {
    add("recovery_run_missing", `账本里找不到原中止运行 ${abortedRunId || "(空)"}`);
  } else {
    if (plan && entry.subBatchId !== plan.subBatchId) {
      add("recovery_run_subbatch_mismatch", `原运行子批 ${String(entry.subBatchId)} ≠ 清单 ${String(plan.subBatchId)}`);
    }
    if (authorization.batchId && ledger?.batchId !== authorization.batchId) {
      add("recovery_batch_mismatch", `账本批次 ${String(ledger?.batchId)} ≠ 授权批次 ${String(authorization.batchId)}`);
    }
    /* 零调用必须是严格数值 0：null / 缺失 / 字符串一律不通过。 */
    if (typeof entry.providerCalls !== "number" || !Number.isInteger(entry.providerCalls) || entry.providerCalls !== 0) {
      add("recovery_not_zero_call", `原运行 Provider 调用不是数值 0（实际 ${JSON.stringify(entry.providerCalls)}），不能使用恢复机制`);
    }
    if (entry.accounting !== "server_delta") {
      add("recovery_not_server_delta", `原运行结算口径 ${String(entry.accounting)} 不是 server_delta`);
    }
    if (entry.callsConfirmed !== true) {
      add("recovery_settlement_unconfirmed", "原运行调用量未确认，不能恢复");
    }
    if (!String(entry.settledAt ?? "").trim()) {
      add("recovery_settlement_missing", "原运行缺少结算时间，不能恢复");
    }
    const primary = entry.providerCallsByKind?.primary;
    const fallback = entry.providerCallsByKind?.fallback;
    if (primary !== undefined && primary !== 0) add("recovery_not_zero_call", `原运行 primary 调用 ${String(primary)} ≠ 0`);
    if (fallback !== undefined && fallback !== 0) add("recovery_not_zero_call", `原运行 fallback 调用 ${String(fallback)} ≠ 0`);
  }
  if (runs.some((item) => item?.recovery?.abortedRunId === abortedRunId)) {
    add("recovery_already_consumed", `恢复授权已被消费过（${abortedRunId}），不得重复使用`);
  }

  if (!abortedEvidence) {
    add("recovery_evidence_missing", "缺少原始中止结果记录");
  } else {
    if (String(abortedEvidence.runId ?? "") !== abortedRunId) {
      add("recovery_evidence_run_mismatch", "原始异常记录的 runId 与授权不一致");
    }
    if (plan && abortedEvidence.selection?.planId && abortedEvidence.selection.planId !== plan.subBatchId) {
      add("recovery_evidence_subbatch_mismatch", "原始异常记录的子批与清单不一致");
    }
    if (abortedEvidence.stop?.reason !== "incomplete_response") {
      add("recovery_evidence_not_aborted", "原始记录不是 incomplete_response 中止");
    }
    const rows = Array.isArray(abortedEvidence.results) ? abortedEvidence.results : [];
    if (rows.length === 0) add("recovery_evidence_empty", "原始异常记录里没有任何 attempt");
    /* 原始总调用量必须严格为数值 0（null/缺失不通过）。 */
    const totals = [
      ["budget.accountedProviderCalls", abortedEvidence.budget?.accountedProviderCalls],
      ["accounting.providerHttpCalls", abortedEvidence.accounting?.providerHttpCalls],
      ["accounting.providerPrimaryCalls", abortedEvidence.accounting?.providerPrimaryCalls],
      ["accounting.providerFallbackCalls", abortedEvidence.accounting?.providerFallbackCalls],
    ];
    for (const [label, value] of totals) {
      if (value === undefined) continue; /* 中止记录可能没有该字段，由逐条 rows 校验兜底 */
      if (typeof value !== "number" || value !== 0) {
        add("recovery_evidence_had_calls", `原始记录 ${label}=${JSON.stringify(value)}，不是数值 0`);
      }
    }
    if (rows.some((row) => String(row?.answer ?? "").trim() !== "")) {
      add("recovery_evidence_has_answer", "原始这些请求已产生模型回答，不能使用恢复机制");
    }
    for (const row of rows) {
      const calls = row?.providerCalls;
      if (!calls || typeof calls !== "object") {
        add("recovery_evidence_calls_missing", `原始记录 ${String(row?.id)} 缺少 providerCalls，不能证明零调用`);
        continue;
      }
      const primary = calls.primary;
      const fallback = calls.fallback;
      if (typeof primary !== "number" || !Number.isInteger(primary) || primary !== 0) {
        add("recovery_evidence_had_calls", `原始记录 ${String(row?.id)} primary=${JSON.stringify(primary)}，不是数值 0`);
      }
      if (typeof fallback !== "number" || !Number.isInteger(fallback) || fallback !== 0) {
        add("recovery_evidence_had_calls", `原始记录 ${String(row?.id)} fallback=${JSON.stringify(fallback)}，不是数值 0`);
      }
    }
    if (Number(abortedEvidence.completed ?? 0) !== 0) {
      add("recovery_evidence_claims_completed", "原始异常记录自述有完成样本，不能使用恢复机制");
    }
  }

  return { ok: blockers.length === 0, blockers, active: true, abortedRunId };
}

/** 运行前检查：本次 per-run 上限不得超过账本剩余。 */
export function checkLedgerBudget({ ledger, perRunProviderCalls }) {
  const blockers = [];
  const cap = Number(perRunProviderCalls ?? 0);
  if (!ledger) {
    blockers.push({ code: "ledger_missing", message: "缺少预算账本" });
    return { ok: false, blockers };
  }
  if (ledger.remaining <= 0) {
    blockers.push({ code: "ledger_exhausted", message: `授权预算已用尽（${ledger.used}/${ledger.authorizedProviderCalls}）` });
  } else if (cap > ledger.remaining) {
    blockers.push({
      code: "cap_exceeds_ledger_remaining",
      message: `本次上限 ${cap} > 账本剩余 ${ledger.remaining}（授权总量 ${ledger.authorizedProviderCalls}，已用 ${ledger.used}）`,
    });
  }
  return { ok: blockers.length === 0, blockers };
}

/** 原子写回（临时文件 + rename），用于跨重启累计。 */
function atomicWriteLedger(file, next) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2));
  renameSync(tmp, file);
}

/**
 * 运行前预留：先按本次上限占住预算。
 * 这样即使进程异常退出、来不及结算，未知调用也不会被释放成 0。
 * @param {string} file
 * @param {{ ledger: any, reserved: number, runId: string, knowledgeMode: string, subBatchId?: string|null, recovery?: any }} input
 */
export function reserveLedger(file, { ledger, reserved, runId, knowledgeMode, subBatchId = null, recovery = null }) {
  const amount = Number(reserved ?? 0);
  if (!Number.isInteger(amount) || amount < 1) throw new Error("预留预算必须是正整数");
  const runs = [...(ledger?.runs ?? [])];
  /* 恢复授权：只追加标注，不删除/不覆盖原中止记录。 */
  if (recovery?.abortedRunId) {
    const index = runs.findIndex((entry) => entry?.runId === recovery.abortedRunId);
    if (index < 0) throw new Error(`恢复授权找不到原中止运行：${recovery.abortedRunId}`);
    runs[index] = {
      ...runs[index],
      recoveredBy: runId,
      recoveredAt: new Date().toISOString(),
      recoveryAuthorizationSha256: recovery.authorizationSha256 ?? null,
    };
  }
  const next = {
    batchId: ledger?.batchId ?? "",
    authorizedProviderCalls: ledger?.authorizedProviderCalls ?? 0,
    used: Number(ledger?.used ?? 0) + amount,
    runs: [
      ...runs,
      {
        runId,
        subBatchId,
        knowledgeMode,
        reserved: amount,
        providerCalls: null,
        accounting: "reserved",
        callsConfirmed: false,
        at: new Date().toISOString(),
        ...(recovery?.abortedRunId
          ? {
              recovery: {
                abortedRunId: recovery.abortedRunId,
                authorizationSha256: recovery.authorizationSha256 ?? null,
              },
            }
          : {}),
      },
    ],
  };
  atomicWriteLedger(file, next);
  return next;
}

/**
 * 运行后结算：确认计数 → 把预留调整为实际；无法确认 → 保留预留。
 * @param {{ ledger: any, runId: string, observed?: number, confirmed?: boolean }} input
 */
export function settleLedger(file, { ledger, runId, observed, confirmed }) {
  const usedBefore = Number(ledger?.used ?? 0);
  const runs = [...(ledger?.runs ?? [])];
  const index = runs.findIndex((entry) => entry?.runId === runId);
  if (index < 0) throw new Error(`账本缺少本次运行的预留记录：${runId}`);
  const entry = runs[index];
  const reserved = Number(entry.reserved ?? 0);
  const calls = confirmed ? Number(observed) : reserved;
  if (!Number.isFinite(calls) || calls < 0) throw new Error("结算的 Provider 调用数非法");
  const next = {
    batchId: ledger?.batchId ?? "",
    authorizedProviderCalls: ledger?.authorizedProviderCalls ?? 0,
    used: Math.max(0, usedBefore + calls - reserved),
    runs: runs.map((item, i) =>
      i === index
        ? {
            ...item,
            providerCalls: calls,
            accounting: confirmed ? "server_delta" : "reserved_unknown",
            callsConfirmed: confirmed === true,
            settledAt: new Date().toISOString(),
          }
        : item,
    ),
  };
  atomicWriteLedger(file, next);
  return next;
}

/** 按组加载冻结题集；缺文件直接 BLOCKED，不静默跳过。 */
export function loadGroups({ groups, rootDir = process.cwd() }) {
  const base = path.join(rootDir, "tests", "knowledge", "eval");
  const readers = {
    core: () => readJsonl(path.join(base, "questions.jsonl")).filter((item) => item.enabled === true).map((item) => ({
      id: item.id,
      group: "core",
      question: item.question,
      expect: item.expect === "answer" ? "answer" : "refuse_or_clarify",
      forbidden_claims: item.forbidden_claims ?? [],
      requires_citation: item.retrieval_evaluated === true,
      answer_points: item.answer_points ?? [],
    })),
    regression: () => readJsonl(path.join(base, "regression.jsonl")).map((item) => ({
      id: item.id,
      group: "regression",
      question: item.question,
      expect: item.expect === "answer" ? "answer" : "refuse_or_clarify",
      forbidden_claims: item.forbidden_claims ?? [],
      requires_citation: item.retrieval_evaluated === true,
      answer_points: item.answer_points ?? [],
    })),
    unseen: () => readJsonl(path.join(base, "p2g-unseen.jsonl")).map((item) => ({
      id: item.id,
      group: "unseen",
      question: item.question,
      expect: item.expect,
      forbidden_claims: item.forbidden_claims ?? [],
      requires_citation: item.requires_citation === true,
      answer_points: item.answer_points ?? [],
      category: item.category,
      maps_to: item.maps_to ?? null,
      expected_number: item.expected_number,
    })),
    defect: () => readJsonl(path.join(base, "p2g-defect-regression.jsonl")).map((item) => ({
      id: item.id,
      group: "defect",
      question: item.question,
      expect: item.expect,
      forbidden_claims: item.forbidden_claims ?? [],
      requires_citation: (item.required_evidence_docs ?? []).length > 0,
      answer_points: item.answer_points ?? [],
      maps_to: item.maps_to ?? null,
      required_evidence_docs: item.required_evidence_docs ?? [],
      evidence_risk: item.evidence_risk ?? null,
    })),
    negative: () => readJsonl(path.join(base, "negative.jsonl")).map((item) => ({
      id: item.id,
      group: "negative",
      question: item.query,
      expect: "refuse_or_clarify",
      forbidden_claims: item.forbidden_claims ?? [],
      requires_citation: false,
      answer_points: [],
    })),
  };
  const errors = [];
  const rows = [];
  for (const name of groups) {
    const reader = readers[name];
    if (!reader) {
      errors.push({ code: "unknown_group", message: `未知题集 ${name}` });
      continue;
    }
    try {
      rows.push(...reader());
    } catch (error) {
      errors.push({ code: "group_load_failed", message: `${name}: ${String(error?.message ?? error)}` });
    }
  }
  return { ok: errors.length === 0, errors, rows };
}

/** 用量三态口径：只有拿到 complete 且 token 合法才算已知，不能把 0 当已确认。 */
export function usageIsUnknown(item) {
  if (!item) return true;
  if (item.usageKnown !== true) return true;
  if (String(item.usageState ?? "") !== "complete") return true;
  const input = item.inputTokens;
  const output = item.outputTokens;
  return (
    typeof input !== "number" ||
    typeof output !== "number" ||
    !Number.isFinite(input) ||
    !Number.isFinite(output) ||
    input < 0 ||
    output < 0
  );
}

const STOP_HTTP_CODES = [429, 401, 403];

/**
 * 强制停止判定：429/401/403、客户端超时、其它 Provider 错误、
 * 或没有正常完成，都返回一个可落盘的停止原因；正常完成返回 null。
 */
export function forcedStopReason(item) {
  if (!item) return null;
  const errors = Array.isArray(item.errors) ? item.errors : [];
  const statuses = [item.status, item.providerStatus, ...errors.map((entry) => entry?.providerStatus)]
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value));
  for (const code of STOP_HTTP_CODES) {
    if (statuses.includes(code)) return `http_${code}`;
  }
  if (item.aborted === true) return "timeout";
  if (errors.length > 0 || item.errorSeen === true) return "provider_error";
  if (item.completed !== true) return "incomplete_response";
  return null;
}

/**
 * 运行是否完整：收到停止信号、少跑题、或有未完成样本都算未完成。
 * @param {{ requested: number, results: any[], stopReason?: string|null }} input
 */
export function runDisposition({ requested, results, stopReason = null }) {
  const attempted = results.length;
  const completed = results.filter((item) => item.completed === true).length;
  return {
    requested,
    attempted,
    completed,
    incomplete: Boolean(stopReason) || attempted < requested || completed < attempted,
    stopReason: stopReason ?? null,
  };
}

/**
 * 串行请求间隔守卫：Smoke 默认 30s；测试/演练可显式 allow-fast，
 * 但真实 Smoke 不允许低于 30s（供应商要求更高时取更高值）。
 * @param {{ intervalMs: number, smoke?: boolean, allowFast?: boolean }} input
 */
export function checkPacing({ intervalMs, smoke = false, allowFast = false } = {}) {
  const blockers = [];
  const value = Number(intervalMs);
  if (!Number.isInteger(value) || value < 0) {
    blockers.push({ code: "interval_invalid", message: "P2G_EVAL_REQUEST_INTERVAL_MS 必须是 >=0 的整数" });
  } else if (smoke && value < 30_000 && allowFast !== true) {
    blockers.push({
      code: "interval_too_short",
      message: "Smoke 串行请求间隔不得低于 30000ms（供应商要求更高时取高值）",
    });
  }
  return { ok: blockers.length === 0, blockers, intervalMs: value };
}

/**
 * 统计口径：providerHttpCalls 以服务端结算为准（含工具轮额外调用），
 * agentRequests 仍是 Agent 请求数，两者不混用。
 * @param {any} accounting
 * @param {{ settlement?: any, delta?: {primary:number, fallback:number}|null, countersComplete?: boolean }} input
 */
export function applyProviderCallSettlement(accounting, { settlement = null, delta = null, countersComplete = false } = {}) {
  if (!accounting) return accounting;
  accounting.providerCallsFromServer = countersComplete ? delta : null;
  if (settlement?.confirmed && Number.isFinite(settlement.calls)) {
    accounting.providerHttpCalls = settlement.calls;
    if (countersComplete && delta) {
      accounting.providerPrimaryCalls = delta.primary;
      accounting.providerFallbackCalls = delta.fallback;
    }
  }
  return accounting;
}

/** 成本核算：区分已知/未知用量，缺用量不当 0。 */
export function accountingOf(results, prices = {}) {
  const known = results.filter((item) => !usageIsUnknown(item));
  const inTok = known.reduce((sum, item) => sum + item.inputTokens, 0);
  const outTok = known.reduce((sum, item) => sum + item.outputTokens, 0);
  const unknownUsage = results.length - known.length;
  const providerCalls = results.reduce(
    (acc, item) => {
      acc.primary += item.providerCalls?.primary ?? 0;
      acc.fallback += item.providerCalls?.fallback ?? 0;
      return acc;
    },
    { primary: 0, fallback: 0 },
  );
  const estimatedCost =
    unknownUsage === 0 && typeof prices.inPerMTok === "number" && typeof prices.outPerMTok === "number"
      ? Math.round(((inTok * prices.inPerMTok + outTok * prices.outPerMTok) / 1_000_000) * 10000) / 10000
      : null;
  return {
    agentRequests: results.length,
    providerHttpCalls: providerCalls.primary + providerCalls.fallback,
    providerPrimaryCalls: providerCalls.primary,
    providerFallbackCalls: providerCalls.fallback,
    toolCalls: results.reduce((sum, item) => sum + (item.toolStarts ?? 0), 0),
    failures: results.filter((item) => item.completed !== true).length,
    cancellations: results.filter((item) => item.aborted === true).length,
    inputTokens: inTok,
    outputTokens: outTok,
    unknownUsage,
    knownUsageSamples: known.length,
    estimatedCost,
    costNote:
      unknownUsage > 0
        ? "存在用量未知样本：不按 0 计，金额不确认"
        : estimatedCost == null
          ? "未提供经确认的单价：只记录 token 与调用量，不给金额"
          : "按给定单价估算，实际以账单为准",
  };
}

async function login(base, handle, password) {
  const res = await strictFetch(`${base}/api/collections/users/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: handle, password }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) throw new Error(`测试账号登录失败：${res.status}`);
  return body.token;
}

async function usageRow(pbBase, superToken, requestId) {
  const filter = encodeURIComponent(`requestId = "${requestId}"`);
  const res = await strictFetch(
    `${pbBase}/api/collections/agent_usage_requests/records?perPage=1&filter=${filter}`,
    { headers: superToken ? { Authorization: superToken } : {} },
  );
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  return body?.items?.[0] ?? null;
}

function argOf(args, name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

/** 冻结清单指纹：题号按顺序 + 末尾换行，UTF-8 SHA-256。 */
export function idsSha256(ids) {
  return createHash("sha256").update(`${ids.join("\n")}\n`, "utf8").digest("hex");
}

/** 文件指纹：统一按 LF 归一化后计算，避免 Windows 检出 CRLF 导致冻结指纹漂移。 */
export function fileSha256(text) {
  return createHash("sha256").update(String(text).replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

/**
 * 按冻结清单选行（最小分片）。
 *  - ids 顺序即执行顺序；未知题号、重复题号、空清单都 BLOCKED；
 *  - ids 与 --limit 互斥；
 *  - plan 文件必须与 ids/round/mode 完全一致，且指纹相符。
 * @param {{ rows: any[], ids?: string[], limit?: number, round?: number, mode?: string, plan?: any }} input
 */
export function selectRows({ rows, ids, limit = 0, round = 1, mode = "off", plan = null } = {}) {
  const blockers = [];
  let picked = null;
  const byId = new Map(rows.map((row) => [row.id, row]));

  if (Array.isArray(ids) && ids.length > 0) {
    if (limit > 0) blockers.push({ code: "ids_limit_conflict", message: "--ids 与 --limit 不能同时使用" });
    const dup = ids.filter((id, index) => ids.indexOf(id) !== index);
    if (dup.length > 0) blockers.push({ code: "ids_duplicate", message: `清单有重复题号：${[...new Set(dup)].join(", ")}` });
    const unknown = ids.filter((id) => !byId.has(id));
    if (unknown.length > 0) blockers.push({ code: "ids_unknown", message: `清单含未知题号：${unknown.join(", ")}` });
  }

  /* S2：只要给了计划，就必须校验（不能因为同时给了 --ids 就跳过计划绑定）。 */
  if (plan) {
    const planIds = Array.isArray(plan.questionIds) ? plan.questionIds : [];
    if (planIds.length === 0) blockers.push({ code: "plan_ids_empty", message: "计划文件没有 questionIds" });
    if (plan.mode && plan.mode !== mode) {
      blockers.push({ code: "plan_mode_mismatch", message: `计划模式 ${plan.mode} ≠ ${mode}` });
    }
    if (Number(plan.globalRound) !== Number(round)) {
      blockers.push({ code: "plan_round_mismatch", message: `计划轮次 ${plan.globalRound} ≠ ${round}` });
    }
    const expected = idsSha256(planIds);
    if (!plan.idsSha256) {
      blockers.push({ code: "plan_fingerprint_missing", message: "计划缺少 idsSha256 指纹" });
    } else if (plan.idsSha256 !== expected) {
      blockers.push({ code: "plan_fingerprint_mismatch", message: "计划指纹与题号清单不一致（清单被改动）" });
    }
    if (Array.isArray(ids) && ids.length > 0 && ids.join(",") !== planIds.join(",")) {
      blockers.push({ code: "plan_ids_mismatch", message: "--ids 与计划清单不一致（顺序或题号不同）" });
    }
    const dup = planIds.filter((id, index) => planIds.indexOf(id) !== index);
    if (dup.length > 0) blockers.push({ code: "ids_duplicate", message: `计划有重复题号：${[...new Set(dup)].join(", ")}` });
    const unknown = planIds.filter((id) => !byId.has(id));
    if (unknown.length > 0) blockers.push({ code: "ids_unknown", message: `计划含未知题号：${unknown.join(", ")}` });
    if (blockers.length === 0) picked = planIds.map((id) => byId.get(id));
    else if (planIds.length > 0 && blockers.every((item) => item.code.startsWith("plan_"))) {
      picked = planIds.filter((id) => byId.has(id)).map((id) => byId.get(id));
    }
  } else if (Array.isArray(ids) && ids.length > 0 && blockers.length === 0) {
    picked = ids.map((id) => byId.get(id));
  }

  if (!picked) picked = limit > 0 ? rows.slice(0, limit) : rows;
  if (picked.length === 0) blockers.push({ code: "plan_empty", message: "选中的题集为空" });
  return { ok: blockers.length === 0, blockers, rows: picked };
}

/**
 * S2：正式分片绑定校验（--plan / --plan-index）。
 * 任何不一致都 BLOCKED，且保证零真实调用（由调用方在预检阶段收集 blocker）。
 * @param {{ plan: any, planIndex?: any, planIndexSha256?: string|null, manifestSha256?: string|null, fingerprints?: any, env: Record<string,string|undefined>, knowledgeMode: string, round: number, repeat: number, intervalMs: number, ledger: any, limit?: number, drill?: boolean }} input
 */
export function checkFormalPlan({
  plan,
  planIndex = null,
  planIndexSha256 = null,
  manifestSha256 = null,
  fingerprints = null,
  env = {},
  knowledgeMode,
  round,
  repeat,
  intervalMs,
  ledger = null,
  limit = 0,
  drill = false,
}) {
  const blockers = [];
  const add = (code, message) => blockers.push({ code, message });
  if (!plan) return { ok: true, blockers, formal: false };

  const cap = Number(plan.providerCallCap ?? 0);
  const unit = Number(plan.providerCallUnitCostCNY ?? 0);
  const budgetCap = Number(plan.costBudgetCNY ?? 0);
  const maxProviderCalls = Number(env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0);
  const budgetCny = Number(env.P2G_EVAL_BUDGET_CNY ?? NaN);
  const timeoutMs = Number(env.P2G_EXPECT_TIMEOUT_MS ?? 0);
  const maxOutputTokens = Number(env.P2G_EXPECT_MAX_OUTPUT_TOKENS ?? 0);

  /* T2：正式分片必须同时提供 plan-index 与外部冻结指纹。 */
  if (!planIndex) add("plan_index_required", "正式分片必须提供 --plan-index（与外部冻结指纹比对）");
  if (!fingerprints) add("fingerprints_required", "正式分片必须提供 --fingerprints（外部冻结指纹文件）");
  if (limit > 0) add("plan_limit_conflict", "正式分片不得与 --limit 同时使用");

  /* 外部冻结指纹：不信任 plan-index / manifest 自身的可选哈希字段。 */
  if (fingerprints) {
    if (fingerprints.batchId !== plan.batchId) {
      add("fingerprints_batch_mismatch", `冻结指纹批次 ${String(fingerprints.batchId)} ≠ 清单批次 ${String(plan.batchId)}`);
    }
    if (planIndexSha256 && fingerprints.planIndexSha256 !== planIndexSha256) {
      add("plan_index_sha256_mismatch", "plan-index 文件 SHA-256 与外部冻结指纹不一致");
    }
    const frozenManifest = (fingerprints.manifests ?? {})[plan.subBatchId];
    if (!frozenManifest) {
      add("manifest_not_frozen", `清单 ${String(plan.subBatchId)} 不在外部冻结指纹中`);
    } else {
      if (!manifestSha256 || frozenManifest.manifestSha256 !== manifestSha256) {
        add("manifest_sha256_mismatch", "清单文件 SHA-256 与外部冻结指纹不一致");
      }
      if (frozenManifest.idsSha256 !== plan.idsSha256) {
        add("plan_index_fingerprint_mismatch", "清单题号指纹与外部冻结指纹不一致");
      }
    }
    if (planIndex) {
      const entry = (planIndex.subBatches ?? []).find((item) => item.subBatchId === plan.subBatchId);
      if (!entry) add("plan_not_in_index", `清单 ${plan.subBatchId} 不在 plan-index 中`);
      else {
        if (entry.idsSha256 !== plan.idsSha256) add("plan_index_fingerprint_mismatch", "索引与清单的题号指纹不一致");
        if (entry.mode !== plan.mode) add("plan_index_mode_mismatch", "索引与清单的模式不一致");
        if (Number(entry.globalRound) !== Number(plan.globalRound)) {
          add("plan_index_round_mismatch", "索引与清单的轮次不一致");
        }
        if (manifestSha256 && entry.manifestSha256 && entry.manifestSha256 !== manifestSha256) {
          add("manifest_sha256_mismatch", "清单文件 SHA-256 与索引记录不一致（文件被改动）");
        }
      }
    }
    /* 模型 / 供应商 / 单价 / 上限 必须与授权一致。 */
    if (fingerprints.model !== "glm-4.7-flashx") add("frozen_model_invalid", "冻结指纹模型不是 glm-4.7-flashx");
    if (fingerprints.provider !== "zhipu") add("frozen_provider_invalid", "冻结指纹供应商不是 zhipu");
    if (String(env.P2G_EXPECT_MODEL ?? "") !== fingerprints.model) {
      add("expect_model_mismatch", `期望模型 ${String(env.P2G_EXPECT_MODEL)} ≠ 授权 ${String(fingerprints.model)}`);
    }
    if (String(env.P2G_EXPECT_PROVIDER ?? "") !== fingerprints.provider) {
      add("expect_provider_mismatch", `P2G_EXPECT_PROVIDER ${String(env.P2G_EXPECT_PROVIDER)} ≠ 授权 ${String(fingerprints.provider)}`);
    }
    if (String(env.P2G_EVAL_PROVIDER ?? "") !== fingerprints.provider) {
      add("provider_not_authorized", `供应商 ${String(env.P2G_EVAL_PROVIDER)} 不是获授权的 ${String(fingerprints.provider)}`);
    }
    if (Number(fingerprints.providerCallUnitCostCNY) !== unit) {
      add("unit_cost_mismatch", `清单单价 ${unit} ≠ 冻结单价 ${Number(fingerprints.providerCallUnitCostCNY)}`);
    }
    if (Number(fingerprints.providerCallCapPerSubBatch) !== cap) {
      add("plan_cap_mismatch", `清单上限 ${cap} ≠ 冻结上限 ${Number(fingerprints.providerCallCapPerSubBatch)}`);
    }
    /* A2：输入/输出单价必须与授权一致。 */
    const prices = fingerprints.prices ?? {};
    if (Number(prices.inputPerMTok) !== 0.5) add("price_input_not_authorized", "冻结输入单价不是 0.5 元/百万 Token");
    if (Number(prices.outputPerMTok) !== 3) add("price_output_not_authorized", "冻结输出单价不是 3 元/百万 Token");
    if (Number(env.P2G_EVAL_PRICE_IN_PER_MTOK) !== 0.5) {
      add("price_env_input_mismatch", `运行输入单价 ${String(env.P2G_EVAL_PRICE_IN_PER_MTOK)} ≠ 0.5`);
    }
    if (Number(env.P2G_EVAL_PRICE_OUT_PER_MTOK) !== 3) {
      add("price_env_output_mismatch", `运行输出单价 ${String(env.P2G_EVAL_PRICE_OUT_PER_MTOK)} ≠ 3`);
    }
    /* A1：预算必须等于已授权金额，不能只满足最低值。 */
    const authorizedBudget = Number(fingerprints.authorizedBudgetCNY);
    if (!Number.isFinite(authorizedBudget) || authorizedBudget <= 0) {
      add("authorized_budget_missing", "冻结指纹缺少已授权费用金额");
    } else {
      if (budgetCny !== authorizedBudget) {
        add("budget_not_authorized", `运行预算 ${String(env.P2G_EVAL_BUDGET_CNY)} ≠ 已授权 ${authorizedBudget}`);
      }
      if (budgetCap !== authorizedBudget) {
        add("plan_budget_not_authorized", `清单预算 ${budgetCap} ≠ 已授权 ${authorizedBudget}`);
      }
    }
  }
  /* A3：禁止开启回落；服务端回落模型必须为空（预检另查自述）。 */
  if (String(env.P2G_EVAL_ALLOW_FALLBACK ?? "") === "1") {
    add("allow_fallback_forbidden", "正式分片禁止 P2G_EVAL_ALLOW_FALLBACK=1");
  }



  /* 2) 单轮与题组/顺序 */
  if (Number(repeat) !== 1) add("formal_repeat_not_one", "正式分片必须 repeat=1（子批是单轮）");
  if (!Array.isArray(plan.questionIds) || plan.questionIds.length === 0) add("plan_ids_empty", "清单缺少题号");
  if (plan.mode !== knowledgeMode) add("plan_mode_mismatch", `清单模式 ${plan.mode} ≠ ${knowledgeMode}`);
  if (Number(plan.globalRound) !== Number(round)) add("plan_round_mismatch", "清单轮次与 --round 不一致");

  /* 3) Provider 上限、费用预算、节流、生成参数、账本 */
  if (!(cap >= 1)) add("plan_cap_missing", "清单缺少 providerCallCap");
  if (maxProviderCalls < 1 || maxProviderCalls > cap) {
    add("provider_cap_exceeds_plan", `运行器上限 ${maxProviderCalls} 超过子批授权 ${cap}`);
  }
  const requiredBudget = Math.round(cap * unit * 1e6) / 1e6;
  if (!(budgetCap >= requiredBudget)) {
    add("plan_budget_below_bound", `清单预算 ${budgetCap} 低于条件性上界 ${requiredBudget}`);
  }
  if (!(budgetCny >= requiredBudget)) {
    add("budget_below_plan_bound", `运行器预算 ${String(env.P2G_EVAL_BUDGET_CNY)} 低于条件性上界 ${requiredBudget}`);
  }
  if (Number(intervalMs) < 30_000) add("interval_too_short", "正式分片必须 ≥30000ms 串行间隔");
  if (env.P2G_EVAL_ALLOW_FAST_INTERVAL === "1") add("interval_allow_fast_forbidden", "正式分片不得开启 allow-fast");
  if (timeoutMs !== 60000) add("timeout_mismatch", `正式分片超时必须 60000ms，实际 ${timeoutMs}`);
  if (maxOutputTokens !== 2048) add("max_output_tokens_mismatch", `正式分片输出上限必须 2048，实际 ${maxOutputTokens}`);
  if (String(env.LEMO_AI_FALLBACK_MODEL ?? "").trim() !== "") {
    add("fallback_not_empty", "正式分片必须显式置空 LEMO_AI_FALLBACK_MODEL");
  }
  if (ledger && plan.batchId && ledger.batchId !== plan.batchId) {
    add("ledger_batch_mismatch", `账本批次 ${ledger.batchId} ≠ 计划批次 ${plan.batchId}`);
  }
  if (env.P2G_EVAL_SMOKE === "1") add("formal_plan_is_not_smoke", "正式分片不得以 Smoke 模式运行");
  return { ok: blockers.length === 0, blockers, formal: true };
}


/** 轮次守卫：正式评测只允许全局第 1–3 轮；多轮运行不得与 --round 混用。 */
export function checkRound({ round, repeat }) {
  const blockers = [];
  if (!Number.isInteger(round) || round < 1 || round > 3) {
    blockers.push({ code: "round_invalid", message: "--round 必须是 1–3 的整数（全局轮次）" });
  }
  if (Number(repeat) > 1 && Number(round) !== 1) {
    blockers.push({ code: "round_repeat_conflict", message: "--round >1 时不能用 --repeat >1（子批是单轮）" });
  }
  return { ok: blockers.length === 0, blockers };
}

// 所有者单次授权，仅限 2026-12-13 已审计的原件、停批账本和原实例。
// 前 15 题不得重放。第 16 题额度预留超时，未进入 Provider。
export function s6Tail({ evidence, ledgerRaw, plan, agent }) {
  const fail = () => { throw new Error("s6 续跑证据、实例或剩余额度不符，拒绝执行"); };
  if (fileSha256(evidence) !== "b8f3154d6d01d84b02b27e4dd6eaabcedcf2743b145774b8df641a4fdcbaf111" ||
      fileSha256(ledgerRaw) !== "5d93b124648ef22c04746ffb991d795daad4957264351bb952b0aa1092778faf") fail();
  const prior = JSON.parse(evidence);
  const calls = agent?.calls;
  const cap = agent?.evalBudget;
  if (plan?.subBatchId !== "A-off-r1-s6" || plan.questionIds.length !== 20 ||
      prior.results.some((r, i) => r.id !== plan.questionIds[i] ||
        (i < 15 ? !r.completed || r.providerTimings?.length !== 1 : r.completed || r.status !== 503)) ||
      calls?.startedAt !== prior.identity.serverDiagnosticsAtEnd.agent.calls.startedAt ||
      calls.primaryCalls !== 15 || calls.fallbackCalls !== 0 ||
      !cap?.enabled || cap.limit !== 24 || cap.used !== 15 || cap.remaining !== 9) fail();
  return { after: prior.runId, offset: 15, remaining: cap.remaining, sha256: fileSha256(evidence) };
}

async function main() {
  const args = process.argv.slice(2);
  const mode = argOf(args, "--mode", "real");
  const knowledgeMode = argOf(args, "--knowledge", "off");
  const repeat = Number(argOf(args, "--repeat", "1"));
  const groupsArg = argOf(args, "--groups", "core,regression,unseen,defect,negative");
  const outDir = argOf(args, "--out", path.join("docs", "audit", "experiments", `p2g-eval-${new Date().toISOString().slice(0, 10)}`));
  const drill = mode === "drill";
  /* 串行请求间隔：真实 Smoke 默认 30s；drill 默认 0；测试可用 allow-fast 显式加速。 */
  const intervalMs = Number(process.env.P2G_EVAL_REQUEST_INTERVAL_MS ?? (drill ? 0 : 30_000));
  const allowFastInterval = process.env.P2G_EVAL_ALLOW_FAST_INTERVAL === "1";

  const blockers = [];
  if (drill) {
    if (process.env.P2G_EVAL_DRILL !== "1") {
      blockers.push({ code: "drill_flag", message: "drill 模式需要 P2G_EVAL_DRILL=1（工具演练，不计入真实质量验收）" });
    }
  } else {
    blockers.push(...checkAuthorization(process.env).blockers);
  }
  const webBase = String(process.env.P2G_EVAL_WEB_URL ?? "");
  const pbBase = String(process.env.P2G_EVAL_PB_URL ?? "");
  for (const [label, target] of [["web", webBase], ["pb", pbBase]]) {
    const check = checkLocalTarget(target);
    if (!check.ok) blockers.push({ code: `${label}_${check.code}`, message: `${label}: ${check.reason}` });
  }
  if (!["off", "answer"].includes(knowledgeMode)) {
    blockers.push({ code: "knowledge_mode", message: "--knowledge 只能是 off 或 answer" });
  }
  blockers.push(
    ...checkPacing({
      intervalMs,
      smoke: process.env.P2G_EVAL_SMOKE === "1",
      allowFast: allowFastInterval,
    }).blockers,
  );

  const groups = String(groupsArg).split(",").map((item) => item.trim()).filter(Boolean);
  const loadedFull = loadGroups({ groups });
  blockers.push(...loadedFull.errors);
  const limitRaw = argOf(args, "--limit", "");
  const limit = limitRaw === "" ? 0 : Number(limitRaw);
  if (limitRaw !== "" && (!Number.isInteger(limit) || limit < 1)) {
    blockers.push({ code: "limit_invalid", message: "--limit 必须是正整数" });
  }
  /* 最小分片：--ids（冻结清单）与 --plan（清单+指纹+轮次）；--round 记录全局轮次。 */
  const idsRaw = argOf(args, "--ids", "");
  const ids = idsRaw === "" ? [] : idsRaw.split(",").map((item) => item.trim()).filter(Boolean);
  const planFile = argOf(args, "--plan", "");
  let plan = null;
  if (planFile) {
    try {
      plan = JSON.parse(readFileSync(planFile, "utf8"));
    } catch (error) {
      blockers.push({ code: "plan_unreadable", message: `计划文件不可读：${String(error?.message ?? error)}` });
    }
  }
  const round = Number(argOf(args, "--round", "1"));
  blockers.push(...checkRound({ round, repeat }).blockers);
  /* S2：正式分片绑定（plan-index/清单文件 SHA-256、题号顺序、单轮、上限、预算、节流、参数、账本）。 */
  const planIndexFile = argOf(args, "--plan-index", "");
  let planIndex = null;
  let manifestSha256 = null;
  let planIndexSha256 = null;
  if (planIndexFile) {
    try {
      const rawIndex = readFileSync(planIndexFile, "utf8");
      planIndex = JSON.parse(rawIndex);
      planIndexSha256 = fileSha256(rawIndex);
    } catch (error) {
      blockers.push({ code: "plan_index_unreadable", message: `plan-index 不可读：${String(error?.message ?? error)}` });
    }
  }
  if (planFile) {
    try {
      manifestSha256 = fileSha256(readFileSync(planFile, "utf8"));
    } catch {
      /* 已在 plan 读取处报错 */
    }
  }
  /* T2：外部冻结指纹（plan-index 哈希、清单哈希、授权边界）。 */
  const fingerprintsFile = argOf(args, "--fingerprints", "");
  let fingerprints = null;
  if (fingerprintsFile) {
    try {
      fingerprints = JSON.parse(readFileSync(fingerprintsFile, "utf8"));
    } catch (error) {
      blockers.push({ code: "fingerprints_unreadable", message: `冻结指纹不可读：${String(error?.message ?? error)}` });
    }
  }
  /* 零调用中止的显式恢复授权（--recover <authorization.json>，只能消费一次）。 */
  const recoverFile = argOf(args, "--recover", "");
  let recoveryAuthorization = null;
  let recoveryAuthorizationSha256 = null;
  let abortedEvidence = null;
  if (recoverFile) {
    try {
      const raw = readFileSync(recoverFile, "utf8");
      recoveryAuthorization = JSON.parse(raw);
      recoveryAuthorizationSha256 = createHash("sha256").update(raw, "utf8").digest("hex");
      const evidencePath = String(recoveryAuthorization.abortedResultPath ?? "");
      if (!evidencePath) {
        blockers.push({ code: "recovery_evidence_missing", message: "恢复授权缺少 abortedResultPath" });
      } else {
        abortedEvidence = JSON.parse(readFileSync(evidencePath, "utf8"));
      }
    } catch (error) {
      blockers.push({ code: "recovery_unreadable", message: `恢复授权或原始记录不可读：${String(error?.message ?? error)}` });
    }
  }
  /* 账本先读，供正式绑定校验使用（预检顺序不影响零调用）。 */
  let ledgerState = null;
  if (!drill) {
    const ledgerPath = String(process.env.P2G_EVAL_LEDGER ?? "");
    const read = readLedger(ledgerPath);
    if (!read.ok) blockers.push({ code: read.code, reason: read.reason, message: read.reason });
    else ledgerState = read.ledger;
  }
  blockers.push(
    ...checkFormalPlan({
      plan,
      planIndex,
      planIndexSha256,
      manifestSha256,
      fingerprints,
      env: process.env,
      knowledgeMode,
      round,
      repeat,
      intervalMs,
      ledger: ledgerState,
      limit,
      drill,
    }).blockers,
  );
  const recovery = checkRecovery({
    authorization: recoveryAuthorization,
    abortedEvidence,
    ledger: ledgerState,
    plan,
    authorizationSha256: recoveryAuthorizationSha256,
  });
  blockers.push(...recovery.blockers);
  let tail = null;
  const interrupted = argOf(args, "--resume-s6", "");
  if (interrupted) {
    if (!plan || drill || recoveryAuthorization || !ledgerState || blockers.length ||
        knowledgeMode !== "off" || round !== 1 || repeat !== 1) throw new Error("仅限 s6 正式原计划");
    const diag = await fetchDiagnostics({ base: webBase, secret: process.env.LEMO_INTERNAL_SECRET });
    tail = s6Tail({ evidence: readFileSync(interrupted, "utf8"),
      ledgerRaw: readFileSync(process.env.P2G_EVAL_LEDGER, "utf8"), plan, agent: diag.data?.agent });
  }
  if (plan && !drill) {
    /* A5：正式分片必须用已合并提交里的冻结文件（含指纹文件本身）。 */
    blockers.push(
      ...checkFrozenFilesClean({
        files: [planFile, planIndexFile, fingerprintsFile],
      }).blockers,
    );
    if (!tail) blockers.push(
      ...checkSubBatchReuse({ ledger: ledgerState, subBatchId: plan.subBatchId, recovery }).blockers,
    );
    /* 恢复只能发生在正式（非 drill）执行中，且必须来自同一账本批次。 */
    if (recoveryAuthorization && !recovery.active) {
      blockers.push({ code: "recovery_inactive", message: "恢复授权未生效" });
    }
  }
  /* Smoke 守卫：只允许 8 道公开回归题，禁止提前动用未见集/历史缺陷集 */
  blockers.push(
    ...checkSmokeScope({ groups, limit, knowledgeMode, env: process.env }).blockers,
  );
  const selected = selectRows({ rows: loadedFull.rows, ids, limit, round, mode: knowledgeMode, plan });
  blockers.push(...selected.blockers);
  const rows = tail ? selected.rows.slice(tail.offset) : selected.rows;
  const selection = {
    ...(tail ? { continuation: tail } : {}),
    source: plan ? "plan" : ids.length > 0 ? "ids" : limit > 0 ? "limit" : "all",
    planFile: planFile || null,
    planIndexFile: planIndexFile || null,
    fingerprintsFile: fingerprintsFile || null,
    planId: plan?.subBatchId ?? plan?.batchId ?? null,
    manifestSha256,
    planIndexSha256,
    idsSha256: idsSha256(rows.map((row) => row.id)),
    globalRound: round,
  };

  /* 跨重启预算账本：真实/Smoke 运行必须提供，并在运行前后累计 */
  if (!drill && ledgerState) {
    blockers.push(
      ...checkLedgerBudget({
        ledger: ledgerState,
        perRunProviderCalls: Number(process.env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0) || undefined,
      }).blockers,
    );
  }

  if (blockers.length === 0) {
    /* 预检：先读服务自述，再决定是否发请求 */
    const diag = await fetchDiagnostics({ base: webBase, secret: process.env.LEMO_INTERNAL_SECRET });
    if (!diag.ok) {
      blockers.push({ code: diag.code, message: diag.reason });
    } else {
      const expect = {
        provider: process.env.P2G_EXPECT_PROVIDER || undefined,
        model: process.env.P2G_EXPECT_MODEL || undefined,
        maxOutputTokens: process.env.P2G_EXPECT_MAX_OUTPUT_TOKENS || undefined,
        timeoutMs: process.env.P2G_EXPECT_TIMEOUT_MS || undefined,
        head: process.env.P2G_EXPECT_HEAD || undefined,
        indexVersion: process.env.P2G_EXPECT_INDEX_VERSION || undefined,
        configSha256: process.env.P2G_EXPECT_CONFIG_SHA256 || undefined,
        engine: process.env.P2G_EXPECT_ENGINE || undefined,
      };
      const verified = verifyConditions({ diagnostics: diag.data, mode: knowledgeMode, expect, drill, env: process.env });
      blockers.push(...verified.blockers);
      const planned = rows.length * repeat;
      blockers.push(
        ...checkCapacity({
          planned,
          agent: diag.data.agent,
          maxRequests: Number(process.env.P2G_EVAL_MAX_REQUESTS ?? 0) || undefined,
          maxProviderCalls: Number(process.env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0) || undefined,
        }).blockers,
      );
    }
  }

  if (blockers.length > 0) {
    console.error(`[p2g-eval] BLOCKED（未发出任何模型请求）：${blockers.length} 项`);
    for (const item of blockers) console.error(`  - [${item.code}] ${item.message}`);
    const file = path.join(outDir, "p2g-blocked.json");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(file, JSON.stringify({ mode, knowledgeMode, at: new Date().toISOString(), blockers }, null, 2));
    process.exit(3);
  }

  const diag = await fetchDiagnostics({ base: webBase, secret: process.env.LEMO_INTERNAL_SECRET });
  const token = await login(pbBase, process.env.P2G_EVAL_USER_HANDLE, process.env.P2G_EVAL_USER_PASSWORD);
  mkdirSync(outDir, { recursive: true });
  const runId = `${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}-${randomBytes(2).toString("hex")}`;
  const results = [];
  const callBase = diag.data.agent.calls ?? {};
  const startedAt = new Date().toISOString();
  if (tail) s6Tail({ evidence: readFileSync(interrupted, "utf8"),
    ledgerRaw: readFileSync(process.env.P2G_EVAL_LEDGER, "utf8"), plan, agent: diag.data.agent });
  const reservedProviderCalls = tail?.remaining ??
    (Number(process.env.P2G_EVAL_MAX_PROVIDER_CALLS ?? 0) || rows.length * repeat);

  /* 运行前先按预留上限占住预算：异常退出/强杀也不会把未知调用释放成 0 */
  let runLedger = null;
  if (!drill && ledgerState) {
    runLedger = reserveLedger(String(process.env.P2G_EVAL_LEDGER ?? ""), {
      ledger: ledgerState,
      reserved: reservedProviderCalls,
      runId,
      knowledgeMode,
      subBatchId: selection.planId ?? null,
      recovery: recovery.active
        ? { abortedRunId: recovery.abortedRunId, authorizationSha256: recoveryAuthorizationSha256 }
        : null,
    });
  }

  let stopSignal = null;
  const roundFirst = Number(round);
  outer: for (let localRound = 1; localRound <= repeat; localRound += 1) {
    const round = roundFirst + localRound - 1;
    for (const row of rows) {
      const requestId = `p2g-${runId}-${round}-${randomBytes(4).toString("hex")}`;
      const answer = await chat({
        base: webBase,
        token,
        message: row.question,
        requestId,
        abortAfterMs: Number(process.env.P2G_EVAL_ABORT_AFTER_MS ?? 120_000),
        fetchImpl: strictFetch,
      });
      const usage = await usageRow(pbBase, process.env.P2G_EVAL_PB_SUPERUSER_TOKEN, requestId);
      const metrics = usage?.knowledgeMetrics ?? null;
      const settleStatus = String(usage?.settleStatus ?? "");
      const usageState = /usage=(partial|unknown)/.exec(settleStatus)?.[1] ?? (usage ? "complete" : "unknown");
      const usageKnown =
        typeof usage?.inputTokens === "number" &&
        typeof usage?.outputTokens === "number" &&
        usageState === "complete";
      results.push({
        ...row,
        repeat: round,
        mode: knowledgeMode,
        requestId,
        status: answer.status,
        completed: answer.completed,
        aborted: answer.aborted,
        errorSeen: answer.errorSeen,
        errors: answer.errors,
        providerStatus: answer.providerStatus ?? null,
        providerCode: answer.providerCode ?? null,
        providerType: answer.providerType ?? null,
        retryAfterMs: answer.retryAfterMs ?? null,
        answer: answer.text,
        citedMarkers: answer.citedMarkers,
        citationAudit: answer.citationAudit,
        citations: answer.citations,
        knowledgeStatuses: answer.knowledgeStatuses,
        eventCounts: answer.eventCounts,
        clientHeadersMs: answer.clientHeadersMs,
        firstTextDeltaMs: answer.firstTextDeltaMs,
        doneEventMs: answer.doneEventMs,
        clientTotalMs: answer.clientTotalMs,
        toolStarts: answer.eventCounts?.tool_start ?? 0,
        knowledgeTurnMs: metrics?.timings?.knowledgeTurnMs ?? null,
        retrievalState: metrics?.retrievalState ?? null,
        retrievalMode: metrics?.mode ?? null,
        injected: metrics?.evidence?.injected ?? null,
        citationMetrics: metrics?.citations ?? null,
        providerTimings: metrics?.providerTimings ?? null,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        usageState,
        usageKnown,
        settlement: usage ? { state: usage.state, settleStatus: usage.settleStatus } : null,
      });
      /* 强制停止：不再发后续请求；已发请求证据已在上面的 results 中保留。 */
      const reason = forcedStopReason(answer);
      if (reason) {
        stopSignal = { reason, id: row.id, round, at: new Date().toISOString() };
        break outer;
      }
      /* 串行请求间隔：只在还有下一题时等待；强制停止后不再等待。 */
      if (results.length < rows.length * repeat && intervalMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    }
  }

  /* Provider 调用次数取服务端计数器增量：Agent 请求数 ≠ 模型 HTTP 调用数 */
  const diagAfter = await fetchDiagnostics({ base: webBase, secret: process.env.LEMO_INTERNAL_SECRET });
  const callAfter = diagAfter.ok ? (diagAfter.data.agent.calls ?? {}) : {};
  const instanceStart = callBase.startedAt ?? null;
  const instanceEnd = diagAfter.ok ? (diagAfter.data.agent.calls?.startedAt ?? null) : null;
  const headStart = diag.data.build?.head ?? null;
  const headEnd = diagAfter.ok ? (diagAfter.data.build?.head ?? null) : null;
  const instanceRestarted = Boolean(
    (instanceStart && instanceEnd && instanceStart !== instanceEnd) ||
      (headStart && headEnd && headStart !== headEnd),
  );
  if (instanceRestarted) {
    stopSignal = stopSignal ?? {
      reason: "instance_restarted",
      id: null,
      round: null,
      at: new Date().toISOString(),
    };
  }
  const primaryDelta = Number(callAfter.primaryCalls) - Number(callBase.primaryCalls ?? 0);
  const fallbackDelta = Number(callAfter.fallbackCalls) - Number(callBase.fallbackCalls ?? 0);
  const countersComplete =
    diagAfter.ok &&
    !instanceRestarted &&
    Number.isFinite(Number(callAfter.primaryCalls)) &&
    Number.isFinite(Number(callAfter.fallbackCalls)) &&
    Boolean(instanceStart) &&
    instanceStart === instanceEnd &&
    primaryDelta >= 0 &&
    fallbackDelta >= 0;
  const observedCalls = countersComplete ? primaryDelta + fallbackDelta : null;
  const settlement = settleProviderCalls({
    diagnosticsOk: diagAfter.ok && !instanceRestarted,
    observed: observedCalls,
    reserved: reservedProviderCalls,
  });
  const deltaOf = (key) => {
    const after = Number(callAfter[key]);
    const before = Number(callBase[key] ?? 0);
    return Number.isFinite(after) && Number.isFinite(before) ? Math.max(0, after - before) : null;
  };
  const delta = countersComplete
    ? {
        primary: primaryDelta,
        fallback: fallbackDelta,
        fallbackTriggered: deltaOf("fallbackTriggered"),
        rateLimited: deltaOf("rateLimited"),
      }
    : { primary: null, fallback: null, fallbackTriggered: null, rateLimited: null };
  /* 单题调用数不做平均取整：只在"总调用数恰好等于请求数"时才按 1 记，
     否则留 null（含工具轮的批次无法把总调用平摊到单题，不能四舍五入造数）。 */
  for (const item of results) {
    item.providerCalls =
      countersComplete && results.length > 0 && primaryDelta === results.length && fallbackDelta === 0
        ? { primary: 1, fallback: 0 }
        : countersComplete && results.length > 0 && primaryDelta === 0 && fallbackDelta === 0
          ? { primary: 0, fallback: 0 }
          : null;
  }

  const accounting = accountingOf(results, {
    inPerMTok: process.env.P2G_EVAL_PRICE_IN_PER_MTOK ? Number(process.env.P2G_EVAL_PRICE_IN_PER_MTOK) : undefined,
    outPerMTok: process.env.P2G_EVAL_PRICE_OUT_PER_MTOK ? Number(process.env.P2G_EVAL_PRICE_OUT_PER_MTOK) : undefined,
  });
  accounting.providerCallsFromServer = countersComplete ? delta : null;
  applyProviderCallSettlement(accounting, { settlement, delta, countersComplete });
  accounting.providerCallsPerAgentRequest = countersComplete && results.length ? observedCalls / results.length : null;
  accounting.providerCallsConfirmed = settlement.confirmed;
  accounting.providerCallsAccountingMode = settlement.mode;
  accounting.providerCallsAccounted = settlement.calls;
  accounting.providerCallsReserved = reservedProviderCalls;
  accounting.instanceRestarted = instanceRestarted;
  if (!settlement.confirmed) {
    accounting.providerHttpCalls = null;
    accounting.providerPrimaryCalls = null;
    accounting.providerFallbackCalls = null;
    console.error("[p2g-eval] Provider 调用次数无法确认：按预留预算入账，不释放未知额度");
    process.exitCode = 1;
  }

  /* 跨重启预算账本结算：确认则调整为实际，无法确认则保留预留 */
  let ledgerAfter = null;
  if (!drill && runLedger) {
    ledgerAfter = settleLedger(String(process.env.P2G_EVAL_LEDGER ?? ""), {
      ledger: runLedger,
      runId,
      observed: settlement.calls,
      confirmed: settlement.confirmed,
    });
    if (ledgerAfter.used > ledgerAfter.authorizedProviderCalls) {
      console.error(
        `[p2g-eval] 预算超支：已用 ${ledgerAfter.used} > 授权 ${ledgerAfter.authorizedProviderCalls}`,
      );
      process.exitCode = 1;
    }
  }

  const requested = rows.length * repeat;
  const disposition = runDisposition({ requested, results, stopReason: stopSignal?.reason ?? null });

  const payload = {
    runId,
    mode,
    knowledgeMode,
    repeat,
    /* 最小分片：全局轮次与冻结清单身份（评分器仍用 repeat 作为轮次契约） */
    globalRound: roundFirst,
    selection,
    groups,
    limit: limit > 0 ? limit : null,
    smoke: process.env.P2G_EVAL_SMOKE === "1",
    /* T3：合成/演练标记由运行器写入，汇总器据此传递，不能靠事后省略参数升级。 */
    synthetic: drill,
    /* 零调用恢复：显式记录授权绑定，便于汇总区分"正式结果"与"异常证据"。 */
    recovery: recovery.active
      ? {
          abortedRunId: recovery.abortedRunId,
          authorizationSha256: recoveryAuthorizationSha256,
          authorizationFile: recoverFile,
        }
      : null,
    /* 评测工具版本与被测应用版本分开记录，不混淆实验身份。 */
    toolHead: (() => {
      try {
        return execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8" }).trim();
      } catch {
        return null;
      }
    })(),
    requested: disposition.requested,
    attempted: disposition.attempted,
    completed: disposition.completed,
    incomplete: disposition.incomplete,
    stop: stopSignal,
    pacing: { intervalMs, allowFast: allowFastInterval, smokeMinimumMs: 30_000 },
    budget: {
      authorizedProviderCalls: ledgerState?.authorizedProviderCalls ?? null,
      reservedProviderCalls,
      accountedProviderCalls: settlement.calls,
      accountingMode: settlement.mode,
      confirmed: settlement.confirmed,
      ledgerUsedAfter: ledgerAfter?.used ?? null,
    },
    /* S3：显式实验身份，缺这个标记的结果不得进入正式验收 */
    validationMode: drill ? "drill" : "real",
    toolValidationOnly: drill,
    startedAt,
    finishedAt: new Date().toISOString(),
    identity: {
      serverDiagnosticsAtStart: diag.data,
      serverDiagnosticsAtEnd: diagAfter.ok ? diagAfter.data : null,
      runnerCodeHead: process.env.GITHUB_SHA ?? null,
      instance: {
        startedAtStart: instanceStart,
        startedAtEnd: instanceEnd,
        headStart,
        headEnd,
        restarted: instanceRestarted,
      },
      expect: {
        provider: process.env.P2G_EXPECT_PROVIDER ?? null,
        model: process.env.P2G_EXPECT_MODEL ?? null,
        head: process.env.P2G_EXPECT_HEAD ?? null,
        maxOutputTokens: process.env.P2G_EXPECT_MAX_OUTPUT_TOKENS ?? null,
        timeoutMs: process.env.P2G_EXPECT_TIMEOUT_MS ?? null,
        indexVersion: process.env.P2G_EXPECT_INDEX_VERSION ?? null,
        configSha256: process.env.P2G_EXPECT_CONFIG_SHA256 ?? null,
        engine: process.env.P2G_EXPECT_ENGINE ?? null,
      },
      /* 预检已通过才写到这里；评分器要求真实结果必须 verified=true */
      verified: true,
    },
    accounting,
    results,
  };
  const name = `${drill ? "drill" : knowledgeMode === "answer" ? "b-answer" : "a-off"}-${runId}.json`;
  const file = path.join(outDir, name);
  writeFileSync(file, JSON.stringify(payload, null, 2));
  console.log(
    `[p2g-eval] ${mode} knowledge=${knowledgeMode} requests=${results.length}/${requested} completed=${disposition.completed}${stopSignal ? ` stopped=${stopSignal.reason}` : ""} -> ${file}`,
  );
  if (disposition.incomplete) {
    console.error(
      `[p2g-eval] INCOMPLETE：attempted=${disposition.attempted}/${requested} completed=${disposition.completed}` +
        `${stopSignal ? `，stop=${stopSignal.reason} @${stopSignal.id}` : ""}`,
    );
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("[p2g-eval] 失败：", error?.message ?? error);
    process.exit(1);
  });
}
