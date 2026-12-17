import { createHash } from "node:crypto";
export const origin = "https://gunplapocchi.com";
const norm = (t) =>
  t
    .normalize("NFKC")
    .toLowerCase()
    .replace(/#\d+|1\/(?:144|100)\b|[\s・·]/g, "");
// 只对齐整款名称，不跨等级、后缀或配色借用评测。
const names = new Map(
  `
HGUC ジム・ストライカー|HG 吉姆打击型 RGM-79FP
HGUC ジム・スパルタン|HG HGUC RGM-79S 吉姆斯巴达
HGUC ジム寒冷地仕様|HG 寒地型吉姆 RGM-79D
HGUC ガンダムGP03S ステイメン|HG 高达 GP03S 雄蕊
HGUC ゲルググマリーネ|HG 海军陆战型勇士 MS-14F
HGUC ジムII|HG 吉姆II RMS-179
HGUC バイアラン|HG 拜亚兰 RX-160
HGUC ガザC|HG 加萨C 通常型 AMX-003
HGUC ガンダムTR-1アドバンスド・ヘイズル|HG 高达 TR-1 进阶型海兹尔 RX-121-2A
HGUC ギラ・ドーガ(レズン・シュナイダー専用機)|HG 基拉·多加 蕾珍专用机 AMS-119
HGUC ギラ・ズール|HG 基拉祖鲁 AMS-129
HGUC シルヴァ・バレト・サプレッサー|HG 银弹镇压者 ARX-014S
HGUC メッサーF01型|HG 梅萨 F-1型
HG ガンダムルブリス|HG GUNDAM LFRITH
HG ガンダムバエル|HG 巴力高达 ASW-G-01
HG マンロディ|HG 曼罗迪 UGY-R41
HG ガンダムアスモデウス|HG 阿斯莫德高达
HG ガンダムG-セルフ(大気圏用パック装備型)|HG 高达 G-Self 大气圈装备
HG ケンプファーアメイジング|HG 惊异京宝梵 PPMS-18E
HG グフR35|HG 老虎 R35 MS-07R-35
HG ガンダムスローネアイン|HG 座天使高达一型 GNW-001
HG ガンダムスローネツヴァイ|HG 座天使高达二型 GNW-002
HG スサノオ|HG 须佐之男 GNX-Y901TW
HGCE フリーダムガンダム|HGCE 自由高达
HG ガイアガンダム|HG 盖亚高达 ZGMF-X88S
HGAW ガンダムXディバイダー|HG 高达X Divider
RG RX-78-2 ガンダム|RG RX-78-2 高达
RG ジオング|RG MSN-02 Zeong
RG ガンダムGP01ゼフィランサス|RG 高达试作1号机 RX-78GP01
RG ガンダムGP01Fbフルバーニアン|RG RX-78 GP01-Fb
RG ガンダムMk-II(エゥーゴ仕様)|RG 高达 Mk-II 奥古版 RX-178
RG ガンダムMk-II(ティターンズ仕様)|RG 高达 Mk-II 提坦斯版 RX-178
RG νガンダム|RG ν高达 RX-93
RG フルアーマーユニコーンガンダム|RG 全装甲独角兽高达
RG ユニコーンガンダム2号機バンシィ・ノルン|RG Unicorn Gundam 02 Banshee Norn
RG クロスボーン・ガンダムX1|RG 海盗高达 X-1 XM-X1
RG クロスボーン・ガンダムX2|RG 海盗高达 X-2 XM-X2
RG ダブルオーライザー|RG 00 Raiser
RG フリーダムガンダム|RG 自由高达
RG ジャスティスガンダム|RG 正义高达 ZGMF-X09A
RG フォースインパルスガンダム|RG 空战型脉冲高达
RG ソードインパルスガンダム|RG 剑装脉冲高达
RG ストライクフリーダムガンダム|RG 强袭自由高达
RG アカツキガンダム(オオワシ装備)|RG AKATSUKI GUNDAM OOWASHI unit
RG フォースインパルスガンダムSpecII|RG 空战型脉冲高达 Spec II
RG ガンダムアストレイ レッドフレーム|RG 异端高达红色机 MBF-P02
RG ガンダムアストレイ ゴールドフレーム天ミナ|RG 异端高达金色机天蜜娜
RG アストレイレッドフレーム|RG 异端高达红色机 MBF-P02
RG アストレイゴールドフレーム天ミナ|RG 异端高达金色机天蜜娜
RG ガンダムエピオン|RG OZ-13MS Gundam Epyon
RG ウイングガンダムEW|RG XXXG-01W Wing Gundam EW
RG トールギスEW|RG OZ-00MS Tallgeese EW
RG シャイニングガンダム|RG SHINING GUNDAM
MG ZGMF-X20A ストライクフリーダムガンダム|MG 强袭自由高达
MG ストライクフリーダムガンダム|MG 强袭自由高达
MG デスティニーガンダム|MG 命运高达 ZGMF-X42S
MG ストライクノワールガンダム|MG 漆黑强袭高达 GAT-X105E
MG ガンダムアストレイレッドフレーム改|MG 异端高达红色机改
MG ガンダムアストレイブルーフレームセカンドリバイ|MG 异端高达蓝色机二型改
MG ウイングガンダムゼロEW Ver.Ka|MG 飞翼高达零式 EW Ver.Ka
HG ザクII C型／C-5型|HG 扎古II C型与C-5型
HG GQuuuuuuX（ジークアクス）|HG GQuuuuuuX
RG ガンダム試作1号機 ゼフィランサス|RG 高达试作1号机 RX-78GP01
RG ガンダム試作1号機フルバーニアン|RG RX-78 GP01-Fb
HGUC Hi-νガンダム|HG Hi-ν高达 RX-93-ν2
HG ガンダムパーフェクトストライクフリーダム|HG 完美强袭自由高达
HG ガンダムバルバトス|HG 巴巴托斯高达 ASW-G-08
HG ガンダムバルバトスルプス|HG 巴巴托斯高达 天狼座
HGCE ストライクフリーダムガンダム|HG HGCE 强袭自由高达
HG ザクウォーリア|HG 扎古勇士 ZGMF-1000
HG ガナーザクウォーリア|HG 炮击型扎古勇士 ZGMF-1000/A1
HG ガナーザクウォーリア(ルナマリア・ホーク専用機)|HG 炮击型扎古勇士 露娜玛利亚机
`
    .trim()
    .split("\n")
    .map((s) => s.split("|").map(norm)),
);

function key(title) {
  return names.get(norm(title)) ?? norm(title);
}
const clean = (s) => s.replace(/<[^>]*>/g, "").trim();
export function candidates(html, plan) {
  const byName = new Map();
  for (const k of plan) {
    if (!k.priority || k.brand !== "万代") continue;
    const n = norm(k.name);
    byName.set(n, byName.has(n) ? null : k);
  }
  const output = [];
  for (const m of html.matchAll(
    /<a [^>]*href="(https:\/\/gunplapocchi\.com\/[a-z0-9-]{1,100}\/)"[^>]*>([\s\S]*?)<\/a>/g,
  )) {
    const title = clean(m[2]);
    if (!/^(?:RG|HG(?:UC|CE|AC|FC|AW)?|MG|PG)\s/.test(title)) continue;
    const kit = byName.get(key(title));
    if (kit) output.push({ url: m[1], kit });
  }
  return output;
}
/** @type {Array<[string,RegExp]>} */
const rules = [
  ["背包较重，独立站立困难", /重く自立が難しい/],
  [
    "背包和侧翼易脱落",
    /サイドバインダーやバックパックがポロリしやすい|バックパック」「サイドバインダー」がポロリしやすい/,
  ],
  ["喷口易脱落", /バーニア.{0,40}ポロリ率が高い/],
  [
    "零件易掉",
    /ポロリ(?:しやす|し易|が多|が頻発|しがち|率が高い)|(?:パーツ|装甲)が外れやすい/,
  ],
  ["站立不稳", /自立(?:が難し|は難し|しにく|が不安定|は不安定)/],
  ["关节松", /関節(?:の保持力)?(?:が|は)(?:少し|かなり)?(?:緩い|ゆるい|弱い)/],
  ["活动受限", /可動域(?:が|は)(?:かなり|少し|ちょっと)?狭い/],
  ["需局部补色", /部分塗装(?:が|は)(?:必要です|必要になります|必須です)/],
  ["存在明显拼缝", /目立つ合わせ目が出ます|合わせ目が目立ちます/],
  [
    "分色好评",
    /細か(?:く色分け|な色分け)|色分け(?:は|が|も)(?:非常に|かなり|めちゃくちゃ)?(?:優秀|完璧|良好|細か)/,
  ],
  [
    "可动好评",
    /高可動を実現|可動域(?:は|が|も)(?:非常に|かなり|めちゃくちゃ)?(?:広い|優秀|良好|広く)/,
  ],
  ["拼装顺手", /組み立てやすい|組みやすかった|組みやすいです/],
  ["保持力好", /保持力(?:は|が|も)(?:非常に|かなり)?(?:高い|良好|優秀)/],
  ["作者未遇掉件", /ポロリ(?:はありませんでした|もなく|がなく)/],
  ["细节丰富", /ディテール(?:が|も|は)(?:非常に|かなり)?細かい/],
];
export function parsePocchi(url, html, kit) {
  if (
    !html.includes('<link rel="canonical" href="' + url + '"') ||
    kit.brand !== "万代"
  )
    return;
  const title = clean(
    html.match(/<title>([^<]{1,180})<\/title>/)?.[1] || "",
  ).match(/^【ガンプラ】(.+?)\s*レビュー\s*\|/)?.[1];
  if (!title || key(title) !== norm(kit.name)) return;
  const scale = title.normalize("NFKC").match(/1\/\d+/)?.[0];
  if (
    scale &&
    scale !==
      (kit.name.match(/1\/\d+/)?.[0] ||
        { RG: "1/144", HG: "1/144", MG: "1/100" }[kit.grade])
  )
    return;
  const body = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .split('<div class="entry-content cf"')[1]
    ?.split(
      /<div class="under-entry-content"|<\/article>|<div id="comments"/,
    )[0];
  if (!body) return;
  const evidence = new Map();
  for (const [, p] of body.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)) {
    const text = clean(p).normalize("NFKC");
    if (
      text.length > 240 ||
      /イメージ|印象だった|先入観|比較|比べ|従来|旧|他の|以前|前作|別売|昔|初代|前回|先に|に対し|よりも|思いきや|わけでは|という声|らしい|ませんが|にくく|[?？]|広告|提供|PR\b|こちらは|改造|対策|接着した/.test(
        text,
      )
    )
      continue;
    if (
      (text.match(/HG[A-Z]*|RG|MG|PG/g) || []).some((g) => !title.startsWith(g))
    )
      continue;
    for (const sentence of text.split(/[。！]/)) {
      if (
        /ない|なかった|なくて|なくな|ません(?!でした)|わけで|とは言え|とはいえ|思ったら|微妙|いまいち|イマイチ|ではなく|ものの|かもしれ|だったら|すれば/.test(
          sentence,
        )
      )
        continue;
      for (const [label, re] of rules)
        if (re.test(sentence)) evidence.set(label, sentence);
    }
  }
  if (evidence.has("背包较重，独立站立困难")) evidence.delete("站立不稳");
  if (evidence.has("背包和侧翼易脱落") || evidence.has("喷口易脱落")) {
    evidence.delete("零件易掉");
    evidence.delete("作者未遇掉件");
  }
  if (evidence.has("零件易掉") && evidence.has("作者未遇掉件")) {
    evidence.delete("作者未遇掉件");
    evidence.delete("零件易掉");
  }
  const labels = rules
    .map(([label]) => label)
    .filter((label) => evidence.has(label))
    .slice(0, 5);
  if (!labels.length) return;
  return {
    proofs: labels.map((label) =>
      createHash("sha256").update(evidence.get(label)).digest("hex"),
    ),
    title: kit.name,
    url,
    labels,
    time: Date.now(),
    edition: kit.id,
    original: title,
    fingerprint: createHash("sha256")
      .update(JSON.stringify([title, ...evidence]))
      .digest("hex"),
  };
}
