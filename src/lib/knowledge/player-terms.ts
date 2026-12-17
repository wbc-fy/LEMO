import "server-only";

// 只映射实体/系列，不指定推荐款或偏好权重。宽泛昵称保留多个版本。
const names: [RegExp, string[]][] = [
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
let current:
  | { base: string; until: number; value: Promise<Map<string, string[]>> }
  | undefined;
export function communityTerms() {
  const base = process.env.LEMO_PB_SERVER_URL?.replace(/\/+$/, "");
  if (!base) return new Map<string, string[]>();
  if (current?.base === base && current.until > Date.now())
    return current.value;
  const params = new URLSearchParams({
    fields: "kitId,authorId,status,isAd,title",
    filter: 'status="published" && isAd=false && kitId!=""',
    sort: "-created,id",
    perPage: "1000",
    skipTotal: "1",
  });
  const value = fetch(base + "/api/collections/posts/records?" + params, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(1200),
  })
    .then(async (r) =>
      r.ok ? consensus((await r.json()).items) : new Map<string, string[]>(),
    )
    .catch(() => new Map<string, string[]>());
  current = { base, until: Date.now() + 300000, value };
  return value;
}
export function playerTerms(name: string, learned: string[] = []) {
  return [
    ...names.flatMap(([re, words]) => (re.test(name) ? words : [])),
    ...learned,
  ].map((t) => t.toLowerCase());
}
