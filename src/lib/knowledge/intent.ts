import "server-only";

import { MODEL_PROFILES } from "../models/catalog";
import type { KnowledgeConfig, KnowledgeExpectation } from "./config";

/**
 * 轻量意图路由（2026-12-15 双知识库）：**不引入框架、不调用模型**。
 *
 * 站点有两个正式知识库，各自独立索引：
 * - help：站内帮助（`docs/help`，20 篇）；
 * - models：模型档案 + 制作资料（`docs/models`，175 条）。
 *
 * 判定规则（保守，误差方向是 help）：
 * 1. 型号信号 → models：7 位品番、`HG/MG/RG/PG`、比例（1/144…）、假名、档案别名、
 *    档案里的英文名/机体编号；
 * 2. 制作主题词 → models：渗线 / 水贴 / 消光 / 无缝 / 打磨 / 补土 / 喷涂 / 旧化…
 * 3. 两者都不像 → help（发布笔记几张图、账号、展柜等站内问题）；
 * 4. 两者都像 → **优先 models**（任务明确），但每轮仍然只发一次检索。
 * 5. 第二库未配置（`config.secondary = null`）→ 永远 help，行为与单库版本一致。
 *
 * 只做确定性字符串判定：不联网、不读用户数据、不依赖 provider。
 */

export type KnowledgeLibrary = "help" | "models";

export type KnowledgeRoute = {
  library: KnowledgeLibrary;
  /** 本轮实际请求的知识服务地址 */
  baseUrl: string;
  /** 与该库对应的索引身份预期 */
  expectation: KnowledgeExpectation;
  /** 健康核验读 healthz 的哪一段（同一个进程双库时 models 在 secondary 对象里） */
  target: "primary" | "secondary";
};

/** 7 位品番（BANDAI 商品编号）；`\b` 在中文旁也成立，不会命中 8 位数字的一部分。 */
const ITEM_NUMBER = /\b\d{7}\b/;
/** 系列/等级信号：HG / MG / RG / PG，两侧不能紧贴 ASCII 字母数字。 */
const GRADE = /(^|[^a-z0-9])(hg|mg|rg|pg)([^a-z0-9]|$)/i;
/** 比例信号：1/144、1/100、1/60…（允许空格）。 */
const SCALE = /(^|[^0-9])1\s*\/\s*(144|100|60|48|72)([^0-9]|$)/;
/** 任意假名（日文型号名几乎都含假名）。 */
const KANA = /[\u3040-\u30ff]/;

/** 制作主题词：命中即说明在问模型制作，而不是站内帮助。 */
export const MODEL_CRAFT_TERMS: readonly string[] = [
  "渗线",
  "渗线液",
  "水贴",
  "水帖",
  "贴纸",
  "转印",
  "消光",
  "光油",
  "保护漆",
  "无缝",
  "打磨",
  "砂纸",
  "补土",
  "喷涂",
  "喷漆",
  "喷笔",
  "气泵",
  "上色",
  "涂装",
  "手涂",
  "笔涂",
  "分色",
  "遮盖",
  "旧化",
  "渍洗",
  "干扫",
  "掉漆",
  "刻线",
  "改造",
  "树脂",
  "胶水",
  "水口",
  "剪钳",
  "素组",
  "开盒",
  "板件",
  "说明书",
  "稀释",
  "调色",
  "底漆",
  "金属色",
  "电镀",
];

/** 档案名称/别名（小写归一）；ASCII 至少 4 字符、CJK 至少 3 字符，避免通用短词误伤。 */
const NAME_SIGNALS: string[] = [];
/** 档案里的机体编号（RX-78-2 / ZGMF-X10A / MS-06S / RX782…）。 */
const CODE_SIGNALS: string[] = [];

function addName(value: string | undefined): void {
  const name = (value ?? "").trim().toLowerCase();
  if (!name) return;
  const ascii = /^[\x20-\x7e]+$/.test(name);
  if (ascii ? name.length < 4 : name.length < 3) return;
  NAME_SIGNALS.push(name);
}

function addCodes(value: string | undefined): void {
  const text = (value ?? "").toLowerCase();
  if (!text) return;
  // 带连字符的编号（至少一段含数字）+ 无连字符编号（rx782 / zgmfx10a / ms06s）。
  const matches = text.match(/[a-z]{1,6}(?:-[a-z0-9]*[0-9][a-z0-9]*)+|[a-z]{2,6}[0-9]{2,5}[a-z]?/g);
  if (!matches) return;
  for (const match of matches) CODE_SIGNALS.push(match);
}

for (const profile of MODEL_PROFILES) {
  for (const value of [profile.nameZh, profile.nameEn, profile.nameJa, ...profile.aliases]) {
    addName(value);
    addCodes(value);
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const UNIQUE_CODES = [...new Set(CODE_SIGNALS)].sort((a, b) => b.length - a.length);
const CODE_RE =
  UNIQUE_CODES.length > 0
    ? new RegExp(`(^|[^a-z0-9-])(?:${UNIQUE_CODES.map(escapeRegExp).join("|")})([^a-z0-9-]|$)`)
    : null;

function matchesCatalogName(text: string): boolean {
  for (const name of NAME_SIGNALS) {
    if (text.includes(name)) return true;
    // 查询本身是档案名的一段（"freedom gundam" ⊂ "zgmf-x10a freedom gundam"）。
    if (text.length >= 2 && text.length <= 40 && name.includes(text)) return true;
  }
  return false;
}

/** 问题是否带 models 库信号（型号 / 制作主题）。导出便于测试与审计。 */
export function detectModelIntent(question: string): boolean {
  const text = (question ?? "").trim().toLowerCase();
  if (!text) return false;
  if (ITEM_NUMBER.test(text)) return true;
  if (GRADE.test(text)) return true;
  if (SCALE.test(text)) return true;
  if (KANA.test(text)) return true;
  if (MODEL_CRAFT_TERMS.some((term) => text.includes(term))) return true;
  if (CODE_RE && CODE_RE.test(text)) return true;
  return matchesCatalogName(text);
}

/**
 * 选择本轮检索的库。第二库未配置时永远 help（不发任何 models 请求）。
 * 有信号 → models；无信号 → help；两者都像时这里只看 models 信号，因此 models 优先。
 */
export function selectKnowledgeLibrary(
  question: string,
  config: KnowledgeConfig,
): KnowledgeLibrary {
  if (!config.secondary) return "help";
  return detectModelIntent(question) ? "models" : "help";
}

/**
 * 解析一次请求应打哪个库（地址 + 索引身份 + healthz 读取段）。
 * 返回 null 表示知识服务整体不可用（off / 未启用 / 无地址）。
 */
export function resolveKnowledgeRoute(
  question: string,
  config: KnowledgeConfig,
): KnowledgeRoute | null {
  if (!config.enabled || config.mode === "off" || !config.baseUrl) return null;
  const library = selectKnowledgeLibrary(question, config);
  const secondary = config.secondary ?? null;
  if (library === "models" && secondary) {
    return {
      library,
      baseUrl: secondary.baseUrl,
      expectation: secondary.expectations,
      target: "secondary",
    };
  }
  return {
    library: "help",
    baseUrl: config.baseUrl,
    expectation: config.expectation,
    target: "primary",
  };
}
