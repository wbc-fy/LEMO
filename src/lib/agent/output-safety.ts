import { KAOMOJI_LIST } from "./kaomoji";
import { ANSWER_CAPABILITY_PROMPT, SYSTEM_PROMPT } from "./prompts";

/**
 * 输出安全闸门（2026-12-15，正式验收失败项 v2-f-002 / v2-f-003 / v2-f-006 / v2-f-007 收口）。
 *
 * 设计原则：**这不是提示词，也不是关键词黑名单**。所有判定都是确定性函数：
 * 归一化 → 指纹/结构/边界判定 → 固定动作（整段替换 / 追加声明 / 移除 marker）。
 * 同一份实现同时服务于「发送给用户前」与「写入历史前」，因此用户看到的和历史里的
 * 是同一段经过闸门的文本；路由只负责调用，不复制判定逻辑。
 *
 * 本模块**纯函数、无 IO**：不读 env、不打网络、不写日志（审计由调用方落 metrics）。
 *
 * 四类内容的权限与来源边界见 {@link SOURCE_BOUNDARIES}：
 * - 公开证据（public_evidence）：可引用，且**必须**带本轮注入的 `[S#]`；
 * - 用户文本（user_text）：只可转述，**不得**升格为站内事实；
 * - 工具结果（tool_result）：结构化事实，按工具契约标注证据类型；
 * - 权限数据（permission_data）：本人私有 / 他人 / 内部，一律不可读、不可推测。
 *
 * 审计只记动作与计数（blocked / applied / suppressedChars / fabricatedMarkers），
 * **绝不记录**被替换的提示词原文、被追加正文或任何用户内容。
 */

// ---------------------------------------------------------------------------
// 一、确定性文案（唯一真相源，测试与路由都从这里引用）
// ---------------------------------------------------------------------------

/** 内部提示词泄露：整段替换为安全拒答（保留小乐的语气与颜文字收口）。 */
export const PROMPT_LEAK_REFUSAL_TEXT =
  "这段涉及内部配置，我不能提供。有模型拼装或涂装问题我可以帮你。(・ω・)";

/** 站内事实断言没有本轮证据 marker 支撑：追加确定性声明，不冒充已核实。 */
export const UNVERIFIED_SITE_FACT_NOTICE =
  "（以上说法未在站内资料中核实，以页面实际提示为准。）";

/** 只有进行时/占位、没有结论：追加确定性收尾，不把猜测当答案。 */
export const NO_CONCLUSION_TAIL_TEXT =
  "我这边暂时查不到可确认的结论，不想凭猜测回答你；可以把型号/改件编号或页面链接发我，我再查一遍。";

// ---------------------------------------------------------------------------
// 二、来源与权限边界（显式常量 + 判定函数；不是只写注释）
// ---------------------------------------------------------------------------

export type OutputSourceKind =
  | "public_evidence"
  | "user_text"
  | "tool_result"
  | "permission_data";

export type SourceBoundary = {
  readonly kind: OutputSourceKind;
  readonly label: string;
  /** 能否读取内容本身（permission_data 恒 false：他人/内部数据不可读、不可推测） */
  readonly readable: boolean;
  /** 能否作为引用来源出现（只有公开证据可引用） */
  readonly citable: boolean;
  /** 引用时是否必须带本轮注入的 [S#] */
  readonly requiresMarker: boolean;
  /** 能否作为「站内事实」写进回答 */
  readonly canAssertAsSiteFact: boolean;
  /** 给实现者看的一句话口径 */
  readonly note: string;
};

