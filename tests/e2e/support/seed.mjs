/**
 * E2E 夹具：临时 PB 是全新库，这里只灌"真实业务链路需要的确定性数据"。
 *
 * 口径：
 *   - 所有写入走超管 API（与 tests/pocketbase 集成测试同一条路），
 *     不绕过 schema/钩子做 raw SQL；
 *   - 搜索夹具用独有关键词「星尘」，设计师分页夹具 25 人 + 竞态 2 人 + 搜索作者 1 人，
 *     总数由本函数算出写进 state，规格里不重复硬编码；
 *   - 账号密码每次运行随机生成，只存在临时 artifacts/state 与页面 localStorage。
 */
import assert from "node:assert/strict";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const PAGE_DESIGNERS = 25;

/** 1x1 PNG（与 tests/pocketbase/community.integration.mjs 同一夹具字节）。 */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS5sAAAAASUVORK5CYII=",
  "base64",
);

async function loginSuperuser(baseUrl, identity, password) {
  const res = await fetch(`${baseUrl}/api/collections/_superusers/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity, password }),
  });
  const body = await res.json().catch(() => ({}));
  assert.equal(res.status, 200, `超管登录失败：${res.status} ${JSON.stringify(body)}`);
  return body.token;
}

function client(baseUrl, token) {
  async function request(method, path, body) {
    const multipart = body instanceof FormData;
    const res = await fetch(baseUrl + path, {
      method,
      headers: { Authorization: token, ...(body && !multipart ? { "Content-Type": "application/json" } : {}) },
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : null;
    assert.ok(res.ok, `${method} ${path} → ${res.status} ${text.slice(0, 500)}`);
    return parsed;
  }
  return {
    create: (collection, data) => request("POST", `/api/collections/${collection}/records`, data),
    list: (collection, query = "") => request("GET", `/api/collections/${collection}/records${query}`),
    /** 超管更新（Batch 02A 排序夹具用：直写计数列，见文件内说明） */
    update: (collection, id, data) => request("PATCH", `/api/collections/${collection}/records/${id}`, data),
  };
}

export async function seed(baseUrl, { superuser, runId, statePath, toolsOnly = false }) {
  const token = await loginSuperuser(baseUrl, superuser.identity, superuser.password);
  const api = client(baseUrl, token);
  const password = `E2e-${randomBytes(9).toString("hex")}`;
  const created = { users: 0, posts: 0, parts: 0 };

  // 超过一页，覆盖机体查询翻页和联合筛选；不改变作品计数。
  let fitKitId;
  for (let i = 1; i <= 31; i++) {
    const kit = await api.create("kits", {
      name: "样机 " + String(i).padStart(2, "0"), brand: "测试工坊",
      grade: i === 31 ? "RG" : "MG", scale: i === 31 ? "1/144" : "1/100",
      intro: "Alias-" + i,
    });
    if (i === 31) fitKitId = kit.id;
  }

  const gallery = new FormData();
  gallery.set("id","gallerykit00001");
  gallery.set("name","图库测试机甲");
  gallery.set("brand","测试工坊");
  gallery.set("intro","配备重剑的机娘，成熟气质");
  gallery.set("photoCredit","乐模测试");
  for (const file of ["front.png","back.png"]) {
    gallery.append("photo", new Blob([PNG_1X1],{type:"image/png"}),file);
  }
  await api.create("kits",gallery);

  async function user(handle, name) {
    const row = await api.create("users", {
      handle, name, password, passwordConfirm: password, verified: true,
    });
    created.users += 1;
    return { id: String(row.id), handle, name, password };
  }
  async function post(author, { title, excerpt, tags = [] }) {
    const row = await api.create("posts", {
      legacyId: `e2e_${runId}_post_${created.posts + 1}`,
      board: "广场",
      kind: "text",
      title,
      authorId: author.id,
      authorName: author.name,
      authorHandle: author.handle,
      time: new Date().toISOString(),
      excerpt,
      tags,
      covers: [],
      likes: 0,
      views: 0,
      status: "published",
    });
    created.posts += 1;
    return { id: String(row.id), title };
  }
  async function part(author, options) {
    const result = await seedPart(api, `e2e_${runId}_part_${created.parts + 1}`, author, options);
    created.parts += 1;
    return result;
  }

  const tagReviewer = await user("e2e_tags", "标签审核");
  await api.update("users",tagReviewer.id,{isAdmin:true});
  const alice = await user("e2e_alice", "爱丽丝");
  const bob = await user("e2e_bob", "鲍勃");
  const raceOld = await user("e2e_race_old", "旧世代工作室");
  const raceNew = await user("e2e_race_new", "新星工作室");

  // 双站联测只为工具端准备账号和型号，论坛样本由完整原站的 PB 创建。
  if (toolsOnly) {
    await api.create("kits", { id:"releasekit00001", name:"HG 魔灵高达", brand:"万代", jan:"4580886848690" });
    const state = { runId, accounts: { tagReviewer, alice, bob, raceOld, raceNew } };
    await writeFile(statePath, JSON.stringify(state, null, 2), "utf8");
    return { state, created };
  }

  const alicePost = await post(alice, { title: "E2E 爱丽丝专属笔记", excerpt: "爱丽丝的正文" });
  const bobPost = await post(bob, { title: "E2E 鲍勃专属笔记", excerpt: "鲍勃的正文" });
  const searchPost = await post(alice, {
    title: "E2E 星尘笔记：改件试装",
    excerpt: "星尘 关键词正文",
    tags: ["星尘", "巨剑涂装", "乐模 品牌/寿屋", "乐模 产品线/寿屋 · 女神装置"],
  });
  // 同一张仓库图片生成三张独立文件，测量使用真实 PB 缩略档的请求数和体积。
  const photos = new FormData();
  const jpeg = await sharp(fileURLToPath(new URL("../../../public/note-covers/train.webp", import.meta.url)))
    .resize(1200).jpeg({ quality: 95 }).toBuffer();
  for (const name of ["front", "side", "back"]) {
    photos.append("photo", new Blob([jpeg], { type: "image/jpeg" }), name + ".jpg");
  }
  photos.set("kitId", "gallerykit00001");
  const pictured = await api.update("posts", searchPost.id, photos);
  searchPost.legacyId = pictured.legacyId;
  searchPost.photo = pictured.photo;
  const searchPart = await part(alice, {
    title: "E2E 星尘改件",
    intro: "星尘 适配说明 greatsword",
  });
  const raceOldPart = await part(raceOld, { title: "旧世代改件" });
  const raceNewPart = await part(raceNew, { title: "新星改件", intro: "替换手型" });
  // 标题和正文都没有机型，只能通过关联命中。
  await api.create("mod_part_kits", { partId: raceNewPart.id, kitId: fitKitId });

  /** 排序夹具（Batch 02A）：按创建顺序逐件登记，稍后统一打上确定性的点赞/收藏数 */
  const seededParts = [searchPart, raceOldPart, raceNewPart];

  /** 分页设计师的账户引用：Batch 02B 的多品类夹具要挂在他们名下（不新增设计师，避免
   *  改变 designersTotal —— 设计师索引分页用例按它断言条目数） */
  const pageDesigners = [];
  for (let i = 1; i <= PAGE_DESIGNERS; i += 1) {
    const suffix = String(i).padStart(2, "0");
    const designer = await user(`e2e_page_${suffix}`, `分页设计师 ${suffix}`);
    pageDesigners.push(designer);
    seededParts.push(await part(designer, {
      title: `分页作品 ${suffix}`, intro: i === 1 ? "" : "与分页作品 01 的差异",
    }));
  }

  /* Batch 02B 多品类夹具：追加 13 件作品，分属两个真实品类
     - 机娘 7 件、手办/雕像 6 件（既有 28 件保持「高达/机甲」）
     - 「机娘 + 手办」= 13 件（OR 生效时明显少于全部 41 件，可验证 OR 语义）
     - 「机娘 + 高达」= 35 件（跨两页，可验证筛选下的跨页顺序）
     挂在既有分页设计师名下：设计师数不变，只增加其作品数（索引用例不断言作品数） */
  const MULTI_CATEGORY = [
    ...Array.from({ length: 7 }, (_, i) => ({ category: "机娘", suffix: String(i + 1).padStart(2, "0") })),
    ...Array.from({ length: 6 }, (_, i) => ({ category: "手办/雕像", suffix: String(i + 8).padStart(2, "0") })),
  ];
  const multiCategoryParts = [];
  for (let i = 0; i < MULTI_CATEGORY.length; i += 1) {
    const { category, suffix } = MULTI_CATEGORY[i];
    const author = pageDesigners[i % pageDesigners.length];
    const created = await part(author, { title: `E2E 多品类改件 ${suffix}`, category });
    multiCategoryParts.push(created);
    seededParts.push(created);
  }

  // 复用已有 25 个设计师生成真实互动。热门前 23 个名额由 13 件追加作品和前 10 件占据，
  // 接下来的四件同赞（收藏 2/2/0/0），恰好跨过第 24 名，保留原分页决胜条件。
  const sortFixtures = seededParts.map(({id}, i) => {
    const appended = i - (3 + PAGE_DESIGNERS);
    const tied = i >= 10 && i <= 13;
    const likes = appended >= 0 ? 20 + Math.floor(appended / 3)
      : i < 10 ? 19 - Math.floor(i / 3) : tied ? 15 : 28 - i;
    return {id,likes,favorites:tied ? (i <= 11 ? 2 : 0) : i % 3};
  });

  /* Batch 02C 角标与搜索/排序夹具：追加 4 件，**放在计数循环之后**（点赞/收藏保持 0），
     这样 Batch 02A 的「同值组跨第 1/2 页边界」位次不被改变；它们落在 hot/综合的末页。
     - 可预览 3D（两张效果图）：用于「3D 体验」角标 + 360px 两角标并排；
     - 加工中的模型（ticket 路径 + pieces=0，无 processedKey）：服务端与卡片都必须判成
       不可预览（不标 3D、也不进「图文展示」档，因为 glbKey 非空）；
     - 纯图文多图（3 张）：用于「3 图」角标与图文作品无角标断言；
     - 加工完成但仍保留 ticket 路径（processedKey 已回写、pieces=0）：只有新投影才判得对。 */
  const previewable3d = await part(pageDesigners[0], {
    title: "E2E 3D 预拼装改件",
    category: "汽车",
    photoCount: 2,
    glbKey: "e2e/previewable-3d.glb",
  });
  const processing3d = await part(pageDesigners[1], {
    title: "E2E 加工中模型作品",
    category: "军事",
    glbKey: "e2e/ticket-e2eprocessing/model.glb",
  });
  const photoMulti = await part(pageDesigners[2], {
    title: "E2E 多图图文改件",
    category: "原创",
    photoCount: 3,
  });
  /* Batch 02C 合并前收尾：加工完成但仍保留 ticket 路径的作品（processedKey 已回写、
     pieces=0）。它的「3D 体验」判定完全依赖列表投影里的 processedKey，
     用于验证旧快照（没有该列）恢复时不会长期错误隐藏 3D 标识。 */
  const processed3d = await part(pageDesigners[3], {
    title: "E2E 3D 加工完成改件",
    category: "汽车",
    glbKey: "e2e/ticket-e2eprocessed/model.glb",
    processedKey: "e2e/processed-out.glb",
  });
  seededParts.push(previewable3d, processing3d, photoMulti, processed3d);

  const designersTotal = PAGE_DESIGNERS + 3; // 分页 25 + 爱丽丝（搜索夹具作者）+ 竞态 2
  /* P2-E：给爱丽丝一条带 citations 的历史会话（真实 PB schema + 钩子 + 历史接口读取）。
     超管直写视为可信；引用元数据本身会由历史接口按当前 20 篇授权注册表二次校验/重建。
     第二条摘录故意很长，用来覆盖移动端长文本换行与滚动。 */
  const agentTitle = "E2E 引用历史";
  const agentQuestion = "发布笔记最多几张图，工具箱在哪";
  const agentAnswer = "发布笔记最多 9 张图 [S1]，工具箱在底部导航 [S2]。";
  const agentConversation = await api.create("agent_conversations", {
    ownerId: alice.id,
    title: agentTitle,
    lastMessageAt: new Date().toISOString(),
  });
  await api.create("agent_messages", {
    conversationId: agentConversation.id,
    ownerId: alice.id,
    role: "user",
    content: agentQuestion,
    status: "done",
  });
  await api.create("agent_messages", {
    conversationId: agentConversation.id,
    ownerId: alice.id,
    role: "assistant",
    content: agentAnswer,
    status: "done",
    citations: [
      {
        marker: "S1",
        title: "客户端伪造标题会被重建",
        section: "图片数量",
        excerpt: "单帖最多 9 张图。",
        href: "https://evil.example/x",
        sourceId: "docs/help/publish-note.md",
        indexVersion: "idx2.e2e",
      },
      {
        marker: "S2",
        title: "工具箱",
        section: "长文本布局",
        excerpt: "工具箱在底部导航。".repeat(50),
        href: "/help",
        sourceId: "docs/help/tools.md",
        indexVersion: "idx2.e2e",
      },
      {
        marker: "S3",
        title: "已撤权文档",
        section: "撤权回归",
        excerpt: "撤权摘录不可展示。",
        href: "/help",
        sourceId: "docs/help/revoked.md",
        indexVersion: "idx2.e2e",
      },
    ],
  });

  const state = {
    runId,
    accounts: { tagReviewer, alice, bob, raceOld, raceNew },
    newUser: { handle: "e2e_signup", name: "注册测试", password },
    posts: { alice: alicePost, bob: bobPost, search: searchPost },
    parts: {
      search: searchPart,
      raceOld: raceOldPart,
      raceNew: raceNewPart,
      previewable3d,
      processing3d,
      photoMulti,
      processed3d,
    },
    designers: { total: designersTotal, pageSize: 20, keyword: "分页", keywordTotal: PAGE_DESIGNERS },
    /** 排序用例的公开作品总数（分页跨页断言用） */
    partsTotal: seededParts.length,
    agent: {
      conversationId: String(agentConversation.id),
      title: agentTitle,
      question: agentQuestion,
      answer: agentAnswer,
    },
  };

  const listed = await api.list("mod_parts", "?perPage=1&filter=status%3D%22published%22");
  assert.ok(listed.totalItems >= designersTotal, `设计师范畴计数异常：${listed.totalItems}`);
  await writeFile(statePath, JSON.stringify(state, null, 2), "utf8");
  return { state, created, sortFixtures };
}

// 只对编排器当前的临时库使用。由原有触发器维护派生计数，跨过夜间对账也不会归零。
export function seedPartInteractions(db, fixtures) {
  const insert = table => db.prepare(
    "INSERT INTO " + table + " (id,ownerId,partId,created) " +
    "SELECT substr(lower(hex(randomblob(8))),1,15),u.id,p.id,strftime('%Y-%m-%d %H:%M:%fZ','now') " +
    "FROM users u JOIN mod_parts p ON p.id=? WHERE u.handle GLOB 'e2e_page_[0-9][0-9]' AND u.id!=p.authorId ORDER BY u.handle LIMIT ?"
  );
  const like = insert("mod_part_likes"), favorite = insert("mod_part_favorites");
  const counts = db.prepare("SELECT likeCount,favoriteCount FROM mod_parts WHERE id=?");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const {id,likes,favorites} of fixtures) {
      assert.equal(like.run(id,likes).changes,likes);
      assert.equal(favorite.run(id,favorites).changes,favorites);
      const row = counts.get(id);
      assert.equal(row.likeCount,likes);
      assert.equal(row.favoriteCount,favorites);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function seedPart(api, legacyId, author, { title, intro = "", category = "高达/机甲", photoCount = 1, glbKey = "", pieceCount = 0, processedKey = "" }) {
  /* 已发布图文作品必须有图（迁移 1797700000 的 BEFORE INSERT 触发器），
     否则 PB 回 400 空 data。用 1x1 PNG 走真实 multipart 文件字段。 */
  const form = new FormData();
  form.set("legacyId", legacyId);
  form.set("authorId", author.id);
  form.set("title", title);
  form.set("intro", intro);
  form.set("category", category);
  form.set("license", "online");
  form.set("status", "published");
  if (glbKey) form.set("glbKey", glbKey);
  if (pieceCount) form.set("pieceCount", String(pieceCount));
  if (processedKey) form.set("processedKey", processedKey);
  for (let i = 0; i < Math.max(1, photoCount); i += 1) {
    form.append("effectPhotos", new Blob([PNG_1X1], { type: "image/png" }), `e2e-${i + 1}.png`);
  }
  const row = await api.create("mod_parts", form);
  return { id: String(row.id), title };
}
