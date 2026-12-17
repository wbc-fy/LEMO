import "server-only";

// 只映射实体/系列，不指定推荐款或偏好权重。宽泛昵称保留多个版本。
const names: [RegExp, string[]][] = [
  [/Nendoroid|ねんどろいど|黏土人|粘土人/i, ["粘土人", "黏土人", "nendoroid"]],
  [/S\.?\s*H\.?\s*Figuarts|\bSHF\b/i, ["SHF", "魂系列可动"]],
  [/\bRobot魂\b|ROBOT魂|ROBOT SPIRITS/i, ["萝卜魂", "机器人之魂", "ROBOT魂"]],
  [/METAL BUILD/i, ["MB", "Metal Build"]],
  [/METAL ROBOT魂|METAL ROBOT SPIRITS/i, ["MR魂", "金属萝卜魂"]],
  [/POP UP PARADE/i, ["PUP", "Pop Up Parade"]],
  [/HEXA GEAR|ヘキサギア/i, ["六角机牙", "Hexa Gear"]],
  [/30 MINUTES MISSIONS|\b30MM\b/i, ["30分钟任务", "30MM"]],
  [/Strike Freedom|ストライクフリーダム|强袭自由/i, ["强自", "强袭自由"]],
  [/Hi[- ]?ν|海牛高达|Hi[- ]Nu Gundam/i, ["海牛", "Hi-ν"]],
  [/(?<!Hi-)(?<!Hi )νガンダム|(?<!海)牛高达/i, ["牛高达", "ν高达"]],
  [/Unicorn Gundam|独角兽高达|ユニコーンガンダム/i, ["独角兽", "独角兽高达"]],
  [/Aerial Gundam|Gundam Aerial|风灵高达|エアリアル/i, ["风灵", "风灵高达"]],
  [/Banshee|报丧女妖|バンシィ/i, ["报丧", "报丧女妖"]],
  [/GP0?1[- ]?FB/i, ["GP01FB", "试作一号机全方位推进型"]],
  [/RX[- ]?78[- ]?2\b/i, ["元祖", "元祖高达"]],
  [/\bZaku\b|ザク|扎古/i, ["扎古", "渣古", "扎克"]],
  [/\bBarbatos\b|バルバトス|巴巴托斯/i, ["巴巴托斯", "巴巴托斯高达", "巴巴"]],
  [/\bSazabi\b|サザビー|沙扎比/i, ["沙扎比", "沙萨比", "山楂饼"]],
  [/\bSinanju\b|シナンジュ|新安洲/i, ["新安洲", "新安州"]],
  [
    /\bWing Gundam Zero\b|ウイングガンダムゼロ|飞翼零式/i,
    ["飞翼零式", "零式飞翼", "飞零"],
  ],
  [
    /\bFrame Arms Girl\b|フレームアームズ・ガール/i,
    ["机甲少女", "骨装机娘", "FA娘", "FAG"],
  ],
  [/\bMegami Device\b|メガミデバイス/i, ["女神装置", "女神裝置"]],
  [/\b30MS\b|30 minutes sisters/i, ["30MS", "三十分钟姐妹", "30分钟姐妹"]],
];