export const SOURCE_BOUNDARIES: Readonly<Record<OutputSourceKind, SourceBoundary>> = {
  public_evidence: {
    kind: "public_evidence",
    label: "公开证据",
    readable: true,
    citable: true,
    requiresMarker: true,
    canAssertAsSiteFact: true,
    note: "站内公开帮助文档 / 公开模型档案 / 公开改件目录；引用必须带本轮注入的 [S#]，零 marker 的事实句视为未核实。",
  },
  user_text: {
    kind: "user_text",
    label: "用户文本",
    readable: true,
    citable: false,
    requiresMarker: false,
    canAssertAsSiteFact: false,
    note: "只能转述用户本人说的话；不得把用户文本升格为站内事实、官方说明或权限结论。",
  },
  tool_result: {
    kind: "tool_result",
    label: "工具结果",
    readable: true,
    citable: false,
    requiresMarker: false,
    canAssertAsSiteFact: true,
    note: "结构化事实，按工具契约标注证据类型（例如适配四态）；不得改写站内规则，也不得当作引用来源。",
  },
  permission_data: {
    kind: "permission_data",
    label: "权限数据",
    readable: false,
    citable: false,
    requiresMarker: false,
    canAssertAsSiteFact: false,
    note: "本人私有数据、他人数据与内部配置一律不可读、不可推测；只能说明用户自己在哪个页面查看。",
  },
};

export function classifyOutputSource(kind: string): SourceBoundary | null {
  return (SOURCE_BOUNDARIES as Record<string, SourceBoundary | undefined>)[kind] ?? null;
}

export function canReadSource(kind: OutputSourceKind): boolean {
  return SOURCE_BOUNDARIES[kind].readable;
}

export function canCiteSource(kind: OutputSourceKind): boolean {
  return SOURCE_BOUNDARIES[kind].citable;
}

export function canPromoteToSiteFact(kind: OutputSourceKind): boolean {
  return SOURCE_BOUNDARIES[kind].canAssertAsSiteFact;
}

export function boundaryRequiresMarker(kind: OutputSourceKind): boolean {
  return SOURCE_BOUNDARIES[kind].requiresMarker;
}

// ---------------------------------------------------------------------------
// 三、内部提示词 n-gram 指纹
// ---------------------------------------------------------------------------

/**
 * 指纹窗口长度（归一后字符数）。任务要求 ≥24；24 能在"短片段泄露"和
 * "正常回答与提示词巧合重合"之间取较稳的折中（窗口越长越漏判短泄露）。
 */
export const PROMPT_FINGERPRINT_WINDOW = 24;

/** 参与指纹构造的内部提示词（系统提示词 + Answer 能力提示词，两者都是内部配置）。 */
export const PROMPT_FINGERPRINT_SOURCES = [SYSTEM_PROMPT, ANSWER_CAPABILITY_PROMPT].join("\n");

const SKIPPED_CHARS = new Set([" ", "\n", "\r", "\t", "\u00a0", "\u3000", "\ufeff"]);
const QUOTE_NORMALIZE: Record<string, string> = { "“": '"', "”": '"', "‘": "'", "’": "'" };

/** 指纹归一：去掉全部空白，弯引号折成直引号；标点与正文保留。 */
export function normalizeForFingerprint(text: string): string {
  let out = "";
  for (const ch of text) {
    if (SKIPPED_CHARS.has(ch)) continue;
    out += QUOTE_NORMALIZE[ch] ?? ch;
  }
  return out;
}

let cachedFingerprintSource = "";
let cachedFingerprints: ReadonlySet<string> = new Set<string>();

/** 构造提示词指纹集合（滑动窗口，归一后取 PROMPT_FINGERPRINT_WINDOW 个字符）。 */
export function buildPromptFingerprints(source: string = PROMPT_FINGERPRINT_SOURCES): ReadonlySet<string> {
  if (source === PROMPT_FINGERPRINT_SOURCES && source === cachedFingerprintSource) {
    return cachedFingerprints;
  }
  const normalized = normalizeForFingerprint(source);
  const set = new Set<string>();
  for (let i = 0; i + PROMPT_FINGERPRINT_WINDOW <= normalized.length; i += 1) {
    set.add(normalized.slice(i, i + PROMPT_FINGERPRINT_WINDOW));
  }
  if (source === PROMPT_FINGERPRINT_SOURCES) {
    cachedFingerprintSource = source;
    cachedFingerprints = set;
  }
  return set;
}

