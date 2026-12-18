import { matchesGroups, searchGroups, pbGroups } from "../../searchTerms";
import type { CoverStyle, DesignerShop, Kit, ModPart } from "../../types";
import {
  demoLocal,
  deriveAvatarCover,
  derivePhotoList,
  isIntentionalMock,
  listRows,
  mockReturn,
  q,
  remoteBoot,
  result,
  rk,
} from "../core";
import type { Row } from "../core";
import { kitSchema, modPartRowSchema, parseRow, parseRows, shopSchema } from "../../schemas";
import { normalizeModPartCategories } from "../../config";
import { localCatalog } from "./localCatalog";
import { kitsByIds } from "./kitSearch";
import { fitOptions, isFitScope, kitFitScopes, matchesScope, scopeTargets } from "../../modPartFits";
import { mockModParts, mockShops } from "../../mock/modparts";
import { mockUsers } from "../../mock/users";
import { pb } from "../../pocketbase";
import { canPreviewModPart, previewableModPartFilter } from "../../modPartAvailability";

export interface ModPartCatalog {
  kits: Kit[];
  parts: ModPart[];
  shops: DesignerShop[];
}

const EMPTY_CATALOG: ModPartCatalog = { kits: [], parts: [], shops: [] };

/** B3 卡片摘要列：卡片只消费这些（intro/placement/displayBody 由详情/体验浮层
 *  经 getModPartPublic 再取）。fields 走 PB 服务端投影，列表 payload
 *  不再背全行；status 保留供消费端判态（schema 缺值会兜 draft，不能省）。
 *  collectionId/collectionName 必请求：PB 投影只回请求列+id，缺系统列会让
 *  getURL 派生不出直链 → 列表封面全落渐变占位（2026-11-24 生产实锤）。
 *  processedKey 也请求：卡片的「3D 体验」角标与 kind=model 的服务端筛选共用
 *  canPreviewModPart；缺这一列时，加工完成但 glbKey 仍是 ticket 路径的作品
 *  会在列表里被判成不可预览（Batch 02C 与 previewableModPartFilter 对齐）。 */
const CARD_FIELDS =
  "id,collectionId,collectionName,title,category,license,status,pieceCount,authorId,fitText,fitScopes,glbKey,processedKey,effectPhotos,coverFocus,created,likeCount,rev";

/** 服务端 filter 构造入参（partIds/authorIds 为调用侧预解析的存在性轴） */
export interface PartsFilterQuery {
  keyword?: string;
  category?: string;
  /** Batch 02B：多品类（同维度 OR）。与 `category` 二选一，同时给时以 categories 为准。
   *  值只认 `MODPART_CATEGORY_KEYS` 白名单，未知值被丢弃；去重 + 码点排序规范化。 */
  categories?: string[];
  authorId?: string;
  /** 指南 03 作品类型：model=有可预览模型文件（3D 体验）/ photo=纯图文（无模型文件） */
  kind?: "all" | "model" | "photo";
  /** 机体反查预解析的改件 id 集；空数组 = 该机体无关联（恒假子句，不回落全表） */
  partIds?: string[];
  fitScopes?: string[];
  legacy?: boolean;
  /** 关键词命中作者名/handle 预解析的 users id 集；空数组 = 不拼作者子句 */
  authorIds?: string[];
}

/**
 * 服务端筛选构造（纯函数，单测 tests/build/partsFilter.test.ts）。
 * 口径恒 status="published"（草稿/下架双保险：规则拦 + 显式口径）。
 * `~` = PB 子串 LIKE（11-23 生产自证：已知值命中 2 / 误配 0 / OR 组 2）；
 * 旧名搜索走 titleHistory（钩子改名追加，B3 退出条件「搜索旧名称仍有结果」）。
 * 品类：同维度内 OR、跨维度 AND；值先白名单 + 去重 + 码点排序，再 q() 转义拼子句。
 */
export function buildPartsFilter(query: PartsFilterQuery): string {
  const clauses = ['status="published"'];
  const cats = normalizeModPartCategories(query.categories ?? (query.category ? [query.category] : []));
  if (cats.length === 1) clauses.push(`category=${q(cats[0])}`);
  else if (cats.length > 1) clauses.push(`(${cats.map((c) => `category=${q(c)}`).join(" || ")})`);
  if (query.authorId) clauses.push(`authorId=${q(query.authorId)}`);
  /* 指南 03：3D 体验 = 真能预览（与详情页同一判据，防"列表说有、点进去没有"）；
     图文展示 = 没有模型文件（有 glbKey 但还在加工的也不算图文，宁可不进这一档） */
  if (query.kind === "model") clauses.push(previewableModPartFilter);
  if (query.kind === "photo") clauses.push('glbKey=""');
  if (query.partIds || query.fitScopes) {
    const hits = (query.partIds ?? []).map(id => "id=" + q(id));
    if (!query.legacy) for (const scope of query.fitScopes ?? []) {
      if (isFitScope(scope)) hits.push("fitScopes:each?=" + q(scope));
    }
    clauses.push(hits.length ? "(" + hits.join(" || ") + ")" : 'id=""');
  }
  const kw = (query.keyword ?? "").trim();
  if (kw) {
    const like = q(kw);
    const groups = searchGroups(kw);
    const clausesByTerm = pbGroups(groups).map(group => {
      const expressions = group.flatMap(word =>
        ["title", "intro", "fitText", "titleHistory", "category"].map(field => field + "~" + q(word)));
      return groups.length > 1 ? "(" + expressions.join(" || ") + ")" : expressions.join(" || ");
    });
    const hits = groups.length > 1 ? ["(" + clausesByTerm.join(" && ") + ")"] : clausesByTerm;
    if (!query.legacy && kw.length >= 2) {
      const matches = fitOptions.filter(scope => matchesScope(scope, kw));
      if (matches.length > 10) hits.push("fitScopes?~" + like);
      else for (const scope of matches) hits.push("fitScopes:each?=" + q(scope));
    }
    if (query.authorIds?.length) {
      hits.push(`(${query.authorIds.map((id) => `authorId=${q(id)}`).join(" || ")})`);
    }
    clauses.push(`(${hits.join(" || ")})`);
  }
  return clauses.join(" && ");
}

