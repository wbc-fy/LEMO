import { kitHref } from "../siteTags";
import {visualCatalog} from "./visual-index";
import "server-only";
import { legacyTargets } from "../kitData/legacy.server";
import { readFileSync } from "node:fs";
import manifest from "../../../services/knowledge/corpus/authorizations.json";
import { featureFlags, modGlbConfig, uploadConfig } from "../config";
import { authorizedSource } from "./sources";
import { estimateTokens, type EvidenceItemOut } from "./evidence";
import {
  compact,
  hash,
  publishedParts,
  refreshCatalog,
  type Kit,
} from "./public-index";

type Source = { sourceId: string; title: string; href: string };
type Fact = Source & { section: string; excerpt: string };
export const catalog = {
  sourceId: "catalog/kits",
  title: "模型资料库",
  href: "/kits",
};
export const partList = {
  sourceId: "catalog/parts",
  title: "公开改件",
  href: "/mod-parts",
};
export const kitSource = (kit: Kit) => ({
  sourceId: "kits/" + kit.id,
  title: kit.name,
  href: kitHref(kit.id),
});
export const partSource = (part: { id: string; title: string }) => ({
  sourceId: "mod_parts/" + part.id,
  title: part.title,
  href: "/mod-parts/" + part.id,
});
export const liveEnabled = () =>
  process.env.LEMO_KNOWLEDGE_BACKEND === "public";

export async function historySources(ids: string[], readSite?: (ids:string[]) => Promise<Kit[]>) {
  const map = new Map<string, Source>();
  if (liveEnabled()) {
    if (ids.includes(catalog.sourceId)) map.set(catalog.sourceId, catalog);
    if (ids.includes(partList.sourceId)) map.set(partList.sourceId, partList);
    try {
      if (readSite && ids.some(id => /^kits\/kit:[a-z0-9]{15}$/.test(id))) {
        const keys = [...new Set(ids.filter(id => /^kits\/kit:[a-z0-9]{15}$/.test(id)).map(id=>id.slice(9)))];
        for (const kit of await readSite(keys).catch(() => [])) {
          const source = kitSource(kit);
          map.set(source.sourceId,source);
        }
      }
      const kitIds = ids.filter(id => id.startsWith("kits/") && !id.startsWith("kits/kit:")).map(id => id.slice(5));
      if (kitIds.length) {
        const { kits } = await refreshCatalog();
        const missing: string[] = [];
        for (const id of kitIds) {
          const kit = kits.get(id);
          if (kit) map.set("kits/" + id, kitSource(kit));
          else missing.push(id);
        }
        // 只恢复本次仍有公开来源且未换版的目标。历史键不写进索引，避免重复统计。
        const targets = await legacyTargets(missing, AbortSignal.timeout(1500)).catch(() => []);
        for (const [oldId, target] of targets) {
          const kit = kits.get(target.id);
          if (kit && kit.updated === target.updated) map.set("kits/" + oldId, kitSource(kit));
        }
      }
      if (ids.some((id) => id.startsWith("mod_parts/")))
        for (const part of await publishedParts()) {
          const source = partSource(part);
          map.set(source.sourceId, source);
        }
    } catch {
      /* 数据服务不可用时不恢复未核实的历史引用 */
    }
  }
  return (id: string) => map.get(id) ?? authorizedSource(id);
}

function grams(text: string) {
  const words = new Set<string>();
  for (const token of compact(text).match(
    /[a-z0-9]+|[\u3400-\u9fff\u3040-\u30ff]+/g,
  ) ?? []) {
    if (/^[a-z0-9]/.test(token)) words.add(token);
    else
      for (let i = 1; i < token.length; i++)
        words.add(token.slice(i - 1, i + 1));
  }
  return words;
}

export function helpFacts(): Fact[] {
  const facts: Fact[] = [];
  for (const record of manifest.records) {
    const source = authorizedSource(record.source_id);
    if (
      !source ||
      !record.approved ||
      (!featureFlags.privateMessages && source.file === "messages.md")
    )
      continue;
    const raw = readFileSync("docs/help/" + source.file, "utf8").replace(
      /\r?\n/g,
      "\r\n",
    );
    if (hash(raw) !== record.content_sha256)
      throw Error("帮助文档授权摘要不符");
    const text = raw
      .replace(/\r/g, "")
      .replace("9 张图片", uploadConfig.maxPhotos + " 张图片")
      .replace("5MB", uploadConfig.maxBytes / 1048576 + "MB")
      .replace("32MB", modGlbConfig.maxBytes / 1048576 + "MB")
      .replace("我的草稿", "草稿箱")
      .replace("我的黑名单", "黑名单")
      .replace("我的举报", "举报记录")
      .replace("账号与隐私设置", "编辑资料")
      .replace("同一页里可以管理隐私开关与黑名单入口。", "")
      .replace(
        /站内资料查询属于后续能力。?.*$/m,
        "可以检索站内公开帮助和模型资料库。",
      );
    for (const block of text.split("\n## ").slice(1)) {
      const [section, ...lines] = block.split("\n");
      facts.push({ ...source, section, excerpt: lines.join(" ").trim() });
    }
  }
  return facts;
}

