/**
 * ============================================================
 * PocketBase 客户端与会话管理（M2 后端接入 → Phase 2 真实账号体系）
 * ============================================================
 * - 单实例 SDK；通过 /api/health 自动探测远程可用性：
 *     可用 → 远程模式（用户数据走服务器）；
 *     不可用 → 调用方回落 mock / localStorage（弱网/离线不崩溃，§09.2）。
 * - Phase 2 真实认证（批次2）：
 *     • 客户端会话用 AsyncAuthStore 持久化 localStorage（刷新页面保持登录态）；
 *       服务端（RSC）用内存态、不持有用户会话——防 SSR 单例跨请求污染，
 *       且服务端只读公开数据（登录态相关一律走客户端组件）。
 *     • ensureSession：有有效会话直接复用；显式登出/真实账号会话失效 → null；
 *       首次访问（无身份选择）→ 演示账号自动登录兜底（无缝体验），
 *       用户可随时注册/登录切换为真实身份。
 *     • login/register/logout 供认证 UI；currentUserRecord 供 getCurrentUser 映射资料。
 * - 批次6①（邮箱验证注册门槛 + 生产门控）：
 *     • users.authRule="verified = true"（迁移 1792528007）→ 未验证用户登录被拒
 *       （403 可区分形状，探针实证）；register() 改为 create + requestVerification，
 *       **不再自动登录**，注册成功进入"待验证"态（login 页第三视图）；
 *     • isLocalBackend()：演示自动登录/演示登录入口只在本地后端开放——生产
 *       （公网后端）严禁静默登录 demo 账号，否则注册门槛形同虚设；
 *     • 服务端实例支持 LEMO_PB_SERVER_URL 运行时覆盖（容器内网地址；
 *       NEXT_PUBLIC_* 构建期内联 localhost 会让 RSC 永远回落 mock，批次5⑦遗留）。
 */
import { siteClients } from "./api/core/site-client";
import { sharedAccount, configuredRoutes } from "./api/core/site-routing";
import { timeoutSignal } from "@/lib/timeoutSignal";
import { releaseDevice } from "./devicePush";
import PocketBase, { BaseAuthStore, AsyncAuthStore, type RecordModel } from "pocketbase";
import { readWithRetry } from "./network";
import { apiConfig, domesticEdition, internationalEdition } from "./config";

let client: PocketBase | null = null;
let health = false;
let communityLogout: Promise<boolean> | undefined;

// 换号和退出都立即清理本机登录。国内签发端确认后，旧社区 Cookie 才会失效。
// 短时失败只重试一次，不把旧登录令牌存到离线队列。
async function endCommunitySession(token: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await fetch(apiConfig.pbUrl + "/api/lemo/international/account", {
        method: "POST", headers: { Authorization: token, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }), keepalive: true, redirect: "error",
        cache: "no-store", credentials: "omit", signal: timeoutSignal(3000),
      });
      if (result.ok) return true;
      if (result.status < 500) return false;
    } catch { /* 网络故障时仍须完成国内退出 */ }
  }
  return false;
}

/** 客户端会话持久化键（AsyncAuthStore 序列化到此 localStorage 键） */
const AUTH_STORE_KEY = "lemo.pb.auth";
/**
 * 身份选择标记：区分"从未选择"（首访可演示登录）与"显式登出 / 真实账号"。
 *   未设 → 首次访问，ensureSession 自动登录演示账号（无缝体验）
 *   "demo" → 当前为演示身份（允许继续自动重登演示）
 *   "user" → 真实账号（会话失效应重新登录，不静默降级为演示）
 *   "out"  → 已显式登出（尊重用户选择，不自动重登）
 */
const AUTH_CHOICE_KEY = "lemo.auth.choice";

export function isServer(): boolean {
  return typeof window === "undefined";
}

/**
 * 后端地址是否本机（127.0.0.1 / localhost / ::1）。批次6① 生产门控的唯一判据：
 *   demo 自动登录（ensureSession）与登录页"用演示账号登录"入口、页脚明文凭据
 *   只在本地后端开放；后端指向公网服务器时全部关闭（人人变朱雀流 = 注册门槛作废）。
 */
export function isLocalBackend(): boolean {
  if (sharedAccount) return false;
  try {
    const host = new URL(apiConfig.pbUrl).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return false; // 地址不可解析按非本地处理（保守：宁可少演示入口，不可生产漏 demo）
  }
}

/** 安全读 localStorage（SSR/隐私模式下抛错时返回 null） */
function lsGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 安全写 localStorage（写失败静默忽略，不影响主流程） */
function lsSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 忽略写失败 */
  }
}

