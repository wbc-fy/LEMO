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
 *        backend/pocketbase.exe superuser upsert admin@lemo.local <自生成强口令>
 *   3. 启动服务（自动应用 pb_migrations/ 建出全部业务集合并灌入 CMS 种子内容）：
 *        npm run pb:serve
 *   4. 运行本脚本创建演示账号：
 *        npm run pb:setup
 *
 * 做什么（全部幂等，可重复执行）：
 *   - 校验全部业务集合已由迁移建出（缺则报错，提示检查迁移）
 *   - 演示账号（**仅 LEMO_ALLOW_DEMO=1 的测试环境**）：创建/收敛 demo 账号；
 *       生产（LEMO_SECURITY_STRICT=1 或 LEMO_ALLOW_DEMO=0）不创建，并主动禁用既有 demo
 *       （封禁 + 改随机密码，保留历史内容归属，不删除行）。
 *   - 种子内容归属收敛（批次5）：全新环境 serve 首启时迁移先于演示账号执行，
 *       种子迁移 1792528003 查不到 demo → u1 相关归属暂存（posts.authorId="u1"、
 *       种子通知 ownerId=""）；本步在 demo 账号就绪后把它们 PATCH 到 demo 真实 id
 *   - 验证演示账号可登录（前端 ensureSession 同款流程）
 *   - 设置注入（批次6①，env 驱动）：meta.appURL（验证邮件 {APP_URL} 占位符的来源）
 *       + PB 原生自动备份 cron（backups.cron/cronMaxKeep）恒注入（有默认值）；
 *       SMTP 发信设置仅 SMTP_HOST env 齐备时注入（本机开发无 SMTP 零影响——
 *       验证邮件发不出时由超管在 /_/ 后台手动勾 verified 兜底，见 docs/DEPLOY.md）
 *   - 运营管理员标记（批次7，env 驱动，幂等）：ADMIN_USER_EMAIL 指定的站内账号打
 *       isAdmin 标记（/admin 中文运营后台准入身份，超管凭据不进浏览器）。未找到则提示
 *       先注册验证再重跑；失败不致命（可重跑，或由现有管理员在 /admin 用户管理面板指认）
 *
 * ⚠️ 集合 schema / 权限规则 / 索引一律在 pb_migrations 里定义（唯一真相源）。
 *    新增或修改字段 = 写迁移，不要改回本文件建集合（否则又变双真相源、重蹈漂移覆辙）。
 */
import { readFileSync, writeFileSync, chmodSync, chownSync } from "node:fs";
import { randomBytes } from "node:crypto";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8090";
// 批次6①：超管凭据支持 env 覆盖（生产部署必改强密码——compose 经
// SUPERUSER_EMAIL/PASSWORD 注入 entrypoint upsert，这里读同名 env 保持一致；
// 硬编码时代改密后 setup 登录必失败，演示账号引导整段瘫痪）
const ADMIN_EMAIL = process.env.SUPERUSER_EMAIL ?? "admin@lemo.local";
const ADMIN_PASSWORD = process.env.SUPERUSER_PASSWORD ?? "";
/** R-08：运营管理员默认绑定明确 users.id；email 仅作兼容回退且必须 verified。 */
const ADMIN_USER_ID = (process.env.ADMIN_USER_ID ?? "").trim();
const ADMIN_USER_EMAIL = (process.env.ADMIN_USER_EMAIL ?? "").trim();
if (!ADMIN_PASSWORD) {
  console.error("[setup] SUPERUSER_PASSWORD 缺失：拒绝用弱默认建超管。生产由 compose 注入 /opt/lemo/.env；本地运行 setup 前先 export SUPERUSER_PASSWORD=<自生成强口令>。");
  process.exit(1);
}
const STRICT = process.env.LEMO_SECURITY_STRICT === "1";
/** 未显式设置时：严格生产默认不建 demo；本地/测试默认保留（保持既有开发体验）。 */
const ALLOW_DEMO = process.env.LEMO_ALLOW_DEMO != null
  ? process.env.LEMO_ALLOW_DEMO === "1"
  : !STRICT;
