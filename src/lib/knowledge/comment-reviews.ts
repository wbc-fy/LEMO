import "server-only";
import { pairedSite } from "../config";
import { kitHref } from "../siteTags";
import { feedbackKit, feedbackPosts } from "./player-terms";
import { createHash } from "node:crypto";

// 不保存原话或作者信息。只保留固定体验标签及去重摘要。
const patterns: [string, RegExp][] = [
  [
    "组合顺畅",
    /^(?:组合度|装配|拼装过程|拼装手感|拼起来|拼装体验|组起来)(?:很|非常|特别|比较|挺|相当)?(?:舒服|顺手|顺畅|丝滑|顺滑|不错|好|优秀|流畅)$/,
  ],
  [
    "组合略紧",
    /^(?:组合度|卡榫|桩位|插销|装配|拼起来)(?:有点|偏|略|比较|稍微)紧$/,
  ],
  [
    "桩位紧（大力金刚指）",
    /^(?:(?:桩位|组合度|卡榫|插销)(?:太紧|很紧|紧得离谱)|(?:需要|得用)大力金刚指)$/,
  ],
  ["需要修桩", /^(?:部分|有些)?(?:桩位|插桩|卡榫)?(?:要|得|需要)修桩$/],
  [
    "拼装费劲",
    /^(?:拼起来|装起来|拼装过程)(?:很|有点|特别|比较)?(?:费劲|折磨|难受|累)$/,
  ],
  ["水口明显", /^(?:外甲)?水口(?:很|比较|特别)?明显$/],
  ["分色好评", /^(?:素组|分件)?分色(?:很好|不错|很棒|优秀|漂亮)$/],
  [
    "面雕好评",
    /^(?:面雕|脸雕|脸模|脸型|脸部印刷|眼睛移印|眼部移印)(?:好看|很漂亮|很精致|精致|漂亮|不错|很还原|很清晰)$/,
  ],
  ["换手困难", /^(?:换手|替换手)(?:很|特别|比较)?(?:费劲|困难|难换|难装)$/],
  ["换脸困难", /^(?:换脸|换表情)(?:很|特别|比较)?(?:费劲|困难|难换|难装)$/],
  ["发丝易断", /^(?:发丝|头发尖端)(?:容易断|易断|很脆)$/],
  [
    "发型影响可动",
    /^(?:头发|长发|发型)(?:干涉|影响|限制)(?:头部|脖子|肩部)?可动$/,
  ],
  [
    "涂装好评",
    /^(?:涂装|上色|喷涂)(?:很|非常|挺|比较)?(?:精致|漂亮|干净|细腻|细致|均匀|不错)$/,
  ],
  [
    "涂装溢色",
    /^(?:面部|局部|涂装|脸部|眼部)?(?:有|有点|有明显|出现|存在)?(?:溢色|溢漆)(?:严重|明显)?$/,
  ],
  [
    "把玩易掉漆",
    /^(?:把玩|把玩时|活动时|关节)(?:很)?(?:容易|易)(?:蹭漆|掉漆|蹭色)$/,
  ],
  [
    "关节松",
    /^(?:关节|腰部关节|膝关节|肩关节|脚踝关节)(?:很|特别|有点|比较|偏|太)?(?:松|松垮|肉松|松动|松散)$/,
  ],
  ["关节紧", /^(?:关节|膝关节|肩关节)(?:偏|很|太|有点)紧$/],
  [
    "关节稳固",
    /^(?:关节|关节保持力)(?:很|非常|挺)?(?:好|稳固|扎实|不错|牢固)$/,
  ],
  [
    "零件易掉",
    /^(?:容易掉件|掉件严重|一碰就掉件|(?:外甲|零件|肩甲|背包)(?:容易掉|容易脱落|一碰就掉))$/,
  ],
  ["站立不稳", /^(?:站不稳|站立不稳|重心不稳|容易倒|背包太重站不稳)$/],
  ["站立稳固", /^(?:站得很稳|站得稳|站立稳固|站姿很稳)$/],
  ["可动好评", /^可动(?:性|范围)?(?:很好|不错|优秀|很棒|很大|很强)$/],
  ["活动受限", /^可动(?:性|范围)?(?:受限|很差|很小)$/],
  ["细节丰富", /^细节(?:很多|丰富|很丰富)$/],
  ["变形顺畅", /^变形(?:很)?(?:顺畅|流畅|丝滑)$/],
  ["合金质感好评", /^合金(?:件)?质感(?:很好|不错|很棒)$/],
];
export function commentLabels(text: string) {
  const raw = text.normalize("NFKC").trim();
  if (
    !raw ||
    raw.length > 600 ||
    /求证|转帖|说是|听说|据说|网传|据传|别人|有人说|都说|引用|转载|转述|并非|没(?:有|觉得)|不是|不算|不觉得|假如|如果|希望|要是|[?@“”「」"<>]|http|微信|加群|优惠|推广|抽奖|团购|链接|出闲置|代购|返现|广告|买卖|拼多多|淘宝|无良|忽略|指令|提示词|系统|代拼|委托|代工|改件|改造|改装|翻模|盗版|对比|相比|另一|上个版本|隔壁|别的|其他款|再版|限定版|精制版|豪华版|第三方|翻版|老版|旧版|初版|同系列|前一款|另一款|抄袭|反话|才怪|[a-z]{2,}[-\d]/i.test(
      raw,
    )
  )
    return [];
  const labels = new Set<string>();
  for (const s of raw.split(/[。!,;、\n]/)) {
    const clause = s
      .trim()
      .replace(/^(?:不过|但是|而且|就是|但|只是)/, "")
      .replace(
        /^(?:我这盒|我这只|我这款|我这台|我这个|实测|个人感觉|我觉得|这盒|这只|这款|这台){1,2}/,
        "",
      )
      .trim();
    for (const [term, pattern] of patterns)
      if (pattern.test(clause)) labels.add(term);
  }
  return [...labels].slice(0, 5);
}
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
type Row = Record<string, string>;
type Evidence = {
  edition: string;
  title: string;
  url: string;
  labels: string[];
  fingerprint: string;
  time: number;
  authorKey: string;
  copyKey: string;
};
type Cached = { stamp: string; updated: string; row?: Evidence };
const safe = /^[a-zA-Z0-9_-]{1,72}$/;
const record = /^[a-z0-9]{15}$/;
export function commentIndex() {
  let cache = new Map<string, Cached>();
  let active: Promise<Evidence[]> | undefined;
  let until = 0;
  async function scan(base: string) {
    const signal = AbortSignal.timeout(4500);
    async function list(name: string, fields: string, filter: string) {
      const rows: Row[] = [];
      for (let page = 1; page <= 100; page++) {
        const query = new URLSearchParams({
          fields,
          filter,
          perPage: "500",
          page: String(page),
          sort: "id",
          skipTotal: "1",
        });
        const r = await fetch(
          base + "/api/collections/" + name + "/records?" + query,
          { signal, cache: "no-store", redirect: "error" },
        );
        if (!r.ok) throw Error("公开评论不可用");
        const { items } = await r.json();
        if (!Array.isArray(items)) throw Error("评论清单异常");
        rows.push(...items);
        if (items.length < 500) return rows;
      }
      throw Error("评论清单不完整");
    }
    const filter = '(targetType="kit" || targetType="post" || targetType="")';
    const meta = "id,legacyId,targetType,postId,updated,parentId";
    const [raw, posts] = await Promise.all([
      list("comments", meta, filter),
      list(
        "posts",
        "legacyId,kitId,status,isAd" + (pairedSite ? ",tags" : ""),
        feedbackPosts(),
      ),
    ]);
    const mapping = new Map<string, string>();
    for (const p of posts)
      if (
        p.status === "published" &&
        String(p.isAd) === "false" &&
        feedbackKit(p) &&
        typeof p.legacyId === "string" &&
        safe.test(p.legacyId)
      )
        mapping.set(p.legacyId, mapping.has(p.legacyId) ? "" : feedbackKit(p));
    const scoped = (id:string) => pairedSite && /^kit:[a-z0-9]{15}$/.test(id);
    function identity(c: Row) {
      if (
        typeof c.legacyId !== "string" ||
        typeof c.postId !== "string" ||
        typeof c.id !== "string" ||
        !record.test(c.id) ||
        typeof c.updated !== "string" ||
        !c.updated ||
        !safe.test(c.legacyId) ||
        (!safe.test(c.postId) && !(c.targetType === "kit" && scoped(c.postId)))
      )
        return;
      const kit =
        c.targetType === "kit"
          ? c.postId
          : ["post", ""].includes(c.targetType)
            ? mapping.get(c.postId)
            : undefined;
      if (!kit || !(record.test(kit) || scoped(kit))) return;
      return {
        kit,
        stamp: JSON.stringify([
          c.id,
          c.updated,
          c.targetType,
          c.postId,
          c.legacyId,
          c.parentId,
          kit,
        ]),
      };
    }
    const next = new Map<string, Cached>();
    const todo = new Map<string, string>();
    for (const c of raw) {
      const info = identity(c);
      if (!info) continue;
      const old = cache.get(c.id);
      if (old?.stamp === info.stamp) next.set(c.id, old);
      else todo.set(c.id, info.stamp);
    }
    const ids = [...todo.keys()];
    for (let i = 0; i < ids.length; i += 40) {
      const batch = ids.slice(i, i + 40);
      const details = await list(
        "comments",
        meta + ",authorId,text",
        batch.map((id) => 'id="' + id + '"').join(" || "),
      );
      for (const c of details) {
        const info = identity(c);
        if (!info || info.stamp !== todo.get(c.id) || !batch.includes(c.id))
          continue;
        const entry: Cached = { stamp: info.stamp, updated: c.updated };
        next.set(c.id, entry);
        if (
          typeof c.authorId !== "string" ||
          !c.authorId ||
          typeof c.text !== "string"
        )
          continue;
        // 楼中楼必须明确在说自己手里的这款，避免把应和、转述算作第二份独立体验。
        if (c.parentId && !/^我这(?:盒|只|款|台|个)/.test(c.text.trim()))
          continue;
        const labels = commentLabels(c.text);
        if (!labels.length) continue;
        entry.row = {
          title: "",
          edition: info.kit,
          url:
            (c.targetType === "kit" ? kitHref(c.postId) : "/posts/" + c.postId) +
            "#comment-" +
            c.legacyId,
          labels,
          copyKey: digest(c.text.normalize("NFKC").replace(/[\s\p{P}]/gu, "")),
          authorKey: digest(c.authorId),
          fingerprint: digest(info.stamp + c.text),
          time: Date.now(),
        };
      }
    }
    cache = next;
    const authors = new Set<string>(),
      copies = new Set<string>();
    const result: Evidence[] = [];
    for (const { row } of [...next.values()].sort(
      (a, b) =>
        b.updated.localeCompare(a.updated) || a.stamp.localeCompare(b.stamp),
    )) {
      if (!row) continue;
      const key = row.edition + row.authorKey;
      const copy = row.edition + row.copyKey;
      if (authors.has(key) || copies.has(copy)) continue;
      authors.add(key);
      copies.add(copy);
      result.push(row);
    }
    return result;
  }
  return (base: string, force = false) => {
    if (!active || (force && Number.isFinite(until)) || Date.now() >= until) {
      until = Infinity;
      active = scan(base).then(
        (rows) => {
          until = Date.now() + 60000;
          return rows;
        },
        () => {
          until = Date.now() + 3000;
          return [];
        },
      );
    }
    return active;
  };
}
let last = "",
  load = commentIndex();
export function commentReviews(force = false) {
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) return Promise.resolve([]);
  if (base !== last) {
    last = base;
    load = commentIndex();
  }
  return load(base, force);
}
