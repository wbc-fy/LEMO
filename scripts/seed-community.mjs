/**
 * 社区种子脚本（2026-11-18 王睿令：推广期丰富社区）。
 * 形态裁定：标识 cast（名字带「演示·」+ bio 声明非真实用户）+ 真实题材内容；
 * **不造假活性**：likes/views/comments 全 0/空，不伪造互动数据。
 * 用法：node scripts/seed-community.mjs [PB_BASE]   默认 http://127.0.0.1:8091
 *   生产导入 = 同脚本换 base，须王睿逐批点头（批量写副作用）。
 * 幂等：cast 凭据落本地 gitignored 文件 backend/.seed-cast-creds.json（不进仓库不进对话）；
 *   cast 已存在 → 用存档口令登录复用；帖子按 legacyId 逐条跳过，重跑不叠加。
 *   重置内容 = 先删 seedcast-* 帖再重跑（cast 保留）。
 * 内容：六题材池 × 真实套件/工艺槽位组合，300 帖；发现流帖 featured=true（getPlazaFeedPaged 语义）。
 * 时间策略（11-19 王睿令：真实帖先显示、种子做基底）：探本环境最老真实帖 T0，
 *   种子时间 = T0 - 1h..3d 伪散列；重跑对存量帖 PATCH 收敛时间（不删重建）。
 */
import crypto from "node:crypto";
import fs from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:8091";
const CREDS = "E:/LEMO/backend/.seed-cast-creds.json";
const creds = fs.existsSync(CREDS) ? JSON.parse(fs.readFileSync(CREDS, "utf8")) : {};
// 凭据按环境隔离：本地与生产同 handle 不同口令，互不覆盖
const HOST = new URL(BASE).host;
for (const k of Object.keys(creds)) if (!k.includes("@")) { creds[k + "@127.0.0.1:8091"] = creds[k]; delete creds[k]; }
const ckey = h => h + "@" + HOST;
const saveCreds = () => fs.writeFileSync(CREDS, JSON.stringify(creds, null, 2));
const j = async (path, opts) => {
  const r = await fetch(BASE + path, opts);
  let b = null;
  try { b = await r.json(); } catch {}
  return { s: r.status, b };
};
const post = (path, body, token) => j(path, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
  body: JSON.stringify(body),
});

const CAST = [
  ["castseed01", "演示·阿浚", "", ["#2e65cf", "#7aa5f0"]],
  ["castseed02", "演示·小满", "🌾", ["#b45309", "#e8c39e"]],
  ["castseed03", "演示·老周", "🔧", ["#3f3f46", "#a1a1aa"]],
  ["castseed04", "演示·淇淇", "🎨", ["#be185d", "#f9a8d4"]],
  ["castseed05", "演示·大山", "⛰️", ["#166534", "#86efac"]],
  ["castseed06", "演示·阿茶", "🍵", ["#0f766e", "#5eead4"]],
  ["castseed07", "演示·铁蛋", "⚙️", ["#4338ca", "#a5b4fc"]],
  ["castseed08", "演示·晚晴", "🌤️", ["#c2410c", "#fdba74"]],
  ["castseed09", "演示·拾壹", "📐", ["#1d4ed8", "#93c5fd"]],
  ["castseed10", "演示·麦冬", "🌿", ["#15803d", "#bbf7d0"]],
  ["castseed11", "演示·北岛", "🧊", ["#0e7490", "#67e8f9"]],
  ["castseed12", "演示·絮絮", "🧵", ["#a21caf", "#f0abfc"]],
  ["castseed13", "演示·衡之", "⚖️", ["#52525b", "#d4d4d8"]],
  ["castseed14", "演示·鹿鸣", "🦌", ["#92400e", "#fcd34d"]],
  ["castseed15", "演示·砚秋", "🖌️", ["#7c2d12", "#fca5a5"]],
  ["castseed16", "演示·星野", "✨", ["#1e40af", "#bfdbfe"]],
  ["castseed17", "演示·谷雨", "🌧️", ["#0369a1", "#7dd3fc"]],
  ["castseed18", "演示·白榆", "🌳", ["#3f6212", "#d9f99d"]],
  ["castseed19", "演示·沉舟", "⛵", ["#334155", "#94a3b8"]],
  ["castseed20", "演示·灯灯", "💡", ["#a16207", "#fde047"]],
  ["castseed21", "演示·叙白", "📎", ["#6b21a8", "#d8b4fe"]],
  ["castseed22", "演示·惊蛰", "", ["#166534", "#4ade80"]],
  ["castseed23", "演示·照野", "🔭", ["#1e3a8a", "#60a5fa"]],
  ["castseed24", "演示·归晚", "🌙", ["#4c1d95", "#c4b5fd"]],
];
const BIO = "平台演示账号：社区种子内容示例，非真实用户。内容仅供浏览参考。";