const DEMO_EMAIL = "demo@lemo.local";
/** 只有允许 demo 的环境才需要口令；生产不会走到这里。 */
const DEMO_PASSWORD = process.env.LEMO_DEMO_PASSWORD || (ALLOW_DEMO ? "demo12345678" : "");
const RATE_LIMITS_ENABLED = process.env.LEMO_RATE_LIMITS_ENABLED != null
  ? process.env.LEMO_RATE_LIMITS_ENABLED === "1"
  : STRICT;
if (ALLOW_DEMO && STRICT) {
  console.error("[setup] 配置冲突：LEMO_SECURITY_STRICT=1 时不允许 LEMO_ALLOW_DEMO=1（生产禁止固定凭据 demo）。");
  process.exit(1);
}
if (STRICT && (!process.env.TURNSTILE_SECRET || process.env.TURNSTILE_SECRET.startsWith("<"))) {
  console.error("[setup] 严格模式要求 TURNSTILE_SECRET 已配置（fail-closed，拒绝启动引导）。");
  process.exit(1);
}
if (STRICT && process.env.LEMO_INTERNAL_ALLOW_OPEN === "1") {
  console.error("[setup] 严格模式禁止 LEMO_INTERNAL_ALLOW_OPEN=1。");
  process.exit(1);
}

