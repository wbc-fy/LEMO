import "server-only";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import pilot from "./data/pilot.json";

/**
 * 模型知识只读目录（P3 最小接入）。
 *
 * 数据事实源仍是 `src/lib/models/data/batch-*.json` 与 `src/lib/models/data/pilot.json`：
 * - 档案：已发布万代商品事实摘要，`rights=facts-only`、`publication=approved`；
 * - 制作资料：70 篇乐模编辑部原创短篇，许可 `project`、审核 `pending`。
 *
 * 本目录只做**只读**装载与校验：
 * - 所有 canonicalId / 文件名都按白名单形状校验，页面不接受任意路径；
 * - guide 正文用固定目录 + `path.relative` 兜底，禁止路径穿越；
 * - 数据不合法时模块加载即失败（fail-closed），不把未审资料悄悄放进来。
 */

export const MODEL_DOCS_DIR = path.join("src", "lib", "models", "data");
export const MODEL_GUIDES_DIR = path.join(MODEL_DOCS_DIR, "guides");

export const SERIES_SCALE = {
  RG: "1/144",
  MG: "1/100",
  HG: "1/144",
  PG: "1/60",
} as const;

export type ModelSeries = keyof typeof SERIES_SCALE;

export type ModelProfile = {
  canonicalId: string;
  brand: string;
  series: ModelSeries;
  scale: string;
  itemNo: string;
  nameZh: string;
  nameEn: string;
  nameJa: string;
  version: string;
  aliases: string[];
  releasedAt: string;
  source: string;
  checkedAt: string;
  updatedAt: string;
  rights: "facts-only";
  publication: "approved";
};

export type ModelGuideMeta = {
  /** 文件名去掉 .md，例如 decal */
  slug: string;
  /** 例如 decal.md */
  file: string;
  /** 相对 src/lib/models/data 的路径，例如 guides/decal.md */
  path: string;
  title: string;
  publisher: string;
  rights: string;
  updatedAt: string;
};

type RawProfile = {
  batch: number;
  canonicalId: string;
  brand: string;
  series: string;
  scale: string;
  itemNo: string;
  nameZh: string;
  nameEn: string;
  nameJa: string;
  version: string;
  aliases: string[];
  releasedAt: string;
  source: string;
  checkedAt: string;
  updatedAt: string;
  rights: string;
  publication: string;
};

type RawGuide = {
  path: string;
  updatedAt: string;
  sha256: string;
  publisher: string;
  rights: string;
  title: string;
};

const profileRoot = path.resolve(process.cwd(), MODEL_DOCS_DIR);
const RAW_PROFILES = readdirSync(profileRoot, { withFileTypes: true })
  .filter(entry => entry.isFile() && /^batch-\d+\.json$/.test(entry.name))
  .map(entry => entry.name).sort()
  .flatMap(file => JSON.parse(readFileSync(path.join(profileRoot, file), "utf8")) as RawProfile[])
  .filter(row => row.publication !== "pending");
const RAW_GUIDES = (pilot.files as unknown as Array<Record<string, unknown>>).filter(
  (item): item is RawGuide =>
    typeof item.title === "string" && typeof item.path === "string" && item.path.startsWith("guides/"),
);

/** 商品档案 canonicalId：bandai-<series>-<scale 用 ->-<itemNo>。 */
const PROFILE_ID = /^bandai-(rg|mg|hg|pg)-1-(144|100|60)-[0-9]+$/;
/** 页面 slug 只允许小写字母、数字与单连字符。 */
const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fail(message: string): never {
  throw new Error(`模型知识目录校验失败：${message}`);
}