const KITS = [
  "HG 独角兽高达", "RG 牛高达", "MG 自由高达", "HG 风灵高达", "MG 巴巴托斯",
  "RG 沙扎比", "HG 杰钢", "MG 卡碧尼", "EG 元祖高达", "RG 独角兽高达",
  "HG 锡蒙力", "MG 强袭高达", "RG 飞翼零式EW", "HG 巴耶力", "MG 神高达",
  "RG 强袭自由", "HG 德尔塔 Plus", "MG 扎古II", "RG 报丧女妖", "HG 阿斯莫德",
];
const GRADES = ["HG", "RG", "MG", "EG"];

/* 六题材池：title(kit,tech) + body 四句槽位组合 */
const POOLS = [
  {
    board: "制作交流", kind: "text", n: 60, tags: ["制作", "工艺"],
    techs: ["水口处理", "打磨顺序", "无缝处理", "渗线", "贴纸软化", "保护漆", "关节加固", "落差刻线", "喷口修整", "天线锐化"],
    title: (k, t) => `${k} 的${t}实操记录：三个容易翻车的点`,
    body: (k, t, i) => [
      `这周把 ${k} 素组收尾，重点复盘${t}。`,
      `第一步先别急着下刀：${t} 的顺序错了，后面补土也救不回来，留 0.5mm 余量再笔刀平切是最稳的起手。`,
      `中段用 ${400 + (i % 4) * 200} 目到 ${800 + (i % 3) * 400} 目逐级过渡，跳目会在侧光下留一圈雾面痕。`,
      `收尾对着台灯斜 45 度检查一遍再进下一步，${t} 的瑕疵绝大多数在这个角度才现形。`,
    ],
  },
  {
    board: "制作交流", kind: "text", n: 60, tags: ["涂装", "配色"],
    techs: ["阴影喷涂", "金属色分层", "旧化掉漆", "渍洗", "干扫", "渐变喷笔", "消光统一", "分色遮盖", "荧光点缀", "锈迹流痕"],
    title: (k, t) => `${k} 涂装笔记：${t}的用量与顺序`,
    body: (k, t, i) => [
      `${k} 这次走${t}路线，把用量和顺序记下来供参考。`,
      `底漆统一灰补土后再上主色，${t} 的层次才挂得住；直接上主色会发花。`,
      `稀释比按 ${1 + (i % 3)}:${2 + (i % 2)} 起步，喷笔距离 10-15cm 薄喷三层，比一次厚喷安全得多。`,
      `最后消光或半光统一光泽，${t} 的对比度会立刻收进一个调子里，不会各块各亮。`,
    ],
  },
  {
    board: "模型讨论", kind: "text", n: 60, tags: ["套件", "讨论"],
    techs: ["分件水平", "可动设计", "组合度", "性价比", "贴纸依赖", "骨架结构", "外甲细节", "比例还原", "配件量", "再版差异"],
    title: (k, t) => `聊 ${k}：${t}到底值不值得夸`,
    body: (k, t, i) => [
      `拼完 ${k} 放了一周再回头看，聊聊${t}。`,
      `优点是真的：同价位里它的${t}排在前列，${GRADES[i % 4]} 线能做到这个程度不容易。`,
      `但别神化：${t} 的短板集中在个别位置，把玩久了会暴露，介意的话提前想好补救方案。`,
      `结论：按发售价入不亏，溢价追高就没必要，等再版是更理性的选择。`,
    ],
  },
  {
    board: "求助问答", kind: "text", n: 40, tags: ["求助", "问答"],
    techs: ["白化", "断件", "渗线擦不净", "贴纸翘边", "关节松", "喷笔堵", "补土开裂", "罩光发白", "刻线歪", "水贴破"],
    title: (k, t) => `求助：${k} 出现${t}，怎么补救不伤底面`,
    body: (k, t, i) => [
      `如题，${k} 做到一半遇到${t}，先描述现状再问方案。`,
      `现状：问题集中在单个零件表面，周边完好，不想整件重做。`,
      `已试过轻处理无效，怕加重损伤所以停手来问；手边有 ${600 + (i % 3) * 200} 目砂纸和补土。`,
      `求一个不伤底面的补救顺序，以及哪一步必须停手等干透。`,
    ],
  },
  {
    board: "堆积收藏", kind: "text", n: 40, tags: ["堆积", "收纳"],
    techs: ["防潮", "盒况管理", "分类索引", "展示防尘", "再版登记", "开箱顺序", "空间规划", "避光", "标签体系", "清堆计划"],
    title: (k, t) => `堆积管理实操：${t}这套办法救了我的柜子`,
    body: (k, t, i) => [
      `堆积到第 ${20 + (i % 30)} 盒之后终于认真做${t}，记录一下流程。`,
      `核心是先索引再动手：每盒登记套件名/grade/入手价/状态，查得到才谈得上清堆。`,
      `${t} 的关键是低频维护：每月花十分钟更新一次，比一年大整理一次可持续得多。`,
      `顺带把 ${k} 排进下个开箱位，清堆和拼装瘾两头都照顾到。`,
    ],
  },
  {
    board: "plaza", kind: "gallery", n: 40, tags: ["作品", "素组"],
    techs: ["素组完成", "消光收尾", "渗线完成", "站姿调整", "封面拍摄", "支架摆位", "局部补色", "水贴完成", "旧化初尝试", "合影布光"],
    title: (k, t) => `${k}｜${t}打卡`,
    body: (k, t, i) => [
      `${k} 阶段性完工，${t} 这一步终于收尾。`,
      `整体走克制路线：不加重旧化，保留套件本身的线条干净感。`,
      `拍摄用单侧柔光 + 灰底，${t} 的细节在侧光下最清楚。`,
      `下一台排 ${KITS[(i + 7) % KITS.length]}，继续慢拼。`,
    ],
    covers: (i) => [{ gradient: [["#2e65cf", "#7aa5f0"], ["#b45309", "#e8c39e"], ["#3f3f46", "#a1a1aa"], ["#166534", "#86efac"], ["#0e7490", "#67e8f9"]][i % 5], emoji: ["🤖", "️", "", "🛠️", "📸"][i % 5] }],
  },
];

