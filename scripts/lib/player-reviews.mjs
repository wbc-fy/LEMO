import robots from "robots-parser";
import { setTimeout as sleep } from "node:timers/promises";
import { createHash } from "node:crypto";
import { reviewPlatform } from "../../src/lib/knowledge/review-links.ts";

const agent = "LemoModelBot/1.0 (+https://lemo67.com)";
const bot = agent.split("/")[0];
const tidy = (s) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|quot|nbsp|lt|gt|#\d+);/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const digest = (s) => createHash("sha256").update(s).digest("hex");
/** @type {Array<[string,RegExp]>} */
const rules = [
  [
    "拼装顺手",
    /^(?:我觉得|个人感觉)?(?:拼装过程|拼装体验|拼起来|组装起来)(?:很|挺|非常|特别|相当)(?:顺手|丝滑|舒服|顺畅|轻松)$/,
  ],
  [
    "关节稳固",
    /^(?:全身)?关节(?:的)?(?:保持力|紧实度)(?:很|非常|相当)?(?:好|优秀|不错|足够)$/,
  ],
  ["水口明显", /^(?:外甲)?水口(?:位置)?(?:非常|很|比较|太)?明显$/],
  ["需局部补色", /^(?:部分|局部|有些地方)(?:需要|得)补色$/],
  ["贴纸偏多", /^(?:补色)?贴纸(?:太多了|有点多|很多|偏多)$/],
  ["把玩易掉漆", /^把玩(?:时|的时候)?(?:容易|很容易)掉漆$/],
  ["活动受限", /^可动(?:范围|性)?(?:受限|很差|比较差|一般般)$/],
  ["组合略紧", /^(?:整体)?组合度(?:略紧|偏紧|有点紧)$/],
  ["手感偏软（未说明部位）", /^可惜有点软\s+(?:万代|寿屋)/],
  ["身体松散", /^(?:就是)?身体有点松散$/],
  ["作者提及问题（未说明细节）", /^问题挺多的$/],
  ["造型好评", /^(?:外观太帅了|挺帅的|很帅)$/],
  ["桩位紧（大力金刚指）", /^(?:需要|得用|使出|用上了)大力金刚指$/],
  ["关节松", /^(?:关节|腰部|腿部)(?:软脚虾|软趴趴|软绵绵)$/],
  ["零件易掉", /^(?:一碰就掉件|掉件地狱|一掰就掉件)$/],
  ["站立不稳", /^(?:背包太重站不稳|一松手就倒)$/],
  ["分色好评", /^(?:素组分色很棒|分件分色优秀)$/],
  [
    "桩位紧（大力金刚指）",
    /^(?:一些|部分)?(?:桩位|组合度|卡榫)(?:太紧|较紧)?需要大力金刚指(?:加持)?(?:才能彻底按到位)?$/,
  ],
  [
    "组合顺畅",
    /^(?:套件的)?(?:组合度(?:很好|优秀|不错|很棒)|严丝合缝|拼装顺畅|拼起来很舒服)$/,
  ],
  ["组合变差", /^(?:套件的)?组合度(?:已经)?(?:大不如前|很差|较差|拉胯)$/],
  ["零件易掉", /^(?:容易掉件|老是掉件|动不动就掉件|掉件严重)$/],
  [
    "关节松",
    /^(?:关节|腰部|膝盖|手臂)(?:非常的|特别|很|太|比较)?(?:松|松动|松垮|松散)(?:动不动就掉)?$/,
  ],
  ["关节紧", /^关节(?:偏紧|太紧|过紧|很紧)$/],
  ["造型好评", /^(?:造型优秀|造型很帅|造型不错|造型很棒)$/],
  ["细节丰富", /^(?:外甲)?细节(?:丰富|很多|很丰富)$/],
  ["拼装费劲", /^拼起来(?:有点难受|很难受|很累|费劲)$/],
  ["可动好评", /^可动(?:性)?(?:很好|优秀|很强|很不错)$/],
  ["分色好评", /^分色(?:很棒|很好|优秀|不错)$/],
  ["涂装溢色", /^(?:存在|有|出现)?(?:明显|严重|轻微)?溢色$/],
  [
    "素组效果好",
    /^(?:单纯的)?素组(?:渗线)?(?:就已经有很不错的效果了|效果很好|效果不错)$/,
  ],
  ["站立不稳", /^(?:站不稳|站立不稳|容易倒)$/],
  ["白痕", /^(?:容易出白痕|白痕严重)$/],
  ["变形顺畅", /^变形(?:顺畅|很流畅)$/],
  ["断件经历", /^(?:第一次的断件体验|我拼断了|断件了)$/],
];
export function extract(url, title, body = "", now = Date.now()) {
  if (
    !title ||
    !reviewPlatform(url) ||
    title.length > 140 ||
    body.length > 1000
  )
    return;
  // 明确出现替代厂牌时，不能把翻模或改套的体验算到原型商品。
  if (
    /高高|星动|长龍|长龙|万模汇|唯美|方大竞|再版|放大版|魔改|扩展包|Q版/i.test(
      title,
    )
  )
    return;
  const raw = title + "。" + body;
  if (
    /替换|改件|配件包|改套|改装|加装|升级包/.test(title) ||
    /推广|返利|带货|团购|恰饭|代购|商务合作|抽奖|加群|优惠券|转卖|转载|转发|听说|据说|别人说|网传|有人说|并非|并不|不存在|没有|不是|对比|横评|合集|混搭|改造|合金骨架|大班|点厂|翻模|第三方|盗版|五金强袭|翻版|仿制|复刻|国产版|GK\b|https?:|@\S/i.test(
      raw,
    )
  )
    return;
  const facts = [];
  if (/J4/i.test(title) && /断桩/.test(title) && /修复/.test(title))
    facts.push("J4断桩修复教程");
  else if (!/[?？]/.test(raw))
    for (const part of raw.split(/[。！!，,；;\n]/)) {
      for (const [label, re] of rules)
        if (
          re.test(
            part
              .trim()
              .replace(/^(?:但是|不过|而且|我这盒|我这只|个人感觉)/, ""),
          )
        )
          facts.push(label);
    }
  const alias = /[?？]/.test(title)
    ? undefined
    : title.match(
        /(?:外号|俗称|又叫|绰号)[：: ]*[「“【]?([\p{Script=Han}a-zA-Z0-9]{2,8})(?=[」”】\s，。！,]|$)/u,
      )?.[1];
  if (
    !facts.length &&
    !alias &&
    /开箱素组|素组测评|拼装测评|拼装评测/.test(title) &&
    !/[?？]/.test(title)
  )
    facts.push("开箱或评测线索");
  if (!facts.length && !alias) return;
  if (reviewPlatform(url) === "Pocchi") return;
  // 无正文、用户名、账号或视频内容。只保留短标题用于档案新增后重新绑定。
  return {
    url,
    title,
    alias,
    labels: [...new Set(facts)].slice(0, 5),
    time: now,
    fingerprint: digest(raw.replace(/[\s\p{P}]/gu, "")),
  };
}
export function threads(html) {
  return html
    .split(/<a href="\/p\//)
    .slice(1)
    .flatMap((block) => {
      const head = block.match(/^(\d{5,14})(?:\?fr=good)?"\s+title="([^"]+)"/);
      const body = block.match(/class="threadlist_abs[^"]*"[^>]*>([^<]*)</);
      return head && body
        ? [
            extract(
              "https://tieba.baidu.com/p/" + head[1],
              tidy(head[2]),
              tidy(body[1]),
            ),
          ].filter(Boolean)
        : [];
    });
}
export const video = (id) => "https://www.bilibili.com/video/" + id + "/";
// 只为发现候选安排顺序，不把相似标题直接当作某款的评价证据。
export function reviewPriority(rows) {
  const index = new Map();
  const norm = (s) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/1\/\d+|ver\.?|高达|敢达|gundam|[\s·#_-]/g, "");
  for (const r of rows) {
    if (r.priority === 0 || (r.experience && r.aliases)) continue;
    for (const value of [r.name, r.productNo]) {
      const key = norm(value || "");
      if (key.length < 4) continue;
      const prefix = key.slice(0, 4);
      if (!index.has(prefix)) index.set(prefix, new Set());
      index.get(prefix).add(key);
    }
  }
  return (title) => {
    const t = norm(title);
    for (let i = 0; i <= t.length - 4; i++)
      for (const key of index.get(t.slice(i, i + 4)) || [])
        if (t.startsWith(key, i)) return true;
    return false;
  };
}
export function parseVideo(url, html, wanted = () => false) {
  const title = tidy(
    html.match(/<title[^>]*>(.*?)<\/title>/is)?.[1] || "",
  ).split("_哔哩哔哩")[0];
  if (!title || !html.includes('href="' + url + '"'))
    throw Error("缺少公开视频标识");
  const desc = tidy(
    html.match(/<meta [^>]*name="description" content="([^"]*)"/i)?.[1] || "",
  ).split(/, 视频播放量|, 视频作者/)[0];
  const next = new Set(),
    priority = new Set();
  for (const m of html.matchAll(
    /"bvid":"(BV\w{10})","pages":\[\{[^{}]{0,110}"part":"([^"]{1,140})"/g,
  )) {
    if (
      video(m[1]) !== url &&
      /模型|拼装|机娘|手办|高达|万代|寿屋|素组|变形金刚|兵人|战锤|模玩|合金|舰模|车模|胶佬|达坂|[hmpr]g/i.test(
        m[2],
      )
    ) {
      next.add(m[1]);
      if (
        wanted(m[2]) ||
        extract(video(m[1]), m[2]) ||
        /组合度|松垮|断桩|评测|测评|体验|翻车|素组分享|俗称|外号|溢色|掉件/.test(
          m[2],
        )
      )
        priority.add(m[1]);
    }
  }
  return {
    row: extract(url, title, desc === title ? "" : desc),
    next: [...next],
    priority: [...priority],
  };
}

async function fetchText(url, limit) {
  const r = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
    headers: { "User-Agent": agent },
  });
  if (
    !r.ok ||
    !r.body ||
    /noindex|nosnippet|none|noai/i.test(r.headers.get("x-robots-tag") || "")
  )
    throw Error("访问受限 " + r.status);
  let size = 0;
  const blocks = [];
  for await (const b of r.body) {
    if ((size += b.length) > limit) throw Error("页面过大");
    blocks.push(b);
  }
  const text = Buffer.concat(blocks).toString("utf8");
  if (
    /<meta[^>]*robots[^>]*(?:noindex|nosnippet|none|noai)|百度安全验证|访问过于频繁/i.test(
      text,
    )
  )
    throw Error("页面受限");
  return text;
}
// 每个域串行。发生限流、验证或协议错误中止该域，其他平台独立运行。
export async function reader(origin, read = fetchText) {
  const policy = origin + "/robots.txt";
  const txt = await read(policy, 512000);
  if (!/user-agent:/i.test(txt)) throw Error("缺少有效采集规则");
  const parser = robots(policy, txt);
  return async (url) => {
    if (new URL(url).origin !== origin || parser.isAllowed(url, bot) !== true)
      throw Error("采集规则不允许");
    const delay = Math.max(2, parser.getCrawlDelay(bot) || 0);
    if (delay > 60) throw Error("间隔超过任务窗口");
    await sleep(delay * 1000);
    return read(url, 8500000);
  };
}