/** 只接受 HTTPS 的万代官方商品页；拒绝 javascript:、外部域与相对地址。 */
export function safeOfficialSource(value: string): string | null {
  try {
    const url = new URL(String(value ?? ""));
    if (url.protocol !== "https:") return null;
    if (url.hostname !== "manual.bandai-hobby.net" && !url.hostname.endsWith(".bandai-hobby.net")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function validateProfile(input: RawProfile): ModelProfile {
  const match = PROFILE_ID.exec(input.canonicalId ?? "");
  if (!match) fail(`非法 canonicalId：${input.canonicalId}`);
  const [, rawSeries, rawScale] = match;
  const series = rawSeries.toUpperCase() as ModelSeries;
  const scale = `1/${rawScale}`;
  if (input.series !== series || input.scale !== scale) {
    fail(`系列/比例与 canonicalId 不一致：${input.canonicalId}`);
  }
  const expectedId = `bandai-${rawSeries}-1-${rawScale}-${input.itemNo}`;
  if (expectedId !== input.canonicalId) fail(`canonicalId 与品番不一致：${input.canonicalId}`);
  if (SERIES_SCALE[series] !== scale) fail(`系列/比例不在登记表：${series} ${scale}`);
  if (input.rights !== "facts-only" || input.publication !== "approved") {
    fail(`档案权利/发布状态未经审：${input.canonicalId}`);
  }
  if (!safeOfficialSource(input.source)) fail(`来源不是万代官方 HTTPS 页面：${input.canonicalId}`);
  for (const key of ["nameZh", "nameEn", "nameJa", "releasedAt", "checkedAt", "updatedAt"] as const) {
    if (!String(input[key] ?? "").trim()) fail(`档案缺字段 ${key}：${input.canonicalId}`);
  }
  return {
    canonicalId: input.canonicalId,
    brand: input.brand,
    series,
    scale,
    itemNo: input.itemNo,
    nameZh: input.nameZh,
    nameEn: input.nameEn,
    nameJa: input.nameJa,
    version: input.version,
    aliases: Array.isArray(input.aliases) ? input.aliases : [],
    releasedAt: input.releasedAt,
    source: input.source,
    checkedAt: input.checkedAt,
    updatedAt: input.updatedAt,
    rights: "facts-only",
    publication: "approved",
  };
}

function validateGuide(input: RawGuide): ModelGuideMeta {
  if (!/^guides\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(input.path)) {
    fail(`非法 guide 路径：${input.path}`);
  }
  const file = path.posix.basename(input.path);
  const slug = file.slice(0, -3);
  if (!SAFE_SLUG.test(slug)) fail(`非法 guide 文件名：${input.path}`);
  if (!String(input.title ?? "").trim()) fail(`guide 缺标题：${input.path}`);
  if (input.rights !== "original") fail(`guide 权利类型未经审：${input.path}`);
  return {
    slug,
    file,
    path: input.path,
    title: input.title.trim(),
    publisher: input.publisher,
    rights: input.rights,
    updatedAt: input.updatedAt,
  };
}

export const MODEL_PROFILES: ReadonlyArray<ModelProfile> = RAW_PROFILES.map(validateProfile);
export const MODEL_GUIDES: ReadonlyArray<ModelGuideMeta> = RAW_GUIDES.map(validateGuide);

if (!MODEL_PROFILES.length) fail("缺少已发布档案");
if (MODEL_GUIDES.length !== 70) fail(`guide 条数应为 70，实际 ${MODEL_GUIDES.length}`);

const PROFILE_BY_ID = new Map<string, ModelProfile>();
for (const profile of MODEL_PROFILES) {
  if (PROFILE_BY_ID.has(profile.canonicalId)) fail(`canonicalId 重复：${profile.canonicalId}`);
  PROFILE_BY_ID.set(profile.canonicalId, profile);
}

const GUIDE_BY_SLUG = new Map<string, ModelGuideMeta>();
for (const guide of MODEL_GUIDES) {
  if (GUIDE_BY_SLUG.has(guide.slug)) fail(`guide slug 重复：${guide.slug}`);
  GUIDE_BY_SLUG.set(guide.slug, guide);
}

if ([...PROFILE_BY_ID.keys()].some((id) => GUIDE_BY_SLUG.has(id))) {
  fail("档案 slug 与 guide slug 冲突");
}

const GUIDE_BODY_CACHE = new Map<string, string>();

/** 页面 slug 形状校验；任何斜杠、反斜杠、`..` 都会在这里被拒。 */
export function isSafeModelSlug(slug: string): boolean {
  return typeof slug === "string" && slug.length > 0 && slug.length <= 120 && SAFE_SLUG.test(slug);
}

export function getModelProfile(slug: string): ModelProfile | null {
  if (!isSafeModelSlug(slug)) return null;
  return PROFILE_BY_ID.get(slug) ?? null;
}

export function getModelGuideMeta(slug: string): ModelGuideMeta | null {
  if (!isSafeModelSlug(slug)) return null;
  return GUIDE_BY_SLUG.get(slug) ?? null;
}

/**
 * 读取 guide 正文（只读）。
 * 路径来自已校验的 pilot 记录，并再次用 `path.relative` 确认仍在 `src/lib/models/data` 内。
 */
export function loadModelGuideMarkdown(slug: string): string | null {
  const guide = getModelGuideMeta(slug);
  if (!guide) return null;
  const cached = GUIDE_BODY_CACHE.get(slug);
  if (cached !== undefined) return cached;
  const root = path.resolve(process.cwd(), MODEL_DOCS_DIR);
  const filePath = path.resolve(root, guide.path);
  const relative = path.relative(root, filePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  try {
    const text = readFileSync(filePath, "utf8");
    GUIDE_BODY_CACHE.set(slug, text);
    return text;
  } catch {
    return null;
  }
}

export type ModelPageData =
  | { kind: "profile"; title: string; profile: ModelProfile }
  | { kind: "guide"; title: string; guide: ModelGuideMeta; markdown: string };

/** 档案标题口径：`<系列> <比例> <中文名>`（与引用白名单一致）。 */
export function modelProfileTitle(profile: ModelProfile): string {
  return `${profile.series} ${profile.scale} ${profile.nameZh}`;
}

/** 只取标题，不读正文；供 metadata 使用。 */
export function getModelPageTitle(slug: string): string | null {
  const profile = getModelProfile(slug);
  if (profile) return modelProfileTitle(profile);
  const guide = getModelGuideMeta(slug);
  return guide?.title ?? null;
}

/** 页面数据入口；未知 slug / 正文缺失返回 null（页面转 notFound）。 */
export function getModelPage(slug: string): ModelPageData | null {
  const profile = getModelProfile(slug);
  if (profile) return { kind: "profile", title: modelProfileTitle(profile), profile };
  const guide = getModelGuideMeta(slug);
  if (!guide) return null;
  const markdown = loadModelGuideMarkdown(slug);
  if (markdown === null) return null;
  return { kind: "guide", title: guide.title, guide, markdown };
}

/** 构建期静态化用：105 个档案 slug + 70 个 guide slug。 */
export function getAllModelSlugs(): string[] {
  return [...MODEL_PROFILES.map((profile) => profile.canonicalId), ...MODEL_GUIDES.map((guide) => guide.slug)];
}