// 迁移应建出的业务集合（仅用于存在性校验，schema 定义不在此；comments 为批次3①新增）
const REQUIRED_COLLECTIONS = [
  "owned_models", "virtual_collectibles", "collection_sets",
  "notifications", "posts", "build_sessions", "user_interactions", "comments",
  "follows", // 批次4：关注关系（schema 由迁移 1792441600 建，此处只校验存在性）
  "orgs", "ad_slots", // 批次5①：CMS 官方机构 + 广场广告位（迁移 1792528000）
  "post_views", // 批次5⑥：匿名浏览去重（迁移 1792528002）
  "reports", // 批次6③：内容举报（迁移 1792528005；处置走 /_/ 后台）
  "sensitive_words", // 批次6②：敏感词库（迁移 1792528006；钩子服务端直读，API 不开放）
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

/**
 * R-01：生产不创建固定凭据 demo；若历史库已有，主动禁用而不是删除行。
 * 保留 users 行 = 种子帖/评论/通知的归属仍然可读；封禁 + 随机密码 + 去掉认证徽章
 * 让固定口令立即失效。失败则让 setup 退出（entrypoint 在严格模式下 fail-closed）。
 */
async function disableDemoAccount(token) {
  const found = await req(
    `/api/collections/users/records?filter=email%3D%22${encodeURIComponent(DEMO_EMAIL)}%22&perPage=1`,
    { token },
  );
  if (!found.ok || !Array.isArray(found.data?.items)) {
    /* 查询失败不是“账号不存在”：不能把故障当作已清理。 */
    console.error("✗ 查询生产 demo 账号失败（拒绝把失败当不存在）:", JSON.stringify(found.data));
    process.exit(1);
  }
  const row = found.data.items[0] ?? null;
  if (!row) {
    console.log("· 生产未创建 demo 账号（LEMO_ALLOW_DEMO=0）");
    return;
  }
  /* 即使已封禁也强制轮换密码：否则管理员解封后固定口令会复活（第二轮复审）。
     不接受“只封禁不改密”的降级路径。 */
  const wasBanned = row.isBanned === true;
  const base = {
    isBanned: true,
    bannedUntil: "2099-01-01 00:00:00.000Z",
    verified: false,
    official: false,
  };
  const password = randomBytes(32).toString("hex");
  const upd = await req(`/api/collections/users/records/${row.id}`, {
    method: "PATCH", token, body: { ...base, password, passwordConfirm: password },
  });
  if (!upd.ok) {
    console.error("✗ 生产 demo 账号禁用/改密失败（拒绝继续）:", JSON.stringify(upd.data));
    process.exit(1);
  }
  console.log(
    wasBanned
      ? "· 生产 demo 已封禁；本次仍强制轮换固定口令（历史内容归属保留）"
      : "· 生产 demo 已封禁并改为随机密码（历史内容归属保留）",
  );
}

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
    console.error("✗ 超级管理员登录失败——请先执行：backend/pocketbase.exe superuser upsert admin@lemo.local <你的强口令>（与 SUPERUSER_PASSWORD env 同值）");
    console.error("  响应：", JSON.stringify(auth.data));
    process.exit(1);
  }
  const token = auth.data.token;
  const credentialFile = process.env.WORKER_PASSWORD_FILE;
  if (credentialFile) {
    let password;
    try { password = readFileSync(credentialFile, "utf8"); }
    catch (err) {
      if (err.code !== "ENOENT") throw err;
      password = randomBytes(48).toString("base64url");
      writeFileSync(credentialFile, password, { mode: 0o400, flag: "wx" });
    }
    if (password.length < 32) throw new Error("worker 凭据文件不完整");
    if (process.platform === "linux" && process.getuid() === 0) {
      chownSync(credentialFile, 0, 1000);
      chmodSync(credentialFile, 0o440);
    }
    const base = "/api/collections/processing_workers";
    const email = "processor@lemo.local";
    const list = await req(base + "/records?perPage=1&filter=" + encodeURIComponent(`email="${email}"`), { token });
    if (!list.ok) throw new Error("读取 worker 身份失败");
    const id = list.data.items[0]?.id;
    const login = id && await req(base + "/auth-with-password", { method: "POST", body: { identity: email, password } });
    if (!login || !login.ok) {
      const saved = await req(base + "/records" + (id ? "/" + id : ""), { method: id ? "PATCH" : "POST", token,
        body: { email, password, passwordConfirm: password } });
      if (!saved.ok) throw new Error("配置 worker 身份失败");
    }
  }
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

  // 3) 演示账号（仅测试环境；生产走 else 主动禁用既有 demo）
  if (ALLOW_DEMO) {
  //    幂等 upsert：资料字段对应 mock u1「朱雀流」（src/lib/mock/users.ts）
  //    avatarStyle 存前端 CoverStyle（{gradient,emoji}）；handle 走偏唯一索引（非空唯一）
  const DEMO_PROFILE = {
    name: "朱雀流",
    handle: "suzaku",
    bio: "高达/拼装机甲玩家 · 堆积是暂时的，完成是永恒的",
    avatarStyle: { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" },
    verified: true, // 邮箱验证位（批次6① authRule=verified=true 后 demo 必须已验证才能登录）
    official: true, // 官方认证徽章（批次6①与 verified 解耦；迁移 1792528008 建字段）
  };
  const demoExists = await req(`/api/collections/users/records?filter=email%3D%22${encodeURIComponent(DEMO_EMAIL)}%22`, { token });
  const existing = demoExists.ok && demoExists.data?.items?.length > 0 ? demoExists.data.items[0] : null;
  let demoId = ""; // 收敛步用（批次5）
  if (existing) {
    // 已存在 → PATCH 资料字段收敛（补齐批次2 新增的 handle/avatarStyle/bio）
    const upd = await req(`/api/collections/users/records/${existing.id}`, {
      method: "PATCH",
      token,
      body: {
        ...DEMO_PROFILE,
        /* 测试环境允许用 LEMO_DEMO_PASSWORD 轮换演示口令；生产不会进入本分支。 */
        ...(DEMO_PASSWORD ? { password: DEMO_PASSWORD, passwordConfirm: DEMO_PASSWORD } : {}),
      },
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
    console.log(`✓ 演示账号已创建：${DEMO_EMAIL}（handle=${DEMO_PROFILE.handle}；口令不落日志）`);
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
  } else {
    await disableDemoAccount(token);
  }

  // 5) 设置注入（批次6①，env 驱动，幂等）
  //    ⚠️ PATCH /api/settings 是 **merge 语义**（2026-10 本机实证：只发变更小节，
  //    未发小节原样保留）——绝不回发 GET 结果全量：GET 对 smtp.password 脱敏
  //    （types.d.ts Settings.marshalJSON 注释），回发会把已存密码清空。
  const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
  // PB 容器时区为 UTC：6 19 UTC = 北京时间次日 03:06（夜间资源窗口，错开 03:17 的日清理）。
  const BACKUP_CRON = process.env.BACKUP_CRON ?? "6 19 * * *";
  const BACKUP_MAX_KEEP = Number(process.env.BACKUP_MAX_KEEP ?? 7);
  const settingsPatch = {
    // 验证邮件模板 {APP_URL} 占位符发信时解析自此（迁移 1792528007 的 /verify 链接）
    meta: { appURL: APP_URL },
    // PB 原生自动备份（pb_data/backups/，零钩子代码；宿主机异机备份另见 DEPLOY.md）
    backups: { cron: BACKUP_CRON, cronMaxKeep: BACKUP_MAX_KEEP },
  };
  /* R-06：限流默认随严格模式开启；直接写 PB settings.rateLimits（浏览器直连 PB 也生效）。
     规则是 per-IP + audience 的粗粒度闸门，业务级配额仍由 hooks/Next 路由分别负责。 */
  if (RATE_LIMITS_ENABLED) {
    const num = (key, fallback) => {
      const raw = process.env[key];
      const n = raw === undefined || raw === "" ? NaN : Number(raw);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
    };
    settingsPatch.rateLimits = {
      enabled: true,
      rules: [
        /* 只限游客登录；auth-refresh 是已认证请求，不能被内部共享 IP 的
           Next→PB 刷新（play-url/upload/AI）误伤。第二轮复审实测 @guest 生效。 */
        { label: "*:auth", audience: "@guest", duration: 60, maxRequests: num("LEMO_RATE_AUTH_PER_MIN", 10) },
        { label: "*:create", audience: "", duration: 60, maxRequests: num("LEMO_RATE_CREATE_PER_MIN", 600) },
        { label: "/api/", audience: "", duration: 60, maxRequests: num("LEMO_RATE_API_PER_MIN", 3000) },
      ],
      excludedIPs: [],
    };
  } else if (STRICT) {
    console.error("✗ 严格模式要求 LEMO_RATE_LIMITS_ENABLED=1（或未显式禁用）；拒绝启动引导。");
    process.exit(1);
  }
  const SMTP_HOST = process.env.SMTP_HOST ?? "";
  if (SMTP_HOST) {
    if (!process.env.SMTP_PASSWORD) {
      console.error("⚠️ 设置了 SMTP_HOST 但缺 SMTP_PASSWORD——SMTP 段跳过注入（防 merge 空密码覆盖已存密码）");
    } else {
      settingsPatch.smtp = {
        enabled: true,
        host: SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 465), // QQ 邮箱 SSL 默认 465
        username: process.env.SMTP_USERNAME ?? "",
        password: process.env.SMTP_PASSWORD,
        authMethod: process.env.SMTP_AUTH_METHOD ?? "PLAIN",
        tls: (process.env.SMTP_TLS ?? "true") !== "false",
      };
      if (process.env.MAIL_SENDER_ADDRESS) {
        // 发件人展示信息在 meta 段（SMTPConfig 里没有 sender 字段，types.d.ts 查证）
        settingsPatch.meta.senderAddress = process.env.MAIL_SENDER_ADDRESS;
        settingsPatch.meta.senderName = process.env.MAIL_SENDER_NAME ?? "乐模 LEMO";
      }
    }
  } else {
    console.log("· 未设置 SMTP_HOST → 跳过发信设置注入（本机无 SMTP：注册后验证邮件发不出，超管在 /_/ 手动勾 verified；生产配置见 docs/DEPLOY.md）");
  }
  // 阶段2 反代：真实客户端 IP 的依据头（env 驱动，留空 = 不注入本小节，本机零影响）
  // ⚠️ PB 0.40 的 settings.trustedProxy 形状是 { headers: string[], useLeftmostIP: bool }，
  //   不是早期版本的 CIDR 白名单字符串（backend/pb_data/types.d.ts:14046 查证）。
  // useLeftmostIP 固定 false：Caddy 在 X-Forwarded-For 末尾追加它看到的对端地址，
  //   最右端才是真实访客；最左端是客户端可自填的，信它 = 匿名浏览去重键可被伪造。
  const TRUSTED_PROXY_HEADERS = (process.env.TRUSTED_PROXY_HEADERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (TRUSTED_PROXY_HEADERS.length > 0) {
    settingsPatch.trustedProxy = { headers: TRUSTED_PROXY_HEADERS, useLeftmostIP: false };
  } else {
    console.log("· 未设置 TRUSTED_PROXY_HEADERS → 跳过 trustedProxy 注入（站点在反代后面时，匿名浏览量会全员折叠成反代 IP）");
  }
  // 阶段2 日志留存：PB 0.40 的 logs 是常开落 auxiliary.db，留存期只由 maxDays 决定
  //（默认多为 7 天，远达不到《网络安全法》21 条要求的"不少于六个月"）。
  // ⚠️ 必须先 GET 读回当前 logs 小节再按字段合并：settings PATCH 的合并粒度是"小节级"还是
  //   "字段级"没有实测证据，若整小节替换，只发 maxDays 会把 minLevel/maxDataSize/logIP 归零，
  //   而 logIP=false 等于日志里没有来源地址——留再久也不顶用。
  //   同 §八.19 纪律：这里只取 data.logs，绝不把 GET 回显的 smtp（password 已脱敏）回发。
  const LOGS_MAX_DAYS = Number(process.env.LOGS_MAX_DAYS ?? 0);
  if (LOGS_MAX_DAYS > 0 || process.env.LEMO_SECURITY_STRICT === "1") {
    let currentLogs = {};
    const cur = await req("/api/settings", { token });
    if (cur.ok && cur.data?.logs) currentLogs = cur.data.logs;
    else console.log("· 读取现有 logs 小节失败，按字段最小集注入（minLevel/maxDataSize 将取服务端默认）");
    settingsPatch.logs = { ...currentLogs, maxDays: process.env.LEMO_SECURITY_STRICT === "1" ? Math.max(185, Number.isSafeInteger(LOGS_MAX_DAYS) ? LOGS_MAX_DAYS : 0) : LOGS_MAX_DAYS, logIP: true, logAuthId: true };
  } else {
    console.log("· 未设置 LOGS_MAX_DAYS → 跳过日志留存注入（服务端默认保留期远短于六个月，生产建议设 185）");
  }
  const setRes = await req("/api/settings", { method: "PATCH", token, body: settingsPatch });
  if (!setRes.ok) {
    console.error("✗ 设置注入失败：", JSON.stringify(setRes.data));
    process.exit(1);
  }
  console.log(
    `✓ 设置注入：appURL=${APP_URL} · 自动备份 cron="${BACKUP_CRON}"（保留 ${BACKUP_MAX_KEEP} 份）` +
      `${settingsPatch.smtp ? " · SMTP 已配置" : ""}${settingsPatch.trustedProxy ? ` · trustedProxy=${settingsPatch.trustedProxy.headers.join("|")}(取最右端)` : ""}` +
      `${settingsPatch.logs ? ` · 日志留存 ${settingsPatch.logs.maxDays}天(logIP=${settingsPatch.logs.logIP})` : ""}` +
      `${settingsPatch.rateLimits ? " · PB 限流已开启" : ""}`,
  );

  // 6) 运营管理员标记（批次7，env 驱动，幂等；/admin 中文运营后台的准入身份）
  //    管理员 = 站内普通账号打 isAdmin 标记（超管凭据不进浏览器）。用超管 token
  //    PATCH，经 guard.pb.js 超管豁免分支放行。只标记 email，绝不涉及操作员密码。
  let adminRow = null;
  let adminLabel = "";
  if (ADMIN_USER_ID) {
    if (!/^[a-zA-Z0-9]{15}$/.test(ADMIN_USER_ID)) {
      console.error("✗ ADMIN_USER_ID 不是合法的 15 位 PocketBase id；拒绝按邮箱回退自动提权。");
      if (STRICT) process.exit(1);
    } else {
      const found = await req(`/api/collections/users/records/${encodeURIComponent(ADMIN_USER_ID)}`, { token });
      const notFound = found.status === 404;
      const queryFailed = !notFound && (!found.ok || !found.data || typeof found.data !== "object");
      adminRow = notFound || queryFailed ? null : found.data;
      adminLabel = `id=${ADMIN_USER_ID}`;
      if (queryFailed) {
        console.error(`✗ 查询 ADMIN_USER_ID=${ADMIN_USER_ID} 失败（不能当作“用户不存在”继续）:`, JSON.stringify(found.data));
        if (STRICT) process.exit(1);
      } else if (!adminRow) {
        console.log(`⚠️ ADMIN_USER_ID=${ADMIN_USER_ID} 未找到——请核对用户 id 后重跑（本步幂等）。`);
        if (STRICT) process.exit(1);
      }
    }
  } else if (ADMIN_USER_EMAIL) {
    const found = await req(
      `/api/collections/users/records?filter=${encodeURIComponent(`email="${ADMIN_USER_EMAIL}"`)}&perPage=1`,
      { token },
    );
    if (!found.ok || !Array.isArray(found.data?.items)) {
      console.error(`✗ 查询 ADMIN_USER_EMAIL=${ADMIN_USER_EMAIL} 失败:`, JSON.stringify(found.data));
      if (STRICT) process.exit(1);
    }
    const row = found.ok ? (found.data?.items ?? [])[0] : null;
    adminLabel = `email=${ADMIN_USER_EMAIL}`;
    if (!row) {
      console.log(`⚠️ ADMIN_USER_EMAIL=${ADMIN_USER_EMAIL} 未找到——请先注册并完成验证，再重跑 npm run pb:setup。`);
      if (STRICT) process.exit(1);
    } else if (row.verified !== true) {
      /* R-08：邮箱未验证不允许自动提权（防抢注管理员邮箱）。 */
      console.error(`✗ ${ADMIN_USER_EMAIL} 尚未 verified——拒绝自动提权；请先完成邮箱验证或改用 ADMIN_USER_ID。`);
      if (STRICT) process.exit(1);
    } else {
      adminRow = row;
    }
  }
  if (!adminRow) {
    if (!ADMIN_USER_ID && !ADMIN_USER_EMAIL) {
      console.log("· 未设置 ADMIN_USER_ID/ADMIN_USER_EMAIL → 跳过运营管理员标记（/admin 将无人可进；配置见 docs/DEPLOY.md §8.5）");
    }
  } else if (adminRow.isBanned === true) {
    console.error(`✗ 运营管理员 ${adminLabel} 当前处于封禁状态，拒绝提权。`);
    if (STRICT) process.exit(1);
  } else if (adminRow.isAdmin === true) {
    console.log(`· 运营管理员 ${adminLabel} 已标记（isAdmin=true，跳过）`);
  } else {
    const upd = await req(`/api/collections/users/records/${adminRow.id}`, {
      method: "PATCH", token, body: { isAdmin: true },
    });
    if (upd.ok) console.log(`✓ 运营管理员已标记：${adminLabel}（isAdmin=true）`);
    else {
      console.error("· 运营管理员标记失败：", JSON.stringify(upd.data));
      if (STRICT) process.exit(1);
    }
  }

  console.log("\n引导完成。schema 真相源在 backend/pb_migrations/；前端启动后将自动探测并切入远程模式。");
}

main().catch((err) => {
  console.error("✗ 引导异常：", err);
  process.exit(1);
});