let help: Fact[] | undefined;
export function helpSearch(query: string) {
  const expanded = query
    .replace(/几张|多少张/g, "图片数量")
    .replace(/改头像|改昵称|改简介/g, "修改资料")
    .replace(/改件.{0,5}(多大|限制)/g, "改件 GLB 文件上限");
  const keys = grams(expanded);
  return (help ??= helpFacts())
    .map((f) => {
      const text = compact(f.excerpt),
        heading = compact(f.section);
      const score = [...keys].reduce(
        (n, k) => n + (heading.includes(k) ? 4 : text.includes(k) ? 1 : 0),
        0,
      );
      return { f, score };
    })
    .filter((r) => r.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((r) => r.f);
}

export function searchKits(query: string, all: Kit[]): Fact[] {
  const q = compact(query).replace(/bandai/g, "万代");
  const brands = [...new Set(all.map((k) => k.brand))].filter((b) =>
    q.includes(compact(b)),
  );
  const grade = query.match(/(?:^|[^a-z])(mgex|hg|rg|mg|pg|eg)(?![a-z])/i)?.[1];
  const scale = query.match(/1\s*\/\s*\d{2,4}/)?.[0]?.replace(/\s/g, "");
  const number = query.match(/(?<!\d)\d{7,13}(?!\d)/)?.[0];
  const matches = all.filter(
    (k) =>
      (!brands.length || brands.includes(k.brand)) &&
      (!grade || k.grade.toUpperCase() === grade.toUpperCase()) &&
      (!scale || k.scale === scale) &&
      (!number || k.search.includes(number)),
  );
  const terms = grams(
    query.replace(
      /推荐|万代|模型|站内|资料库|多少|一共|适合|新手|几款|有哪些|现在|帮我|一下|入门/g,
      " ",
    ),
  );
  const ranked = matches
    .map((k) => {
      let score = 0;
      if (compact(k.name).length >= 2 && q.includes(compact(k.name)))
        score += 100;
      for (const term of terms)
        if (k.search.includes(term)) score += Math.min(8, term.length);
      return { k, score };
    })
    .sort((a, b) => b.score - a.score || a.k.id.localeCompare(b.k.id));
  const scoped = !!(
    brands.length ||
    grade ||
    scale ||
    number ||
    /模型|高达|机体|套件|拼装|资料库/.test(q)
  );
  if (!scoped && (!ranked[0] || ranked[0].score < 2)) return [];
  const count = scoped && /多少|几款|几条|几个|数量|总数|统计/.test(q);
  const broad = scoped && /推荐|入门|有哪些|选购|挑选|看看/.test(q);
  const facts: Fact[] = [];
  if (count || broad)
    facts.push({
      ...catalog,
      section: "公开档案统计",
      excerpt:
        "站内模型资料库共 " +
        all.length +
        " 条公开档案，不代表库存。" +
        (brands.length || grade || scale || number
          ? [brands.join("、"), grade, scale, number]
              .filter(Boolean)
              .join(" ") +
            " 条件下有 " +
            matches.length +
            " 条。"
          : ""),
    });
  if (!count || broad)
    for (const { k } of ranked
      .filter(
        (x) =>
          x.score ||
          (!number &&
            (brands.length || grade || scale || broad) &&
            (terms.size === 0 || (broad && brands.length > 0))),
      )
      .slice(0, 4)) {
      facts.push({ ...kitSource(k), section: "模型档案", excerpt: k.text });
    }
  return facts;
}

export async function retrievePublic(query: string) {
  const started = Date.now();
  const parts =
    /改件|改装件/.test(query) && !/上传|发布|投稿|glb|文件|预览/i.test(query);
  const kitQuestion =
    /万代|bandai|模型库|模型资料|模型档案|站内.*模型|多少.*模型|模型.*多少|推荐.*模型|高达|品番|机体|寿屋|模寿|蜗之壳|(?:^|[^a-z])(hg|rg|mg|pg|eg)(?![a-z])|\d{7}|1\s*\/\s*\d{2,4}/i.test(
      query,
    );
  let facts: Fact[] = [],
    revision = "";
  if (parts) {
    const list = await publishedParts();
    const q = compact(query);
    facts.push({
      ...partList,
      section: "改件选择",
      excerpt:
        "当前公开改件 " +
        list.length +
        " 条。适配文字由作者填写，不能证明实测兼容。选择前请核对机体、版本、比例、部位和连接方式。",
    });
    for (const part of list
      .filter((p) =>
        [p.fit, p.title].some((v) => v.length >= 2 && q.includes(compact(v))),
      )
      .slice(0, 3)) {
      facts.push({
        ...partSource(part),
        section: "作者标注",
        excerpt:
          part.title +
          "，作者填写的适配信息为 " +
          part.fit +
          "，未经实测确认。",
      });
    }
  } else {
    if (!kitQuestion) facts = helpSearch(query);
    if (
      kitQuestion ||
      (!facts.length && !/你是|你好|天气|知识库|后台|什么模型/.test(query))
    ) {
      const snapshot = await visualCatalog();
      revision = snapshot.version;
      facts = searchKits(query, [...snapshot.kits.values()]);
    }
  }
  const items: EvidenceItemOut[] = facts.map((f, i) => ({
    ...f,
    marker: "[S" + (i + 1) + "]",
    docFile: f.sourceId,
    tokens: estimateTokens(f.excerpt),
  }));
  return {
    items,
    version: hash(revision + JSON.stringify(items)),
    elapsed: Date.now() - started,
  };
}
