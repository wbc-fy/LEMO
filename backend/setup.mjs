/**
 * ============================================================
 * 乐模 LEMO —— PocketBase 引导脚本（本地演示环境）
 * ============================================================
 * v0.3.1 起：**schema 唯一真相源 = backend/pb_migrations/**（已入库，serve 启动自动应用）。
 * 本脚本不再创建集合，只做"数据引导"：校验迁移已应用 + 演示账号 + 登录验证。
 *
 * 前置（全新环境，按序执行）：
 *   1. 下载 pocketbase.exe 放到 backend/（二进制不入库，见 pocketbase.io）
 *   2. 创建超级管理员（仅一次，服务停止时可执行）：
 *        backend/pocketbase.exe superuser upsert admin@lemo.local lemo-admin-2026
 *   3. 启动服务（自动应用 pb_migrations/ 建出全部业务集合并灌入 CMS 种子内容）：
 *        npm run pb:serve
 *   4. 运行本脚本创建演示账号：
 *        npm run pb:setup
 *
 * 做什么（全部幂等，可重复执行）：
 *   - 校验全部业务集合已由迁移建出（缺则报错，提示检查迁移）
 *   - upsert 演示账号 demo@lemo.local / demo12345678（对应 mock 身份 u1 朱雀流）：
 *       不存在则创建，已存在则 PATCH 资料字段（handle/name/bio/avatarStyle/verified）收敛到完整状态
 *       —— 批次2 新增 handle/avatarStyle/bio 后，存量 demo 靠此补齐（不再"存在即跳过"）
 *   - 种子内容归属收敛（批次5）：全新环境 serve 首启时迁移先于演示账号执行，
 *       种子迁移 1792528003 查不到 demo → u1 相关归属暂存（posts.authorId="u1"、
 *       种子通知 ownerId=""）；本步在 demo 账号就绪后把它们 PATCH 到 demo 真实 id
 *   - 验证演示账号可登录（前端 ensureSession 同款流程）
 *
 * ⚠️ 集合 schema / 权限规则 / 索引一律在 pb_migrations 里定义（唯一真相源）。
 *    新增或修改字段 = 写迁移，不要改回本文件建集合（否则又变双真相源、重蹈漂移覆辙）。
 */
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8090";
const ADMIN_EMAIL = "admin@lemo.local";
const ADMIN_PASSWORD = "lemo-admin-2026";
const DEMO_EMAIL = "demo@lemo.local";
const DEMO_PASSWORD = "demo12345678";

// 迁移应建出的业务集合（仅用于存在性校验，schema 定义不在此；comments 为批次3①新增）
const REQUIRED_COLLECTIONS = [
  "owned_models", "virtual_collectibles", "collection_sets",
  "notifications", "posts", "build_sessions", "user_interactions", "comments",
  "follows", // 批次4：关注关系（schema 由迁移 1792441600 建，此处只校验存在性）
  "orgs", "ad_slots", // 批次5①：CMS 官方机构 + 广场广告位（迁移 1792528000）
  "post_views", // 批次5⑥：匿名浏览去重（迁移 1792528002）
];

// 批次5①：种子通知的 legacyId 清单（迁移 1792528003；收敛步按精确 id 匹配，
// 不用 ownerId="" 泛匹配——批次4 前的历史无主行也满足 ownerId=""，不可误认领）
const SEED_NOTIFICATION_IDS = ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8"];

/* ---------- HTTP 小工具 ---------- */