/** SDK 单实例；客户端接 AsyncAuthStore（localStorage 持久化），服务端用默认内存态 */
export function pb(): PocketBase {
  if (sharedAccount) return siteClients().site;
  if (!client) {
    if (isServer()) {
      // 服务端：默认内存 authStore，不持久化用户会话（防 SSR 单例跨请求污染）。
      // LEMO_PB_SERVER_URL = 运行时可读的容器内网地址（compose 注入 http://pocketbase:8090），
      //   修 RSC 生产回落 mock：NEXT_PUBLIC_POCKETBASE_URL 构建期内联，容器内不可达 localhost。
      client = new PocketBase(process.env.LEMO_PB_SERVER_URL ?? apiConfig.pbUrl);
    } else {
      // 客户端：AsyncAuthStore 把会话序列化进 localStorage，刷新页面保持登录
      const store = new AsyncAuthStore({
        // save/clear 须返回 Promise<void>（AsyncSaveFunc/AsyncClearFunc 契约）；localStorage 本身同步，包成 async 即可
        save: async (serialized) => {
          if (internationalEdition) return;
          lsSet(AUTH_STORE_KEY, serialized);
        },
        clear: async () => {
          if (internationalEdition) return;
          try {
            window.localStorage.removeItem(AUTH_STORE_KEY);
          } catch {
            /* 忽略 */
          }
        },
        initial: internationalEdition ? undefined : lsGet(AUTH_STORE_KEY) ?? undefined,
      });
      client = new PocketBase(apiConfig.pbUrl, store);
      store.onChange((_token, record) => { void releaseDevice(record?.id); });
      if (domesticEdition) {
        let previous = store.token;
        store.onChange(token => {
          const old = previous;
          previous = token;
          if (!old || old === token) return;
          // 退出、直接换号和更换令牌都要回收旧登录签发的会话。只向国内站发送旧凭证。
          communityLogout = endCommunitySession(old);
        });
      }
      client.beforeSend = (url, options) => {
        if (!options.fetch && (options.method ?? "GET").toUpperCase() === "GET" &&
            url.includes("/api/collections/") && url.includes("/records")) {
          options.fetch = readWithRetry;
        }
        return { url, options };
      };
    }
  }
  return client;
}

/**
 * 文件直链派生专用实例（批次14：数据面/消费面分离）。
 * files.getURL 产出的 URL 是给浏览器 <img>/灯箱消费的，必须恒用「浏览器可达」
 * 地址 = NEXT_PUBLIC_POCKETBASE_URL（apiConfig.pbUrl，构建期内联，服务端/客户端
 * 同值）。RSC 数据拉取仍走 pb()（LEMO_PB_SERVER_URL 容器内网）——若用 pb() 派生，
 * 服务端渲染的 HTML 里直链全是 http://pocketbase:8090/…，浏览器解析不了容器主机名
 * → 图片全部 onError 回落预设渐变（生产论坛照片变「红色预设封面」的根因；
 * 本机 next dev 两侧地址同为 localhost 故永不复现，批次5⑦ 遗留至今）。
 * getURL 纯字符串拼接（无网络/无鉴权），独立内存实例即可，不与 pb() 共享会话。
 */
let publicClient: PocketBase | null = null;
export function toolPb(): PocketBase {
  return sharedAccount ? siteClients().tools : pb();
}
export function toolUserId(): string | null {
  if (!sharedAccount) return sessionUserId();
  const auth = toolPb().authStore;
  return auth.isValid ? auth.record?.id ?? null : null;
}
export function toolToken(): string | null {
  return sharedAccount ? toolUserId() && toolPb().authStore.token : persistedToken();
}
export function toolOwner(owner: string) {
  if (!sharedAccount) return owner;
  const id = toolUserId();
  if (!id || (owner !== sessionUserId() && owner !== id)) throw Error("当前账号已切换");
  return id;
}
let publicTools: PocketBase | undefined;
export function toolPublic() {
  if (!sharedAccount) return pbPublic();
  return publicTools ??= new PocketBase(configuredRoutes()!.pb.tools, new BaseAuthStore());
}
export function pbPublic(): PocketBase {
  if (sharedAccount) return publicClient ??= new PocketBase(configuredRoutes()!.pb.site, new BaseAuthStore());
  if (!publicClient) publicClient = new PocketBase(apiConfig.pbUrl);
  return publicClient;
}

/**
 * 探测远程可用性。只缓存"可达"结果；不可达时每次都重新探测
 * （localhost 拒连是毫秒级的），这样后端晚启动也能自动切入远程模式。
 * backend=mock 恒 false，backend=pocketbase 恒 true。
 */