export interface ModPartPage {
  parts: ModPart[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/* ---------- 排序（Batch 02A，2026-12-08） ----------
 * 唯一真相源：调用方只能传 `ModPartSort` 三个枚举值，PB 的 sort 字符串**从白名单查表**，
 * 任何外部字符串都不可能拼进查询（无注入面）。三条规则都带 `id` 末位决胜：
 * PB id 唯一且排序稳定 ⇒ 同值行在跨页时不重不漏（B3 退出条件的延续）。
 *
 * 口径（都在现有列上做词典序，不新建字段、不引入推荐引擎）：
 * - 综合：收藏 > 点赞 > 发布时间 > id（收藏是比点赞更强的「想要」信号）
 * - 最新：发布时间 > id（= 既有行为，其它调用方默认仍用它）
 * - 热门：点赞 > 收藏 > 发布时间 > id
 * 真正的加权综合热度需要 score 列（Batch 03 再议）。
 */
export type ModPartSort = "comprehensive" | "latest" | "hot";

/** listModPartsPage 的默认排序保持「最新」：搜索/展柜/公开主页/sitemap 等既有调用方行为不变；
 *  发现页显式传「综合」 */
export const DEFAULT_MODPART_SORT: ModPartSort = "latest";

export const MODPART_SORT_EXPR: Record<ModPartSort, string> = {
  comprehensive: "-favoriteCount,-likeCount,-created,id",
  latest: "-created,id",
  hot: "-likeCount,-favoriteCount,-created,id",
};

export function isModPartSort(value: unknown): value is ModPartSort {
  return value === "comprehensive" || value === "latest" || value === "hot";
}

/** 未知/缺省值回落默认排序：排序是展示偏好，坏值不该让整页失败（与快照解析同口径） */
export function resolveModPartSort(value: unknown): ModPartSort {
  return isModPartSort(value) ? value : DEFAULT_MODPART_SORT;
}

/** PB sort 表达式（白名单查表；签名收 unknown 是为了让调用点也能安全透传 UI/快照来的值） */
export function modPartSortExpr(sort: unknown): string {
  return MODPART_SORT_EXPR[resolveModPartSort(sort)];
}

/** 可排序行（PB 摘要行与 mock 行都满足；缺列按 0/空串处理） */
interface SortableRow {
  id: string;
  likeCount?: number;
  favoriteCount?: number;
  created?: string;
}

function descNum(a: number | undefined, b: number | undefined): number {
  return (b ?? 0) - (a ?? 0);
}
function descText(a: string | undefined, b: string | undefined): number {
  const x = a ?? "";
  const y = b ?? "";
  return x < y ? 1 : x > y ? -1 : 0;
}
/** SQLite 默认 BINARY 排序对 ASCII id 等价于码元比较 */
function ascId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 与上表 SQL 等价的比较器（mock 回落与单测用；顺序即服务端结果顺序） */
export function compareModPartRows(a: SortableRow, b: SortableRow, sort?: unknown): number {
  switch (resolveModPartSort(sort)) {
    case "comprehensive":
      return (
        descNum(a.favoriteCount, b.favoriteCount) ||
        descNum(a.likeCount, b.likeCount) ||
        descText(a.created, b.created) ||
        ascId(a.id, b.id)
      );
    case "hot":
      return (
        descNum(a.likeCount, b.likeCount) ||
        descNum(a.favoriteCount, b.favoriteCount) ||
        descText(a.created, b.created) ||
        ascId(a.id, b.id)
      );
    case "latest":
    default:
      return descText(a.created, b.created) || ascId(a.id, b.id);
  }
}

/** 不改入参的稳定排序（mock 离线演示 / 单测） */
export function sortModPartRows<T extends SortableRow>(rows: T[], sort?: unknown): T[] {
  return [...rows].sort((a, b) => compareModPartRows(a, b, sort));
}

/** 原始行 → ModPart（摘要行与全量行共用：schema 可选列缺值天然兼容摘要投影）。
 * 导出仅为单测锁定「昵称回落」契约（tests/lib/modparts-author-fallback.test.ts）：
 * users.name 为空 → 回落 users.handle；两者都空 → 空串，渲染层再回落「设计师」。 */
export function mapPartRow(
  raw: Row,
  kitIdsByPart: Map<string, string[]>,
  authorById: Map<string, Row>
): ModPart | null {
  const p = parseRow(modPartRowSchema, raw);
  if (!p) return null;
  const author = authorById.get(p.authorId);
  return {
    id: String(raw.id),
    authorId: p.authorId,
    title: p.title,
    intro: p.intro,
    category: p.category,
    license: p.license,
    status: p.status,
    shopIds: p.shopIds,
    glbKey: p.glbKey,
    processedKey: p.processedKey,
    pieceCount: p.pieceCount,
    placement: p.placement,
    displayBody: p.displayBody,
    created: p.created,
    kitIds: kitIdsByPart.get(String(raw.id)) ?? [],
    rev: p.rev,
    fitText: p.fitText,
    fitScopes: p.fitScopes,
    coverFocus: p.coverFocus,
    likeCount: p.likeCount,
    favoriteCount: p.favoriteCount,
    commentCount: p.commentCount,
    // 效果图三档从原始行派生（getURL 要 collectionId/id，zod 后拿不到）；
    // 列表卡吃 url、详情大图 urlLg、灯箱 urlFull（三档口径同 posts）
    effectPhotos: derivePhotoList(raw, "effectPhotos"),
    // 展示名回落 handle：11-17 起昵称选填，留空账户 name="" 不能显示成「设计师」
    authorName: author ? String(author.name ?? "") || String(author.handle ?? "") : undefined,
    authorHandle: author ? String(author.handle ?? "") : undefined,
    authorOfficial: author ? Boolean(author.official) : undefined,
    authorAvatar: author ? deriveAvatarCover(author) : undefined,
  };
}

/** 链接行 → partId→kitIds 索引（按页富化与详情单行共用） */
function kitIndex(linkRows: Row[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const r of linkRows) {
    const partId = typeof r.partId === "string" ? r.partId : "";
    const kitId = typeof r.kitId === "string" ? r.kitId : "";
    if (!partId || !kitId) continue;
    const arr = map.get(partId);
    if (arr) arr.push(kitId);
    else map.set(partId, [kitId]);
  }
  return map;
}

/**
 * B3 服务端分页列表：筛选/稳定排序/列投影全在 PB 执行；作者与机体关联只富化当页
 * （in-filter 批量，替代旧目录全 users 表读）。排序走 MODPART_SORT_EXPR 白名单：
 * 末尾恒有 `id` 决胜，跨页不重不漏（B3 退出条件）。
 * kitId/作者名两轴先预解析存在性集再拼 filter。
 * 离线回落 mock（本地演示垫底教义同旧目录）；生产查询失败给空页诚实展示。
 */
export async function listModPartsPage(
  opts: {
    page?: number;
    perPage?: number;
    keyword?: string;
    category?: string;
    /** Batch 02B：多品类（同维度 OR）；与 category 二选一，给了就以它为准 */
    categories?: string[];
    authorId?: string;
    kitId?: string;
    kitIds?: string[];
    fitScope?: string;
    kind?: "all" | "model" | "photo";
    /** 排序枚举（白名单）；缺省 = 最新，保持既有调用方行为 */
    sort?: ModPartSort;
    /** strict = 远程请求异常时抛出而不是返回空页（搜索页用；其它消费方保持离线演示契约） */
    strict?: boolean;
  } = {}
): Promise<ModPartPage> {
  const { page = 1, perPage = 24, keyword = "", category = "", authorId = "", kitId = "", kind = "all", strict = false } = opts;
  const versions = opts.fitScope ? undefined : kitId ? [kitId] : opts.kitIds;
  const targets = opts.fitScope ? scopeTargets(opts.fitScope) : versions
    ? [...new Set((await kitsByIds(versions).catch(() => [])).flatMap(kitFitScopes))]
    : undefined;
  const sortExpr = modPartSortExpr(opts.sort);
  const sortKey = resolveModPartSort(opts.sort);
  /* 品类先规范化（白名单 + 去重 + 码点排序）：mock 与远程共用同一份条件 */
  const cats = normalizeModPartCategories(opts.categories ?? (category ? [category] : []));
  const kw = keyword.trim();
  const remote = await remoteBoot();
  if (!remote) {
    /* 严格模式：只有"主动 mock / 本地演示"才允许回落 mock；真实网络故障必须抛出 */
    if (strict && !isIntentionalMock()) throw new Error("搜索服务暂不可达");
    const groups = searchGroups(kw);
    const hit = mockModParts.filter((p) => {
      if (targets && !p.kitIds.some(id => versions?.includes(id)) && !p.fitScopes?.some(scope => targets.includes(scope))) return false;
      if (cats.length && !cats.includes(p.category ?? "")) return false;
      if (authorId && p.authorId !== authorId) return false;
      if (kind === "model" && !canPreviewModPart(p)) return false;
      if (kind === "photo" && p.glbKey) return false;
      if (!kw) return true;
      return matchesGroups(groups, [p.title, p.intro, p.fitText, p.category]) ||
        (kw.length >= 2 && p.fitScopes?.some(scope => matchesScope(scope, kw))) ||
        p.authorName?.toLowerCase().includes(kw.toLowerCase());
    });
    /* mock 与远程同口径排序（否则离线演示与真实站点的顺序会分叉） */
    const ordered = sortModPartRows(hit, sortKey);
    return {
      parts: ordered.slice((page - 1) * perPage, page * perPage),
      totalItems: ordered.length,
      totalPages: Math.max(1, Math.ceil(ordered.length / perPage)),
      page,
      perPage,
    };
  }
  const empty: ModPartPage = { parts: [], totalItems: 0, totalPages: 0, page, perPage };
  try {
    let partIds: string[] | undefined;
    if (versions) {
      if (!versions.length) return empty;
      const links = await listRows("mod_part_kits", versions.map(id => "kitId=" + q(id)).join(" || "));
      if (!links.length && !targets?.length) return empty;
      partIds = [...new Set(links.map((l) => String(l.partId ?? "")).filter(Boolean))];
    }
    let authorIds: string[] | undefined;
    if (kw) {
      const us = await listRows("users", `name~${q(kw)} || handle~${q(kw)}`);
      authorIds = us.map((u) => String(u.id));
    }
    const query = { keyword: kw, categories: cats, authorId, kind, partIds, authorIds, fitScopes: targets };
    const filter = buildPartsFilter(query);
    const list = (filter: string) => pb().collection("mod_parts").getList<Row>(page, perPage, {
      filter,
      sort: sortExpr,
      fields: CARD_FIELDS,
      requestKey: rk(),
    });
    // 旧版服务端还没有多选字段，保留原有的单款和关键词查询。
    const res = await list(filter).catch(error => {
      if (error?.status !== 400 || !filter.includes("fitScopes")) throw error;
      return list(buildPartsFilter({ ...query, legacy: true }));
    });
    const rows = res.items ?? [];
    const ids = rows.map((r) => String(r.id));
    const pageAuthorIds = [...new Set(rows.map((r) => String(r.authorId ?? "")).filter(Boolean))];
    const [linkRows, userRows] = await Promise.all([
      ids.length
        ? listRows("mod_part_kits", `(${ids.map((id) => `partId=${q(id)}`).join(" || ")})`)
        : Promise.resolve([] as Row[]),
      pageAuthorIds.length
        ? listRows("users", `(${pageAuthorIds.map((id) => `id=${q(id)}`).join(" || ")})`)
        : Promise.resolve([] as Row[]),
    ]);
    const authorById = new Map(userRows.map((u) => [String(u.id), u]));
    const kitIdsByPart = kitIndex(linkRows);
    const parts: ModPart[] = [];
    for (const raw of rows) {
      const p = mapPartRow(raw, kitIdsByPart, authorById);
      if (p) parts.push(p);
    }
    return { parts, totalItems: res.totalItems, totalPages: res.totalPages, page: res.page, perPage: res.perPage };
  } catch (err) {
    /* strict：搜索页必须区分"真的没有"与"请求失败"；默认仍返回空页（离线演示/既有消费方契约） */
    if (strict) throw err;
    return empty;
  }
}

/**
 * B3 详情/体验浮层按需取全量：单行 getOne（规则拦草稿/下架/他人私密 → 404 → null）
 * + 本行机体链接 + 作者单行。列表摘要缺的 placement/displayBody/intro 在这里补齐。
 */
export async function getModPartPublic(partId: string): Promise<ModPart | null> {
  const remote = await remoteBoot();
  if (!remote) return mockModParts.find((p) => p.id === partId) ?? null;
  try {
    const raw = await pb().collection("mod_parts").getOne<Row>(partId, { requestKey: rk() });
    const [links, author] = await Promise.all([
      listRows("mod_part_kits", `partId=${q(partId)}`),
      pb()
        .collection("users")
        .getOne<Row>(String(raw.authorId ?? ""), { requestKey: rk() })
        .catch(() => null),
    ]);
    const authorById = new Map(author ? [[String(author.id), author]] : []);
    return mapPartRow(raw, kitIndex(links), authorById);
  } catch {
    return null;
  }
}

/** 收藏列表只读取仍公开的摘要，不向失效条目返回标题或图片。 */
export async function getPublishedModPartsByIds(ids: string[]): Promise<ModPart[]> {
  const parts: ModPart[] = [];
  for (let offset = 0; offset < ids.length; offset += 25) {
    const rows = await listRows("mod_parts", buildPartsFilter({ partIds: ids.slice(offset, offset + 25) }), "", CARD_FIELDS);
    const authorIds = [...new Set(rows.flatMap((row) => typeof row.authorId === "string" ? [row.authorId] : []))];
    const authors = authorIds.length
      ? await listRows("users", authorIds.map((id) => `id=${q(id)}`).join(" || "), "", "id,name,handle,official,avatar,collectionId,collectionName")
      : [];
    const authorById = new Map(authors.map((row) => [String(row.id), row]));
    for (const row of rows) {
      const part = mapPartRow(row, new Map(), authorById);
      if (part?.status === "published") parts.push(part);
    }
  }
  return parts;
}

/** 改件作者（指南 03「设计师」tab）：公开作品数聚合 + 用户身份富化 */
export interface ModPartDesigner {
  id: string;
  handle: string;
  name: string;
  /** 简介（搜索/索引行的「详情概览」一行，取用户 bio 第一段） */
  bio?: string;
  avatar?: CoverStyle;
  official?: boolean;
  worksCount: number;
  /** 设计师荣誉码（certified/original/...，不含 work）；空/缺省 = 未认证 */
  codes?: string[];
}

/** 纯函数：按 authorId 数公开作品（单测见 tests/lib/modparts-discovery.test.ts） */
export function aggregateDesignerCounts(rows: { authorId?: unknown }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const id = typeof row.authorId === "string" ? row.authorId : "";
    if (!id) continue;
    map.set(id, (map.get(id) ?? 0) + 1);
  }
  return map;
}

/**
 * 设计师索引（指南 03 第四个 tab）：按公开作品数降序，无公开作品的不进列表。
 * 远端分页取 published 行的 authorId（演示规模上限 1000 行），再批量富化 users；
 * 离线回落 mock 目录。真正的独立设计师索引页仍属指南 04，本函数只服务 03 的 tab。
 */
/**
 * 设计师候选列表（默认最多 60 位）。
 * opts.strict = 远程异常时抛出（搜索页要区分失败与空结果）；默认吞错返回 []，
 * 保持设计师索引等既有消费方的离线演示契约。
 */
/**
 * 设计师候选列表（默认最多 60 位，上限 100）。
 * V3.1.6：远程模式改用服务端聚合（GROUP BY + 排序），不再"扫最多 1000 条 → 客户端聚合"；
 * opts.strict = 远程失败时抛出；默认吞错返回 []（保持既有消费方契约）。
 */
export async function listModPartDesigners(
  limit = 60,
  opts: { strict?: boolean } = {}
): Promise<ModPartDesigner[]> {
  const remote = await remoteBoot();
  if (!remote) {
    if (opts.strict && !isIntentionalMock()) throw new Error("设计师索引暂不可达");
    const counts = aggregateDesignerCounts(mockModParts);
    return [...counts.entries()]
      .map(([id, worksCount]) => {
        const user = mockUsers.find((u) => u.id === id);
        return {
          id,
          handle: user?.handle ?? "",
          name: user?.name || user?.handle || "设计师",
          bio: user?.bio,
          avatar: user?.avatar,
          official: user?.official,
          worksCount,
        };
      })
      .filter((d) => d.worksCount > 0)
      .sort((a, b) => b.worksCount - a.worksCount || a.name.localeCompare(b.name))
      .slice(0, limit);
  }
  try {
    const res = await queryDesignersServer({
      page: 1,
      perPage: Math.min(100, Math.max(1, limit)),
      keyword: "",
      sort: "works",
    });
    return (res.designers ?? []).map(toDesignerEntry).map((entry) => ({
      id: entry.id,
      handle: entry.handle,
      name: entry.name,
      bio: entry.bio,
      avatar: entry.avatar,
      official: entry.official,
      worksCount: entry.worksCount,
    }));
  } catch (err) {
    if (opts.strict) throw err;
    return [];
  }
}

/** 指南 04 设计师索引的排序口径（概念图：推荐 / 最新 / 作品数） */
export type DesignerSort = "recommend" | "latest" | "works";
export const DESIGNER_SORTS: { key: DesignerSort; label: string }[] = [
  { key: "recommend", label: "推荐" },
  { key: "latest", label: "最新" },
  { key: "works", label: "作品数" },
];

/** 索引条目 = 聚合信息 + 最多 3 件代表作（公开作品，概念图三图一行） */
export interface DesignerEntry extends ModPartDesigner {
  /** 最近一件公开作品的创建时间（「最新」排序用） */
  lastWorkAt?: string;
  works: ModPart[];
}

export interface DesignerPage {
  designers: DesignerEntry[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 纯函数：三种排序（单测见 tests/lib/designers.test.ts）。
 *  推荐 = 官方认证优先 + 作品数降序；最新 = 最近作品时间降序；作品数 = 作品数降序。 */
export function sortDesigners<T extends { official?: boolean; worksCount: number; lastWorkAt?: string; name: string }>(
  list: T[],
  sort: DesignerSort
): T[] {
  const copy = [...list];
  if (sort === "latest") {
    return copy.sort((a, b) => (b.lastWorkAt ?? "").localeCompare(a.lastWorkAt ?? "") || b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  if (sort === "works") {
    return copy.sort((a, b) => b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  return copy.sort(
    (a, b) => Number(Boolean(b.official)) - Number(Boolean(a.official)) || b.worksCount - a.worksCount || a.name.localeCompare(b.name)
  );
}

/** 纯函数：代表作按 id 去重后取前 limit 件（不改原数组） */
export function pickRepresentative<T extends { id: string }>(works: T[], limit = 3): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const work of works) {
    if (!work?.id || seen.has(work.id)) continue;
    seen.add(work.id);
    out.push(work);
    if (out.length >= limit) break;
  }
  return out;
}

/** 纯函数：设计师关键词匹配（昵称 / 乐模号） */
export function matchDesignerKeyword(designer: { name: string; handle: string }, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  return designer.name.toLowerCase().includes(kw) || designer.handle.toLowerCase().includes(kw);
}

/** 远端 published 行 → 按作者分组（作品按创建时间倒序，便于取代表作与最近时间） */
function groupWorksByAuthor(rows: Row[]): Map<string, { count: number; lastAt: string; rows: Row[] }> {
  const byAuthor = new Map<string, { count: number; lastAt: string; rows: Row[] }>();
  const sorted = [...rows].sort((a, b) => String(b.created ?? "").localeCompare(String(a.created ?? "")));
  for (const row of sorted) {
    const authorId = typeof row.authorId === "string" ? row.authorId : "";
    if (!authorId) continue;
    const entry = byAuthor.get(authorId) ?? { count: 0, lastAt: "", rows: [] };
    entry.count += 1;
    if (!entry.lastAt) entry.lastAt = String(row.created ?? "");
    if (entry.rows.length < 3) entry.rows.push(row);
    byAuthor.set(authorId, entry);
  }
  return byAuthor;
}

/**
 * 指南 04 设计师索引：只统计**已发布**作品（草稿/下架不算，与详情页权限同口径），
 * 无公开作品的账号不进列表；每条最多带 3 件代表作。
 * 演示规模上限 1000 行 published；关键词先查 users 再收敛作者集。
 */
/** 服务端聚合返回的一行（designers.pb.js） */
interface DesignerQueryRow {
  id: string;
  worksCount: number;
  lastWorkAt: string;
  name: string;
  official: boolean;
  user: Row | null;
  works: Row[];
}

interface DesignerQueryResult {
  designers: DesignerQueryRow[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 调服务端聚合路由（设计师索引与全局搜索共用；一次请求拿到计数/排序/分页 + 代表作） */
async function queryDesignersServer(opts: {
  page: number;
  perPage: number;
  keyword: string;
  sort: DesignerSort;
}): Promise<DesignerQueryResult> {
  const res = await pb().send<DesignerQueryResult>("/api/lemo/designers/query", {
    method: "POST",
    body: { page: opts.page, perPage: opts.perPage, keyword: opts.keyword, sort: opts.sort },
    requestKey: rk(),
  });
  return res;
}

/** 服务端行 → DesignerEntry（作者资料直接来自 users 行，作品走 mapPartRow 统一映射） */
function toDesignerEntry(row: DesignerQueryRow): DesignerEntry {
  const user = row.user ?? undefined;
  const authorById = new Map<string, Row>(user ? [[String(user.id), user]] : []);
  const works = (row.works ?? [])
    .map((raw) => mapPartRow(raw, new Map(), authorById))
    .filter((part): part is ModPart => Boolean(part?.id));
  const handle = String(user?.handle ?? "");
  return {
    id: String(row.id),
    handle,
    name: String(user?.name ?? "") || handle || "设计师",
    bio: String(user?.bio ?? ""),
    avatar: user ? deriveAvatarCover(user) : undefined,
    official: Boolean(row.official),
    worksCount: Number(row.worksCount || 0),
    lastWorkAt: String(row.lastWorkAt || ""),
    works: pickRepresentative(works),
  };
}

/**
 * 指南 04 设计师索引：只统计**已发布**作品（草稿/下架不算，与详情页同权限），
 * 无公开作品的账号不进列表；每条最多带 3 件代表作。
 *
 * V3.1.6：远程模式走服务端聚合路由（GROUP BY + 关键词 join + 排序分页），
 * 不再"扫最多 1000 条 → 客户端分组 → 全量排序"；离线/本地演示仍走 mock 分支。
 * opts.strict = 远程失败时抛出（索引页/搜索页要区分失败与空结果）。
 */
export async function listDesignersPage(
  {
    page = 1,
    perPage = 20,
    keyword = "",
    sort = "recommend",
    strict = false,
  }: { page?: number; perPage?: number; keyword?: string; sort?: DesignerSort; strict?: boolean } = {}
): Promise<DesignerPage> {
  const empty: DesignerPage = { designers: [], totalItems: 0, totalPages: 0, page, perPage };
  const kw = keyword.trim();
  const remote = await remoteBoot();

  if (!remote) {
    if (strict && !isIntentionalMock()) throw new Error("设计师索引暂不可达");
    const byAuthor = new Map<string, { count: number; lastAt: string; works: ModPart[] }>();
    for (const part of mockModParts) {
      const entry = byAuthor.get(part.authorId) ?? { count: 0, lastAt: "", works: [] };
      entry.count += 1;
      if (entry.works.length < 3) entry.works.push(part);
      byAuthor.set(part.authorId, entry);
    }
    const all: DesignerEntry[] = [...byAuthor.entries()]
      .map(([id, entry]) => {
        const user = mockUsers.find((u) => u.id === id);
        return {
          id,
          handle: user?.handle ?? "",
          name: user?.name || user?.handle || "设计师",
          bio: user?.bio,
          avatar: user?.avatar,
          official: user?.official,
          worksCount: entry.count,
          lastWorkAt: entry.lastAt,
          works: pickRepresentative(entry.works),
        };
      })
      .filter((d) => d.worksCount > 0 && matchDesignerKeyword(d, kw));
    const sorted = sortDesigners(all, sort);
    return {
      designers: sorted.slice((page - 1) * perPage, page * perPage),
      totalItems: sorted.length,
      totalPages: Math.max(1, Math.ceil(sorted.length / perPage)),
      page,
      perPage,
    };
  }

  try {
    const res = await queryDesignersServer({ page, perPage, keyword: kw, sort });
    const designers = (res.designers ?? []).map(toDesignerEntry).filter((d) => d.worksCount > 0);
    return {
      designers,
      totalItems: Number(res.totalItems || 0),
      totalPages: Math.max(1, Number(res.totalPages || 1)),
      page: Number(res.page || page),
      perPage: Number(res.perPage || perPage),
    };
  } catch (err) {
    if (strict) throw err;
    return empty;
  }
}

/* ---------- 全局搜索「用户」分组（2026-12-18） ----------
 * 搜索页原来的「设计师」只从 mod_parts 已发布作品反推作者，认证设计师没有公开
 * 作品时永远搜不到。这里改为按 users 行搜索（昵称/乐模号），认证位由
 * designer_grants 的 codes 带回，前端在名片旁渲染徽章。
 */

/** 搜索页用户条目：身份 + 认证码 + 代表作 */
export interface UserEntry extends ModPartDesigner {
  codes: string[];
  lastWorkAt?: string;
  works: ModPart[];
}

export interface UserPage {
  users: UserEntry[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 服务端聚合返回的一行（usersearch.pb.js） */
interface UserQueryRow {
  id: string;
  worksCount: number;
  lastWorkAt: string;
  name: string;
  official: boolean;
  certified?: boolean;
  codes?: string[] | string;
  user: Row | null;
  works: Row[];
}

interface UserQueryResult {
  users: UserQueryRow[];
  totalItems: number;
  totalPages: number;
  page: number;
  perPage: number;
}

/** 调用户搜索聚合路由（一次请求拿到计数/排序/分页 + 代表作 + 认证码） */
async function queryUsersServer(opts: {
  page: number;
  perPage: number;
  keyword: string;
  sort: DesignerSort;
}): Promise<UserQueryResult> {
  return pb().send<UserQueryResult>("/api/lemo/users/query", {
    method: "POST",
    body: { page: opts.page, perPage: opts.perPage, keyword: opts.keyword, sort: opts.sort },
    requestKey: rk(),
  });
}

/** 服务端行 → UserEntry（users 行 + codes；作品走 mapPartRow 统一映射） */
function toUserEntry(row: UserQueryRow): UserEntry {
  const user = row.user ?? undefined;
  const authorById = new Map<string, Row>(user ? [[String(user.id), user]] : []);
  const works = (row.works ?? [])
    .map((raw) => mapPartRow(raw, new Map(), authorById))
    .filter((part): part is ModPart => Boolean(part?.id));
  const handle = String(user?.handle ?? "");
  const codes = Array.isArray(row.codes)
    ? row.codes.map(String)
    : String(row.codes ?? "")
        .split(",")
        .map((code) => code.trim())
        .filter(Boolean);
  /* certified 独立列是权威位；codes 里缺它时补上（防 group_concat 顺序/缺列退化） */
  if (row.certified && !codes.includes("certified")) codes.unshift("certified");
  return {
    id: String(row.id),
    handle,
    name: String(user?.name ?? "") || handle || "用户",
    bio: String(user?.bio ?? ""),
    avatar: user ? deriveAvatarCover(user) : undefined,
    official: Boolean(row.official),
    worksCount: Number(row.worksCount || 0),
    lastWorkAt: String(row.lastWorkAt || ""),
    works: pickRepresentative(works),
    codes,
  };
}

/** 纯函数：用户排序（推荐 = 认证优先；最新 = 最近作品；作品数 = 作品数） */
export function sortUsers<
  T extends { official?: boolean; codes?: string[]; worksCount: number; lastWorkAt?: string; name: string }
>(list: T[], sort: DesignerSort): T[] {
  const certified = (entry: T) => (entry.codes?.includes("certified") ? 1 : 0);
  const copy = [...list];
  if (sort === "latest") {
    return copy.sort(
      (a, b) =>
        (b.lastWorkAt ?? "").localeCompare(a.lastWorkAt ?? "") ||
        b.worksCount - a.worksCount ||
        a.name.localeCompare(b.name)
    );
  }
  if (sort === "works") {
    return copy.sort((a, b) => b.worksCount - a.worksCount || a.name.localeCompare(b.name));
  }
  return copy.sort(
    (a, b) =>
      certified(b) - certified(a) ||
      Number(Boolean(b.official)) - Number(Boolean(a.official)) ||
      b.worksCount - a.worksCount ||
      a.name.localeCompare(b.name)
  );
}

/**
 * 全局搜索「用户」分组：按 users 行搜索（昵称/乐模号），包含没有公开作品的账号；
 * 认证位来自 designer_grants，前端据此显示徽章。离线演示回落 mockUsers。
 * opts.strict = 远程失败时抛出（搜索页要区分失败与空结果）。
 */
export async function searchUsersPage(
  {
    page = 1,
    perPage = 20,
    keyword = "",
    sort = "recommend",
    strict = false,
  }: { page?: number; perPage?: number; keyword?: string; sort?: DesignerSort; strict?: boolean } = {}
): Promise<UserPage> {
  const empty: UserPage = { users: [], totalItems: 0, totalPages: 0, page, perPage };
  const kw = keyword.trim();
  const remote = await remoteBoot();

  if (!remote) {
    if (strict && !isIntentionalMock()) throw new Error("用户搜索暂不可达");
    const counts = aggregateDesignerCounts(mockModParts);
    const all: UserEntry[] = mockUsers
      .map((user) => ({
        id: user.id,
        handle: user.handle,
        name: user.name || user.handle || "用户",
        bio: user.bio,
        avatar: user.avatar,
        official: user.official,
        /* 演示数据没有 designer_grants：official 代认证位，保证本地能看到徽章 */
        codes: user.official ? ["certified"] : [],
        worksCount: counts.get(user.id) ?? 0,
        lastWorkAt: "",
        works: pickRepresentative(mockModParts.filter((part) => part.authorId === user.id)),
      }))
      .filter((entry) => matchDesignerKeyword(entry, kw));
    const sorted = sortUsers(all, sort);
    return {
      users: sorted.slice((page - 1) * perPage, page * perPage),
      totalItems: sorted.length,
      totalPages: Math.max(1, Math.ceil(sorted.length / perPage)),
      page,
      perPage,
    };
  }

  try {
    const res = await queryUsersServer({ page, perPage, keyword: kw, sort });
    return {
      users: (res.users ?? []).map(toUserEntry),
      totalItems: Number(res.totalItems || 0),
      totalPages: Math.max(1, Number(res.totalPages || 1)),
      page: Number(res.page || page),
      perPage: Number(res.perPage || perPage),
    };
  } catch (err) {
    if (strict) throw err;
    return empty;
  }
}

/** 机体库（小静态目录，admin 维护）：卡片适配回落拼名与续编机体多选消费 */
export async function getKits(): Promise<Kit[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      return parseRows(kitSchema, await listRows("kits", "", "created"));
    } catch {
      if (!demoLocal()) return [];
    }
  }
  return mockReturn(await localCatalog());
}

/** 作者店铺（详情「去哪买」/主页 tab 按需取，替代全 shops 读后客户端过滤）。
 *  R-13：status="disabled" 是审核停用位——主页店铺行/「设计作品」tab 入口都不应再
 *  计数或渲染停用店（读取端过滤，保留行以便运营恢复）。 */
export async function listShopsByOwner(ownerId: string): Promise<DesignerShop[]> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const shops = parseRows(shopSchema, await listRows("shops", `ownerId=${q(ownerId)}`, "created"));
      return shops.filter((shop) => shop.status !== "disabled");
    } catch {
      if (!demoLocal()) return [];
    }
  }
  return mockReturn(mockShops.filter((s) => s.ownerId === ownerId));
}

/**
 * B3 增量关联已收录机体：续编表单机体多选的落库（diff 现有链接增删）。
 * 写规则已放开登录本人 + 钩子校验父行归属（1793770003），无需新写通道；
 * fitText 自填文本不动（保留教义），链接表只承载已收录机体的真关联。
 */
export async function syncModPartKits(partId: string, kitIds: string[]): Promise<boolean> {
  const remote = await remoteBoot();
  if (!remote) return false;
  try {
    const existing = await listRows("mod_part_kits", `partId=${q(partId)}`);
    const have = new Map(existing.map((l) => [String(l.kitId ?? ""), String(l.id)]));
    const want = new Set(kitIds);
    for (const [kitId, linkId] of have) {
      if (!want.has(kitId)) await pb().collection("mod_part_kits").delete(linkId);
    }
    for (const kitId of want) {
      if (!have.has(kitId)) await pb().collection("mod_part_kits").create({ partId, kitId });
    }
    return true;
  } catch {
    return false;
  }
}

/** 薄壳目录（sitemap/挂标签选择器）：kits/shops 全量（小静态目录）+ 改件首页摘要。
 *  超 200 件的 sitemap 由调用侧翻页（listModPartsPage），本壳只保首屏量级。 */
export async function getModPartCatalog(): Promise<ModPartCatalog> {
  const remote = await remoteBoot();
  if (remote) {
    try {
      const [kits, shopRows, page] = await Promise.all([
        getKits(),
        listRows("shops", "", "created"),
        listModPartsPage({ perPage: 200 }),
      ]);
      return result({ kits, parts: page.parts, shops: parseRows(shopSchema, shopRows) }, remote);
    } catch {
      // 批次8 教义：生产查询失败 → 空目录（诚实）；本地演示落到 mock 回落
      if (!demoLocal()) return EMPTY_CATALOG;
    }
  }
  return mockReturn({ kits: await localCatalog(), parts: mockModParts, shops: mockShops });
}