async function req(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${PB_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const textBody = await res.text();
  let data = null;
  try { data = textBody ? JSON.parse(textBody) : null; } catch { data = textBody; }
  return { ok: res.ok, status: res.status, data };
}

/* ---------- 主流程 ---------- */

async function main() {
  // 0) 健康检查（确认 serve 在跑）
  const health = await req("/api/health");
  if (!health.ok) {
    console.error(`✗ PocketBase 不可达（${PB_URL}）——请先启动：npm run pb:serve`);
    process.exit(1);
  }
  console.log("✓ PocketBase 在线");

  // 1) 超级管理员登录（创建演示账号需要）
  const auth = await req("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    body: { identity: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (!auth.ok) {
    console.error("✗ 超级管理员登录失败——请先执行：backend/pocketbase.exe superuser upsert admin@lemo.local lemo-admin-2026");
    console.error("  响应：", JSON.stringify(auth.data));
    process.exit(1);
  }
  const token = auth.data.token;
  console.log("✓ 超级管理员已登录");

  // 2) 校验业务集合已由迁移建出（缺失=迁移没应用，快速失败并指路）
  for (const name of REQUIRED_COLLECTIONS) {
    const chk = await req(`/api/collections/${name}`, { token });
    if (!chk.ok) {
      console.error(`✗ 集合 ${name} 不存在——迁移可能未应用；请检查 backend/pb_migrations/ 与 serve 启动日志（npm run pb:migrate 可手动应用）`);
      process.exit(1);
    }
  }
  console.log(`✓ ${REQUIRED_COLLECTIONS.length} 个业务集合齐备（由 pb_migrations 建出）`);

  // 3) 演示账号（幂等 upsert）：资料字段对应 mock u1「朱雀流」（src/lib/mock/users.ts）
  //    avatarStyle 存前端 CoverStyle（{gradient,emoji}）；handle 走偏唯一索引（非空唯一）
  const DEMO_PROFILE = {
    name: "朱雀流",
    handle: "suzaku",
    bio: "高达/拼装机甲玩家 · 堆积是暂时的，完成是永恒的",
    avatarStyle: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    verified: true,
  };
  const demoExists = await req(`/api/collections/users/records?filter=email%3D%22${encodeURIComponent(DEMO_EMAIL)}%22`, { token });
  const existing = demoExists.ok && demoExists.data?.items?.length > 0 ? demoExists.data.items[0] : null;
  let demoId = ""; // 收敛步用（批次5）
  if (existing) {
    // 已存在 → PATCH 资料字段收敛（补齐批次2 新增的 handle/avatarStyle/bio）
    const upd = await req(`/api/collections/users/records/${existing.id}`, {
      method: "PATCH",
      token,
      body: DEMO_PROFILE,
    });
    if (!upd.ok) {
      console.error("✗ 更新演示账号资料失败：", JSON.stringify(upd.data));
      process.exit(1);
    }
    demoId = existing.id;
    console.log(`· 演示账号 ${DEMO_EMAIL} 已存在，资料字段已更新（handle=${DEMO_PROFILE.handle}）`);
  } else {
    const demo = await req("/api/collections/users/records", {
      method: "POST",
      token,
      body: {
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
        passwordConfirm: DEMO_PASSWORD,
        ...DEMO_PROFILE,
      },
    });
    if (!demo.ok) {
      console.error("✗ 创建演示账号失败：", JSON.stringify(demo.data));
      process.exit(1);
    }
    demoId = demo.data?.id ?? "";
    console.log(`✓ 演示账号已创建：${DEMO_EMAIL} / ${DEMO_PASSWORD}（handle=${DEMO_PROFILE.handle}）`);
  }

  // 3.5) 种子内容归属收敛（批次5①，幂等：收敛后 filter 零命中即静默跳过）
  //      全新环境时序：serve 首启先跑迁移（此时 demo 尚不存在）→ 种子迁移把
  //      u1 归属暂存为 "u1"/""；本步在 demo 就绪后统一 PATCH 到真实 id。
  if (demoId) {
    // a. 种子帖 p1/p7（authorId 暂存 "u1"）→ demo；1792343521 同语义（存量已收敛过则零命中）
    const u1Posts = await req(
      `/api/collections/posts/records?filter=${encodeURIComponent('authorId="u1"')}&perPage=200`,
      { token },
    );
    const u1Items = u1Posts.ok ? (u1Posts.data?.items ?? []) : [];
    for (const item of u1Items) {
      const upd = await req(`/api/collections/posts/records/${item.id}`, {
        method: "PATCH", token, body: { authorId: demoId },
      });
      if (!upd.ok) console.error(`· 帖子 ${item.id} 归属收敛失败：`, JSON.stringify(upd.data));
    }
    if (u1Items.length > 0) console.log(`· 种子帖归属收敛：authorId "u1" → demo（${u1Items.length} 条）`);

    // b. 种子通知 n1-n8（ownerId 暂存 ""）→ demo；按 legacyId 精确匹配
    //    （不认领批次4 前的历史无主行——那些是旧演示数据，留库无害但不应可见）
    let fixed = 0;
    for (const nid of SEED_NOTIFICATION_IDS) {
      const found = await req(
        `/api/collections/notifications/records?filter=${encodeURIComponent(`legacyId="${nid}" && ownerId=""`)}&perPage=1`,
        { token },
      );
      const row = found.ok ? (found.data?.items ?? [])[0] : null;
      if (!row) continue;
      const upd = await req(`/api/collections/notifications/records/${row.id}`, {
        method: "PATCH", token, body: { ownerId: demoId },
      });
      if (upd.ok) fixed++;
      else console.error(`· 通知 ${nid} 归属收敛失败：`, JSON.stringify(upd.data));
    }
    if (fixed > 0) console.log(`· 种子通知归属收敛：ownerId "" → demo（${fixed} 条）`);
  }

  // 4) 验证演示账号可登录（前端 ensureSession 同款流程）
  const demoAuth = await req("/api/collections/users/auth-with-password", {
    method: "POST",
    body: { identity: DEMO_EMAIL, password: DEMO_PASSWORD },
  });
  if (!demoAuth.ok) {
    console.error("✗ 演示账号登录验证失败：", JSON.stringify(demoAuth.data));
    process.exit(1);
  }
  console.log(`✓ 演示账号登录验证通过（userId=${demoAuth.data.record.id})`);
  console.log("\n引导完成。schema 真相源在 backend/pb_migrations/；前端启动后将自动探测并切入远程模式。");
}

main().catch((err) => {
  console.error("✗ 引导异常：", err);
  process.exit(1);
});