export async function remoteAvailable(force = false): Promise<boolean> {
  if (sharedAccount) return !!configuredRoutes();
  if (apiConfig.backend === "mock") return false;
  if (apiConfig.backend === "pocketbase") return true;
  if (!force && health === true) return true;
  try {
    // 批次14：探测基址与数据面一致（pb().baseUrl——服务端=LEMO_PB_SERVER_URL 容器内网，
    // 客户端=构建期公网/本机地址）。「远程可用」的定义是数据拉取可达，探测打消费面地址
    // 在容器部署下靠公网 IP 回环可达纯属侥幸（hairpin NAT 被云商禁掉即 RSC 全落 mock）。
    // 2026-11-14 ISR 化：no-store 会把整条路由钉成动态（首页//build 慢核现渲染 0.3–0.5s
    // 的根因之一），改 60s fetch 缓存与 revalidate 窗口同寿命；客户端忽略该选项。
    const res = await fetch(`${pb().baseUrl}/api/health`, isServer()
      ? { next: { revalidate: 60 } }
      : { cache: "no-store", signal: timeoutSignal(6000) });
    health = res.ok;
  } catch {
    health = false;
  }
  if (!health && !isServer() && !isLocalBackend()) window.dispatchEvent(new Event("lemo:unreachable"));
  return health;
}

/**
 * 确保已登录；返回用户 ID 或 null。
 * - 已有有效会话（持久化的真实/演示账号）→ 直接返回其 ID；
 * - 服务端 → null（不自动登录，防 SSR 单例污染；服务端读走公开数据）；
 * - 显式登出（out）或真实账号会话失效（user）→ null（尊重选择 / 提示重登）；
 * - 首次访问（无选择）或演示续用 → 自动登录演示账号（无缝体验兜底）。
 */
export async function ensureSession(): Promise<string | null> {
  if (sharedAccount) { await siteClients().ready(); return sessionUserId(); }
  const p = pb();
  if (p.authStore.isValid) return (p.authStore.record?.id as string) ?? null;
  if (isServer() || internationalEdition) return null;
  const choice = lsGet(AUTH_CHOICE_KEY);
  if (choice === "out" || choice === "user") return null;
  if (!isLocalBackend()) return null; // 生产后端不做 demo 自动登录（批次6①门控）
  if (!apiConfig.demoPassword) return null; // R-01：生产构建不内联 demo 口令 → 不自动登录
  try {
    const auth = await p
      .collection("users")
      .authWithPassword(apiConfig.demoEmail, apiConfig.demoPassword);
    lsSet(AUTH_CHOICE_KEY, "demo");
    return auth.record.id;
  } catch {
    return null;
  }
}

/** 真实账号登录（identity=邮箱或用户名 handle，11-17 推广期 identityFields 双通道）；
 *  成功返回用户 ID，失败抛出（认证 UI 捕获展示错误文案） */
export async function login(identity: string, password: string): Promise<string> {
  if (sharedAccount) throw Error("请从原站登录");
  const auth = await pb().collection("users").authWithPassword(identity, password);
  if (!isServer()) lsSet(AUTH_CHOICE_KEY, "user");
  return auth.record.id;
}

/** 验证码成功后才持久化登录，离开表单时丢弃迟到的响应。 */
export async function loginByPhone(smsPhone: string, smsCode: string, acceptedRevision: string, signal: AbortSignal) {
  const p = pb();
  if (sharedAccount) throw Error("请从原站登录");
  const { token, record } = await p.send<{ token: string; record: RecordModel }>("/api/lemo/sms/phone-auth", {
    method: "POST", body: { smsPhone, smsCode, acceptedRevision }, signal, requestKey: null, cache: "no-store", redirect: "error",
  });
  if (signal.aborted) return;
  if (!token || !record?.id) throw new Error("登录失败");
  lsSet(AUTH_CHOICE_KEY, "user");
  p.authStore.save(token, record);
}

/** 未开启短信时仍允许通过原账号表单注册。 */
export async function register(input: {
  acceptedRevision: string;
  turnstileToken?: string;
  email?: string;
  password: string;
  handle: string;
  name?: string;
}): Promise<{ id: string }> {
  const p = pb();
  if (sharedAccount) throw Error("请从原站注册");
  const rec = await p.collection("users").create({
    email: input.email ?? "",
    password: input.password,
    passwordConfirm: input.password,
    handle: input.handle,
    name: input.name ?? "",
    turnstileToken: input.turnstileToken ?? "",
    ageBand: "pending", acceptedRevision: input.acceptedRevision,
  });
  if (!isServer()) lsSet(AUTH_CHOICE_KEY, "user");
  await p.collection("users").authWithPassword(input.email || input.handle, input.password);
  return { id: String(rec.id) };
}