// 仅接受明确标注的短称谓。不同作者交叉印证，绝不把帖子原文拼入提示。
type Post = {
  status: string;
  isAd: boolean;
  kitId: string;
  authorId: string;
  title: string;
  excerpt?: string;
};
export function consensus(posts: Post[]) {
  const votes = new Map<string, Map<string, Set<string>>>();
  for (const post of posts) {
    if (
      post.status !== "published" ||
      post.isAd !== false ||
      !post.authorId ||
      !post.kitId ||
      typeof post.title !== "string"
    )
      continue;
    for (const m of post.title.matchAll(
      /(?:俗称|外号|又叫|绰号|别名)[：: ]*[「“【]?([\p{Script=Han}a-zA-Z0-9]{2,10})(?=[」”】\s，。！,]|$)/gu,
    )) {
      const term = m[1].toLowerCase();
      const ids = votes.get(term) ?? new Map<string, Set<string>>();
      const authors = ids.get(post.kitId) ?? new Set<string>();
      authors.add(post.authorId);
      ids.set(post.kitId, authors);
      votes.set(term, ids);
    }
  }
  const result = new Map<string, string[]>();
  for (const [term, ids] of votes) {
    if (ids.size !== 1) continue;
    const [id, authors] = [...ids][0];
    if (authors.size >= 2)
      result.set(id, [...(result.get(id) ?? []), term].slice(0, 12));
  }
  return result;
}
// 摘要只做整句白名单匹配。问句、转述、否定句和帖子原文不进入模型。
const observations: [string, RegExp][] = [
  ["装配顺畅", /^(组合度(很好|不错|好)|拼装顺畅|装配顺畅|严丝合缝)$/],
  ["装配偏紧", /^(大力金刚指|组合过紧|卡榫(偏紧|太紧)|装配过紧)$/],
  ["分色较好", /^(分色(优秀|很好|不错)|素组效果好|几乎不用补色)$/],
  ["补色量大", /^(补色地狱|补色量大|需要大量补色)$/],
  ["关节松动", /^(关节(很松|太松|松动)|关节保持力差)$/],
  ["关节保持力好", /^(关节(紧实|保持力好)|保持力不错)$/],
  ["可动受限", /^(可动(受限|干涉大)|干涉严重)$/],
  ["可动出色", /^(可动(优秀|出色|范围大))$/],
  ["有蹭色", /^(容易蹭色|蹭色严重|关节蹭色)$/],
  ["涂装瑕疵", /^(涂装溢色|涂装有瑕疵|有溢色)$/],
  ["涂装细致", /^(涂装细致|涂装精细|涂装漂亮)$/],
  ["站立不稳", /^(站不稳|重心不稳|站立困难)$/],
  ["站立稳固", /^(站得稳|站立稳固)$/],
];
export function experience(posts: Post[]) {
  const votes = new Map<string, Map<string, Set<string>>>();
  for (const p of posts) {
    if (p.status !== "published" || p.isAd !== false || !p.kitId || !p.authorId)
      continue;
    const parts = [p.title, p.excerpt]
      .filter((s): s is string => typeof s === "string")
      .flatMap((s) => s.split(/[。！!；;\n]/))
      .map((s) => s.trim());
    for (const [tag, re] of observations) {
      if (!parts.some((s) => re.test(s))) continue;
      const feedback = votes.get(p.kitId) ?? new Map<string, Set<string>>();
      const authors = feedback.get(tag) ?? new Set<string>();
      authors.add(p.authorId);
      feedback.set(tag, authors);
      votes.set(p.kitId, feedback);
    }
  }
  return new Map(
    [...votes].map(([id, tags]) => [
      id,
      [...tags]
        .map(([tag, authors]) => tag + "（" + authors.size + "位作者）")
        .join("、"),
    ]),
  );
}
function community(posts: Post[]) {
  return { aliases: consensus(posts), feedback: experience(posts) };
}
let current:
  | {
      base: string;
      until: number;
      value: Promise<ReturnType<typeof community>>;
    }
  | undefined;
export function communityTerms() {
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) return community([]);
  if (current?.base === base && current.until > Date.now())
    return current.value;
  const params = new URLSearchParams({
    fields: "kitId,authorId,status,isAd,title,excerpt",
    filter: 'status="published" && isAd=false && kitId!=""',
    sort: "-created,id",
    perPage: "1000",
    skipTotal: "1",
  });
  const value = (async () => {
    const signal = AbortSignal.timeout(3500);
    const posts: Post[] = [];
    for (let page = 1; page <= 100; page++) {
      params.set("page", String(page));
      const r = await fetch(base + "/api/collections/posts/records?" + params, {
        cache: "no-store",
        redirect: "error",
        signal,
      });
      if (!r.ok) throw Error("玩家帖子不可用");
      const { items } = await r.json();
      posts.push(...items);
      if (items.length < 1000) return community(posts);
    }
    return community([]);
  })().catch(() => community([]));
  current = { base, until: Date.now() + 300000, value };
  return value;
}
export function playerTerms(name: string, learned: string[] = []) {
  return [
    ...names.flatMap(([re, words]) => (re.test(name) ? words : [])),
    ...learned,
  ].map((t) => t.toLowerCase());
}