const now = Date.now();
const casts = [];
for (const [handle, name, emoji, gradient] of CAST) {
  const exist = await j(`/api/collections/users/records?filter=${encodeURIComponent(`handle="${handle}"`)}`);
  let id = exist.b?.items?.[0]?.id;
  let password = creds[ckey(handle)];
  if (id && !password) { console.error("cast 存在但无存档口令，无法复用:", handle); process.exit(1); }
  if (!id) {
    password = crypto.randomBytes(12).toString("hex");
    const c = await post("/api/collections/users/records", {
      email: "", password, passwordConfirm: password, handle, name, bio: BIO,
      avatarStyle: { emoji, gradient },
    });
    if (!c.b?.id) { console.error("cast create failed", handle, c.s, JSON.stringify(c.b).slice(0, 200)); process.exit(1); }
    id = c.b.id;
    creds[ckey(handle)] = password;
    saveCreds();
  }
  const a = await post("/api/collections/users/auth-with-password", { identity: handle, password });
  if (!a.b?.token) { console.error("cast auth failed", handle, a.s); process.exit(1); }
  casts.push({ id, name, token: a.b.token, avatar: { emoji, gradient } });
}
console.log("cast created:", casts.length);

// 真实帖优先：种子时间整体落在本环境最老真实帖之前，只做基底不做首屏
const oldest = await j(`/api/collections/posts/records?filter=${encodeURIComponent('legacyId!~"seedcast" && status="published"')}&sort=time&perPage=1`);
const T0 = oldest.b?.items?.[0]?.time ? new Date(oldest.b.items[0].time).getTime() : now;
console.log("oldest real post:", oldest.b?.items?.[0]?.time ?? "(none, fallback now)");
const seedTime = i => new Date(T0 - (60 + ((i * 37) % 4320)) * 60000).toISOString();

let made = 0;
let updated = 0;
let idx = 0;
for (let p = 0; p < POOLS.length; p++) {
  const pool = POOLS[p];
  for (let k = 0; k < pool.n; k++) {
    const kit = KITS[(idx * 7 + p * 3) % KITS.length];
    const tech = pool.techs[idx % pool.techs.length];
    const legacyId = "seedcast-" + String(idx).padStart(3, "0");
    const cast = casts[idx % casts.length];
    const time = seedTime(idx);
    const dup = await j(`/api/collections/posts/records?filter=${encodeURIComponent(`legacyId="${legacyId}"`)}&perPage=1`);
    if (dup.b?.items?.length) {
      const u = await j(`/api/collections/posts/records/${dup.b.items[0].id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: cast.token },
        body: JSON.stringify({ time, lastReplyTime: time }),
      });
      if (!u.b?.id) { console.error("post time converge failed", idx, u.s, JSON.stringify(u.b).slice(0, 200)); process.exit(1); }
      updated++;
      idx++;
      continue;
    }
    const body = pool.body(kit, tech, idx).join("\n");
    const row = {
      legacyId,
      board: pool.board,
      kind: pool.kind,
      title: pool.title(kit, tech),
      authorId: cast.id,
      authorName: cast.name,
      authorAvatar: cast.avatar,
      time,
      lastReplyTime: time,
      likes: 0,
      views: 0,
      excerpt: body,
      covers: pool.covers ? pool.covers(idx) : [],
      tags: pool.tags,
      comments: [],
      isAd: false,
      adLabel: "",
      linkedModelId: "",
      linkedSetIds: null,
      featured: pool.board === "plaza",
      status: "published",
    };
    const r = await post("/api/collections/posts/records", row, cast.token);
    if (!r.b?.id) { console.error("post create failed", idx, r.s, JSON.stringify(r.b).slice(0, 250)); process.exit(1); }
    made++;
    idx++;
  }
}
console.log("posts created:", made, "time converged:", updated);
console.log("sample titles:");
for (const pool of POOLS) console.log(" -", pool.title(KITS[0], pool.techs[0]));