/** 退出登录：清会话（AsyncAuthStore 同步清持久化）并置 out 标记（防 ensureSession 自动重登演示） */
export function logout(): Promise<boolean> | undefined {
  if (sharedAccount) return siteClients().logout();
  communityLogout = undefined;
  if (internationalEdition && !isServer()) {
    communityLogout = import("@/lib/edition/session").then(async ({ communitySubject, communityCall }) => {
      const owner = communitySubject();
      try {
        await communityCall(owner, "/v1/signout", {});
        return true;
      } catch { return false; }
      finally {
        if (!communitySubject() || owner === communitySubject()) window.dispatchEvent(new Event("lemo:community-expired"));
      }
    });
  }
  pb().authStore.clear();
  if (!isServer()) lsSet(AUTH_CHOICE_KEY, "out");
  return communityLogout;
}

/** 当前登录用户 ID（未登录/未初始化返回 null） */
export function sessionUserId(): string | null {
  if (sharedAccount) return pb().authStore.isValid ? pb().authStore.record?.id ?? null : null;
  return client && client.authStore.isValid ? (client.authStore.record?.id as string) ?? null : null;
}

/**
 * 同步读**持久化**会话里的用户 id（AsyncAuthStore 落盘在 AUTH_STORE_KEY）。
 * 与 sessionUserId() 的差别：那个要等 `pb()` 被调用过、store 已水合才有条目，
 * 页面首次挂载时恒为 null（本页 §「不要用 sessionUserId 做门控」那条老坑）。
 * 需要"两个页面拿到同一个身份"的场景必须走这里——发帖自动草稿按 uid 分键，
 * 发布页存进 A 键、草稿箱去读 B 键，草稿就会凭空"不存在"。
 */
export function persistedUserId(): string | null {
  if (internationalEdition || sharedAccount) return sessionUserId();
  if (isServer()) return null;
  try {
    const raw = lsGet(AUTH_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { record?: { id?: unknown } } | null;
    const id = parsed?.record?.id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

/**
 * 同步读持久化会话 token（11-23 摆位页实证：AsyncAuthStore 水合异步，首挂载 effect
 * 里 pb().authStore.token 尚空 → getOne/play-url 走游客 404；与 persistedUserId 同款
 * 教义：首帧就要身份的场景直读落盘值，不等 store 水合）。
 */
export function persistedToken(): string | null {
  if (sharedAccount) return sessionUserId() ? pb().authStore.token : null;
  if (internationalEdition) return client?.authStore.token || null;
  if (isServer()) return null;
  try {
    const raw = lsGet(AUTH_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: unknown } | null;
    const token = parsed?.token;
    return typeof token === "string" && token ? token : null;
  } catch {
    return null;
  }
}

/** 当前登录用户 handle（收藏集等按 handle 查询的数据匹配用） */
export function sessionHandle(): string | null {
  if (sharedAccount) return sessionUserId() ? pb().authStore.record?.handle ?? null : null;
  if (!client?.authStore.isValid) return null;
  const rec = client.authStore.record as { handle?: string } | undefined;
  return rec?.handle ?? null;
}

/** 当前登录用户完整记录（未登录返回 null）；供 getCurrentUser 映射资料字段 */
export function currentUserRecord(): Record<string, unknown> | null {
  if (sharedAccount) return sessionUserId() ? pb().authStore.record : null;
  if (!client?.authStore.isValid) return null;
  return (client.authStore.record as unknown as Record<string, unknown>) ?? null;
}

/**
 * 当前会话是否为演示账号（按 email 比对配置，鲁棒于 demo 的真实 PB id 因库而异）。
 * 用途：展柜 mock 种子内容（om1-om11 等示例藏品）只对演示身份显示，
 * 真实注册用户看到自己的服务器数据、不混入 demo 示例（见 cabinet.ts 的 base 合并）。
 */
export function isDemoSession(): boolean {
  if (!client?.authStore.isValid) return false;
  const rec = client.authStore.record as { email?: string } | undefined;
  return rec?.email === apiConfig.demoEmail;
}

// 分龄与监护请求仅作用于当前持久会话，切换账号后丢弃结果。
export type YouthItem = {
  ref: string;
  state: string;
  owner?: string;
  guardian?: string;
  max: number;
  cap: number;
  at?: number;
};
export type YouthView = {
  onboarding?: boolean;
  feed?: { title: string; text: string; category: string }[];
  version: string;
  band: string;
  required: boolean;
  state?: string;
  ref?: string;
  used?: number;
  cap?: number;
  reason?: string;
  seconds?: number;
  code?: string;
  items?: YouthItem[];
};

function currentYouthAccount(id: string) {
  return id === sessionUserId() && id === persistedUserId();
}
export async function youthRequest(id: string, action: string, data: Record<string, unknown> = {}) {
  if (!currentYouthAccount(id)) throw Error();
  const r = await toolPb().send<YouthView>("/api/lemo/youth", {
    method: "POST",
    requestKey: null,
    cache: "no-store",
    redirect: "error",
    body: { ...data, accountId: toolOwner(id), action },
  });
  if (!currentYouthAccount(id)) throw Error();
  return r;
}
