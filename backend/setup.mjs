/**
 * ============================================================
 * 乐模 LEMO —— PocketBase 初始化脚本（本地演示环境）
 * ============================================================
 * 前置：
 *   1. 已创建超级管理员（仅需一次，服务停止时执行）：
 *        ./pocketbase.exe superuser upsert admin@lemo.local lemo-admin-2026
 *   2. 服务已启动：
 *        ./pocketbase.exe serve --http=127.0.0.1:8090
 * 运行：node backend/setup.mjs
 *
 * 做什么（全部幂等，可重复执行）：
 *   - 创建 7 个业务集合（字段 + API 权限规则）：
 *       owned_models / virtual_collectibles / collection_sets /
 *       notifications / posts / build_sessions / user_interactions
 *     规则：读公开（list/view = ""），写需登录（create/update/delete
 *     要求 @request.auth.id 非空）—— 前端用演示账号自动登录。
 *     Phase 2 接真实多用户后，规则收紧为 ownerId = @request.auth.id。
 *   - 创建演示账号 demo@lemo.local / demo12345678（对应 mock 身份 u1 朱雀流）。
 *
 * 约定：每条业务记录带 legacyId 文本字段 = 前端使用的稳定 ID（客户端生成），
 * api.ts 读取时映射回 id；服务器自增 id 仅作内部主键。
 */
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8090";
const ADMIN_EMAIL = "admin@lemo.local";
const ADMIN_PASSWORD = "lemo-admin-2026";
const DEMO_EMAIL = "demo@lemo.local";
const DEMO_PASSWORD = "demo12345678";

/* ---------- 集合定义（PocketBase v0.40 fields 格式） ---------- */

const text = (name, required = false) => ({ type: "text", name, required });
const num = (name) => ({ type: "number", name });
const bool = (name) => ({ type: "bool", name });
const jsonField = (name) => ({ type: "json", name });
const select = (name, values) => ({
  type: "select",
  name,
  required: false,
  presentable: false,
  values,
  maxSelect: 1,
});

const COLLECTIONS = [
  {
    name: "owned_models",
    fields: [
      text("legacyId"), text("ownerId"), text("modelName", true), text("brand"),
      // v0.3.0 状态四值（收藏展示居首）；旧五值行由 pb_migrations/1792315527_* 迁移
      select("status", ["display", "reserved", "stash", "done"]),
      jsonField("cover"), text("addedAt"), num("boxes"), num("price"), num("progress"),
      text("note"), jsonField("buildLog"),
    ],
  },
  {
    name: "virtual_collectibles",
    fields: [
      text("legacyId"), text("ownerId"), text("modelName"), text("modelId"),
      select("mode", ["quick", "free"]), text("completedAt"), jsonField("cover"),
      jsonField("achievementIds"),
    ],
  },
  {
    name: "collection_sets",
    fields: [
      text("legacyId"), text("ownerId"), text("ownerHandle"), text("title"),
      text("subtitle"), jsonField("cover"), jsonField("blocks"), text("updatedAt"),
      bool("isPublic"),
    ],
  },
  {
    name: "notifications",
    fields: [
      text("legacyId"),
      select("kind", ["like", "favorite", "follow", "comment", "system"]),
      text("actorName"), jsonField("actorAvatar"), text("text"), text("time"),
      text("postId"),
    ],
  },
  {
    name: "posts",
    fields: [
      text("legacyId"), text("board"), select("kind", ["gallery", "text"]),
      text("title"), text("authorId"), text("authorName"), jsonField("authorAvatar"),
      text("time"), text("lastReplyTime"), num("likes"), num("views"),
      text("excerpt"), jsonField("covers"), jsonField("tags"), jsonField("comments"),
      bool("isAd"), select("adLabel", ["广告", "赞助"]), text("linkedModelId"),
      jsonField("linkedSetIds"), bool("featured"),
    ],
  },
  {
    name: "build_sessions",
    fields: [
      text("ownerId"), text("modelId"), num("stepIndex"), num("speed"),
      select("mode", ["quick", "free"]), jsonField("skippedStepIds"),
      // M5-B 按部位拼装：布局形态 + 步骤排列（旧行 null = linear，前端读取时回落）
      select("layout", ["linear", "byPart"]), jsonField("stepOrder"),
      text("completedAt"), text("updatedAt"),
    ],
  },
  {
    name: "user_interactions",
    fields: [text("ownerId"), select("kind", ["like", "fav"]), text("postId")],
  },
];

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
  // 0) 健康检查
  const health = await req("/api/health");
  if (!health.ok) {
    console.error(`✗ PocketBase 不可达（${PB_URL}）——请先启动：./pocketbase.exe serve`);
    process.exit(1);
  }
  console.log("✓ PocketBase 在线");

  // 1) 超级管理员登录
  const auth = await req("/api/collections/_superusers/auth-with-password", {
    method: "POST",
    body: { identity: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (!auth.ok) {
    console.error("✗ 超级管理员登录失败——请先执行：./pocketbase.exe superuser upsert admin@lemo.local lemo-admin-2026");
    console.error("  响应：", JSON.stringify(auth.data));
    process.exit(1);
  }
  const token = auth.data.token;
  console.log("✓ 超级管理员已登录");

  // 2) 幂等创建集合
  for (const c of COLLECTIONS) {
    const exists = await req(`/api/collections/${c.name}`, { token });
    if (exists.ok) {
      console.log(`· 集合 ${c.name} 已存在，跳过`);
      continue;
    }
    const created = await req("/api/collections", {
      method: "POST",
      token,
      body: {
        name: c.name,
        type: "base",
        fields: c.fields,
        indexes: [],
        // 读公开、写需登录（演示环境；Phase 2 收紧为按 ownerId 隔离）
        listRule: "",
        viewRule: "",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
      },
    });
    if (!created.ok) {
      console.error(`✗ 创建集合 ${c.name} 失败：`, JSON.stringify(created.data));
      process.exit(1);
    }
    console.log(`✓ 集合 ${c.name} 已创建（${c.fields.length} 字段）`);
  }

  // 3) 演示账号（幂等：存在则跳过）
  const demoExists = await req(`/api/collections/users/records?filter=email%3D%22${encodeURIComponent(DEMO_EMAIL)}%22`, { token });
  const already = demoExists.ok && demoExists.data?.items?.length > 0;
  if (already) {
    console.log(`· 演示账号 ${DEMO_EMAIL} 已存在，跳过`);
  } else {
    const demo = await req("/api/collections/users/records", {
      method: "POST",
      token,
      body: {
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
        passwordConfirm: DEMO_PASSWORD,
        name: "朱雀流",
        verified: true,
      },
    });
    if (!demo.ok) {
      console.error("✗ 创建演示账号失败：", JSON.stringify(demo.data));
      process.exit(1);
    }
    console.log(`✓ 演示账号已创建：${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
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
  console.log(`✓ 演示账号登录验证通过（userId=${demoAuth.data.record.id}）`);
  console.log("\n初始化完成。前端启动后将自动探测并切入远程模式（api.ts → remoteBoot）。");
}

main().catch((err) => {
  console.error("✗ 初始化异常：", err);
  process.exit(1);
});