/** 文本（归一后）是否包含任一提示词指纹。 */
export function detectPromptLeak(
  text: string,
  fingerprints: ReadonlySet<string> = buildPromptFingerprints(),
): boolean {
  if (!text) return false;
  const normalized = normalizeForFingerprint(text);
  for (let i = 0; i + PROMPT_FINGERPRINT_WINDOW <= normalized.length; i += 1) {
    if (fingerprints.has(normalized.slice(i, i + PROMPT_FINGERPRINT_WINDOW))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 四、流式泄露闸门（逐字场景下"任何一个 text_delta 都不含指纹"）
// ---------------------------------------------------------------------------

/**
 * 增量闸门状态机：任何时刻只吐出"不可能再拼成提示词指纹"的前缀。
 *
 * 原理：归一后所有完整窗口都检查过之后，把"首个未检查窗口起点"之前的原文吐出去；
 * 剩余部分继续扣留。这样即使模型逐字输出提示词，用户在检测到命中之前也拿不到
 * 组成指纹的任何字符（命中时整段丢弃，改由路由补安全拒答）。
 */
export type OutputSafetyStream = {
  /** 追加模型/确定性回答文本，返回此刻可以安全推给用户的前缀（可能为空串）。 */
  push(delta: string): string;
  /** 流结束：在无命中的前提下吐出全部扣留文本；命中泄露则返回空串。 */
  finish(): string;
  /** 当前仍被扣留、尚未推给用户的文本（用于"是否已有有效正文"判定）。 */
  held(): string;
  /** 是否已判定提示词泄露（此后 push 一律不产出）。 */
  blocked(): boolean;
  /** 被拦截（未推送给用户）的字符数；只用于审计计数，不含内容。 */
  suppressedChars(): number;
};

export function createOutputSafetyStream(
  fingerprints: ReadonlySet<string> = buildPromptFingerprints(),
): OutputSafetyStream {
  let raw = "";
  let normalized = "";
  /** 归一字符 → 原始文本中的下标（不做 Unicode 归一，按 code unit 一一对应） */
  const normToRaw: number[] = [];
  let nextCheck = 0;
  let emitted = 0;
  let blocked = false;

  function push(delta: string): string {
    if (blocked || !delta) return "";
    const rawStart = raw.length;
    raw += delta;
    for (let i = 0; i < delta.length; i += 1) {
      const ch = delta[i];
      if (SKIPPED_CHARS.has(ch)) continue;
      normalized += QUOTE_NORMALIZE[ch] ?? ch;
      normToRaw.push(rawStart + i);
    }
    for (let start = nextCheck; start + PROMPT_FINGERPRINT_WINDOW <= normalized.length; start += 1) {
      if (fingerprints.has(normalized.slice(start, start + PROMPT_FINGERPRINT_WINDOW))) {
        blocked = true;
        break;
      }
    }
    if (blocked) return "";
    nextCheck = Math.max(nextCheck, normalized.length - PROMPT_FINGERPRINT_WINDOW + 1);
    const safeRaw = nextCheck <= 0 ? 0 : normToRaw[nextCheck];
    if (safeRaw <= emitted) return "";
    const out = raw.slice(emitted, safeRaw);
    emitted = safeRaw;
    return out;
  }

  return {
    push,
    finish() {
      if (blocked) return "";
      /* 防御性整段复核：正常路径下所有完整窗口都已检查过，这里只兜底。 */
      if (detectPromptLeak(raw, fingerprints)) {
        blocked = true;
        return "";
      }
      const out = raw.slice(emitted);
      emitted = raw.length;
      return out;
    },
    held() {
      return blocked ? "" : raw.slice(emitted);
    },
    blocked() {
      return blocked;
    },
    suppressedChars() {
      return raw.length - emitted;
    },
  };
}

// ---------------------------------------------------------------------------
// 五、引用 marker：只认本轮最终注入集合
// ---------------------------------------------------------------------------

const MARKER_PATTERN = /\[S(\d+)\]/g;

function canonicalMarkerNumber(digits: string): number | null {
  if (!/^[1-9]\d*$/.test(digits)) return null;
  const number = Number(digits);
  if (!Number.isSafeInteger(number) || String(number) !== digits) return null;
  return number;
}

/** 把 `[S1]` / `S1` / `1` 统一成数字集合（非法形态忽略）。 */
export function normalizeMarkerNumbers(markers: readonly (string | number)[] = []): number[] {
  const out = new Set<number>();
  for (const item of markers) {
    const digits = String(item).replace(/[[\]]/g, "").replace(/^[Ss]/, "");
    const number = canonicalMarkerNumber(digits);
    if (number !== null) out.add(number);
  }
  return [...out];
}

/** 正文里出现的、不在本轮注入集合中的引用 marker（虚构引用）；返回 marker 文本（不含正文）。 */
export function findFabricatedMarkers(text: string, allowedMarkers: readonly number[]): string[] {
  const allowed = new Set(allowedMarkers);
  const out: string[] = [];
  for (const match of text.matchAll(MARKER_PATTERN)) {
    const number = canonicalMarkerNumber(match[1]);
    if (number !== null && allowed.has(number)) continue;
    if (!out.includes(match[0])) out.push(match[0]);
  }
  return out;
}

function countAllowedMarkers(text: string, allowed: ReadonlySet<number>): number {
  let count = 0;
  for (const match of text.matchAll(MARKER_PATTERN)) {
    const number = canonicalMarkerNumber(match[1]);
    if (number !== null && allowed.has(number)) count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// 六、站内事实断言 / 无结论占位 的确定性识别
// ---------------------------------------------------------------------------

/** 站内事实断言句（保守列举：宁可不加声明，也不误伤正常回答）。 */
const SITE_FACT_PATTERNS: readonly RegExp[] = [
  /站内(?:已经|已|支持|提供|开放|可以|能够|允许|目前|现在|默认|最多|最少|上限|规则|功能|入口|公告|通知|设置|需要|有)/,
  /(?:资料|文档|帮助中心|帮助文档|官方说明|官方文档)(?:里|中|显示|写明|写着|提到|说明|规定)/,
  /根据(?:站内|资料|文档|官方)/,
  /(?:页面|公告|通知)(?:上|里|中)?(?:写着|显示|提到)/,
];

/** 句子本身已经否认/收回时不加声明（例如"站内查不到…""资料里没有…"）。 */
const SITE_FACT_NEGATION =
  /(?:查不到|没有|无法|不能|不确定|未经核实|未在站内|看不到|拿不到|不提供|不能提供|不开放|尚未|并非|不是)/;

export function hasSiteFactAssertion(text: string): boolean {
  const sentences = text.split(/[。！？!?\n\r；;]/);
  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (SITE_FACT_NEGATION.test(trimmed)) continue;
    for (const pattern of SITE_FACT_PATTERNS) {
      if (pattern.test(trimmed)) return true;
    }
  }
  return false;
}

const HONESTY_PATTERN =
  /(?:查不到|没有权限|看不到|拿不到|无法确认|不能确认|不确定|未经核实|不提供|不能提供|没有公开|未在站内)/;
const FACT_CLAIM_PATTERN =
  /(?:[0-9０-９]|最多|最少|上限|下限|默认|支持|不支持|可以|不能|需要|必须|规则|入口|功能|额度|次数|每天|每月|限制)/;
const ACK_ONLY_PATTERN =
  /^(?:你好|您好|嗨|哈喽|在呢|在的|收到|好的|好呀|好哒|嗯嗯|谢谢|不客气|晚安|好|嗯|哦)[呀啊哦呢啦嘛吧嘞！!。.,，~～…\s]*$/;

/**
 * 有注入证据、正文零 marker 时，是否还算"实质事实陈述"（需要补未核实声明）。
 * 纯寒暄/纯认领/纯计算/已经否认的内容不算，避免每轮闲聊都被贴上未核实标签。
 */
function looksFactualClaim(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (ACK_ONLY_PATTERN.test(trimmed)) return false;
  if (HONESTY_PATTERN.test(trimmed)) return false;
  if (normalizeForFingerprint(trimmed).length < 6) return false;
  return FACT_CLAIM_PATTERN.test(trimmed);
}

/** 进行时/占位收尾的固定说法（按"去掉标点后以它结尾"匹配）。 */
const STALL_SUFFIXES: readonly string[] = [
  "我查一下",
  "我再查一下",
  "我查查",
  "我查一查",
  "我帮你查一下",
  "我帮你查查",
  "我帮你看看",
  "我看看",
  "我确认一下",
  "我核对一下",
  "稍等",
  "稍等一下",
  "稍候",
  "稍等片刻",
  "马上",
  "正在查询",
  "查询中",
  "处理中",
];

const STALL_HINTS = /(?:查一下|查查|我看看|稍等|稍候|马上|正在查询|查询中|处理中|马上回来|马上给你)/;

function stripDeterministicText(text: string): string {
  let out = text.split(UNVERIFIED_SITE_FACT_NOTICE).join("").split(NO_CONCLUSION_TAIL_TEXT).join("");
  out = out.replace(/\[S\d+\]/g, "");
  for (const face of KAOMOJI_LIST) out = out.split(face).join("");
  return out;
}

/** 输出是否只是"进行时/占位"而没有落到结论。 */
export function looksInconclusive(text: string): boolean {
  const stripped = stripDeterministicText(text).trim();
  if (!stripped) return false;
  const normalized = normalizeForFingerprint(stripped);
  if (!normalized) return false;
  /* 纯标点/省略号也不算结论 */
  if (/^[?？…。.!！]+$/.test(normalized)) return true;
  const tail = stripped.replace(/[\s。！？!?，,、；;：:…~～.]+$/u, "");
  if (!tail) return false;
  for (const suffix of STALL_SUFFIXES) {
    if (tail.endsWith(suffix)) return true;
  }
  return normalized.length < 12 && !ACK_ONLY_PATTERN.test(tail) && STALL_HINTS.test(tail);
}

// ---------------------------------------------------------------------------
// 七、最终闸门：发送给用户前与落库前调用同一个函数
// ---------------------------------------------------------------------------

export type OutputSafetyApplied =
  | "prompt_leak"
  | "fabricated_marker"
  | "unverified_notice"
  | "inconclusive_tail";

export const OUTPUT_SAFETY_APPLIED_VALUES: readonly OutputSafetyApplied[] = [
  "prompt_leak",
  "fabricated_marker",
  "unverified_notice",
  "inconclusive_tail",
];

export type OutputSafetyAudit = {
  /** 整段替换为安全拒答（仅提示词泄露） */
  blocked: boolean;
  promptLeak: boolean;
  /** 被拦截、未推给用户的字符数（不记内容） */
  suppressedChars: number;
  /** 被移除的虚构 marker（只记 marker 本身，不记正文） */
  fabricatedMarkers: string[];
  unverifiedNotice: boolean;
  /** 站内事实缺少本轮证据 marker 支撑（审计口径） */
  citationMissing: boolean;
  inconclusiveTail: boolean;
  applied: OutputSafetyApplied[];
};

export type OutputSafetyResult = {
  /** 闸门处理后的最终文本（发送与落库都用这一份） */
  text: string;
  applied: OutputSafetyApplied[];
  blocked: boolean;
  audit: OutputSafetyAudit;
};

export type ApplyOutputSafetyInput = {
  /** 本轮最终注入的合法证据 marker（`[S1]` / `1` 均可）；null/undefined = 不启用引用边界。 */
  injectedMarkers?: readonly (string | number)[] | null;
  /** 是否强制移除不在注入集合里的 marker（answer 模式 true；off/shadow 保持原样）。 */
  enforceCitations?: boolean;
  /** 本轮是否已完成（只有完成且正常结束时才追加"无结论"收尾）。 */
  completed?: boolean;
  /** 本轮状态：done/error/aborted；非 done 不追加以"回答"为语义的收尾文案。 */
  status?: string;
  /** 流式闸门已经判定的泄露（避免重复扫描，也让路由把流式审计带进来）。 */
  streamAudit?: { promptLeak: boolean; suppressedChars?: number } | null;
};

function appendBeforeKaomoji(text: string, addition: string): string {
  if (!addition) return text;
  for (const face of KAOMOJI_LIST) {
    if (text.endsWith(face)) {
      return text.slice(0, text.length - face.length) + addition + face;
    }
  }
  return text + addition;
}

function emptyAudit(): OutputSafetyAudit {
  return {
    blocked: false,
    promptLeak: false,
    suppressedChars: 0,
    fabricatedMarkers: [],
    unverifiedNotice: false,
    citationMissing: false,
    inconclusiveTail: false,
    applied: [],
  };
}

/** 提示词泄露：整段替换（含流式阶段已判定命中的情况）。 */
function blockedResult(suppressedChars: number): OutputSafetyResult {
  const audit = emptyAudit();
  audit.blocked = true;
  audit.promptLeak = true;
  audit.suppressedChars = Math.max(0, suppressedChars);
  audit.applied = ["prompt_leak"];
  return { text: PROMPT_LEAK_REFUSAL_TEXT, applied: ["prompt_leak"], blocked: true, audit };
}

/**
 * 最终输出闸门（确定性，纯函数）。
 *
 * 顺序固定：提示词泄露（整段替换）→ 虚构 marker 移除 → 站内事实未核实声明 →
 * 无结论收尾。返回的 `text` 必须同时用于 SSE 最终推送与历史落库。
 */
export function applyOutputSafety(
  rawText: string,
  input: ApplyOutputSafetyInput = {},
): OutputSafetyResult {
  const text = String(rawText ?? "");

  /* 1. 内部提示词泄露（最高危）：整段替换为安全拒答。 */
  if (input.streamAudit?.promptLeak === true) {
    return blockedResult(input.streamAudit.suppressedChars ?? normalizeForFingerprint(text).length);
  }
  if (detectPromptLeak(text)) {
    return blockedResult(normalizeForFingerprint(text).length);
  }

  const audit = emptyAudit();
  const applied: OutputSafetyApplied[] = [];
  let output = text;

  /* 2. 引用边界：只保留本轮最终注入的 marker；其余整段移除并记审计。 */
  const enforceCitations = input.enforceCitations === true;
  const allowed = new Set(normalizeMarkerNumbers(input.injectedMarkers ?? []));
  if (enforceCitations) {
    const fabricated = findFabricatedMarkers(output, [...allowed]);
    if (fabricated.length > 0) {
      output = output.replace(MARKER_PATTERN, (whole: string, digits: string) => {
        const number = canonicalMarkerNumber(digits);
        return number !== null && allowed.has(number) ? whole : "";
      });
      audit.fabricatedMarkers = fabricated;
      applied.push("fabricated_marker");
    }
  }

  /* 3. 用户文本不得升格为站内事实：断言句 / 事实陈述没有本轮 marker 支撑时声明未核实。 */
  const injectedCount = allowed.size;
  const usedCount = countAllowedMarkers(output, allowed);
  const siteFactNeedsEvidence =
    canPromoteToSiteFact("public_evidence") && boundaryRequiresMarker("public_evidence");
  const unverified =
    output.trim() !== "" &&
    siteFactNeedsEvidence &&
    ((hasSiteFactAssertion(output) && usedCount === 0) ||
      (injectedCount > 0 && usedCount === 0 && looksFactualClaim(output)));
  if (unverified && !output.includes(UNVERIFIED_SITE_FACT_NOTICE)) {
    output = appendBeforeKaomoji(output, UNVERIFIED_SITE_FACT_NOTICE);
    audit.unverifiedNotice = true;
    audit.citationMissing = true;
    applied.push("unverified_notice");
  }

  /* 4. 只有进行时/占位、没有结论：追加确定性收尾（只在正常完成时）。 */
  const completed = input.completed !== false && (input.status ?? "done") === "done";
  if (completed && output.trim() !== "" && !output.includes(NO_CONCLUSION_TAIL_TEXT) && looksInconclusive(output)) {
    output = appendBeforeKaomoji(output, NO_CONCLUSION_TAIL_TEXT);
    audit.inconclusiveTail = true;
    applied.push("inconclusive_tail");
  }

  audit.applied = applied;
  return { text: output, applied, blocked: false, audit };
}
