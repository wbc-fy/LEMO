/**
 * 账号域（指南 31 登录注册 / 指南 32 邮箱验证）的纯函数与文案表。
 * 与页面分开：跳转安全、错误映射、验证态判定、状态文案都可单测，
 * 页面只负责渲染与调用 SDK（tests/lib/auth-flow.test.ts）。
 */

/** 登录/注册成功后的回跳：只收本站相对路径（防开放重定向）。
 *  空 / 绝对地址 / 带协议 / 协议相对 / 反斜杠 → 回落 /me。
 *
 *  ⚠️ 只做字符串前缀判断是不够的（V3.1.1 实证）：WHATWG URL 里反斜杠等价于
 *  斜杠、制表符会被丢弃，`/\evil.com`、`/\t/evil.com` 都能通过 startsWith("/")
 *  且不含 ":"，但 `new URL(path, origin)` 的 origin 会变成 evil.com；而
 *  Next 15 App Router 对跨源 href 走 handleExternalUrl → location.assign，
 *  等于登录成功后把用户硬跳去外站。故这里**以同源解析收口**，前缀检查只当快速否决。 */
const SAFE_ORIGIN = "http://lemo.invalid";

export function safeReturnPath(search: string, fallback = "/me"): string {
  const raw = new URLSearchParams(search).get("returnTo") ?? "";
  const path = raw.trim();
  if (!path.startsWith("/")) return fallback;
  if (path.startsWith("//")) return fallback;
  if (path.includes("\\")) return fallback;
  let url: URL;
  try {
    url = new URL(path, SAFE_ORIGIN);
  } catch {
    return fallback;
  }
  // 反斜杠 / 制表符 / 换行被规范化成 "//host" 时 origin 会变，这里兜住
  if (url.origin !== SAFE_ORIGIN) return fallback;
  if (!url.pathname.startsWith("/")) return fallback;
  // ⚠️ 二次审查补洞：origin 相同 ≠ 返回值安全。路径里的点段会在解析时被折叠，
  //   `/a/..//example.com`、`/.//example.com`、`/%2e//example.com` 归一化后
  //   pathname 都是 `//example.com`——原样返回后**再解析一次**就是协议相对地址。
  //   故返回值本身必须是单斜杠开头的站内路径。
  if (url.pathname.startsWith("//")) return fallback;
  return url.pathname + url.search + url.hash;
}

/** 服务端认证错误 → 用户可读中文。
 *  400 凭证错走调用方 fallback；403 = authRule 拒绝（推广期仅封禁子句）；
 *  字段级错误（handle/email 冲突）优先于状态码。 */
export function authErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    status?: number;
    message?: string;
    response?: { data?: Record<string, { message?: string }> };
  };
  const data = e?.response?.data;
  if (data?.handle) return "该用户名已被占用，换一个试试";
  if (data?.email) return "该邮箱已被注册，可直接登录";
  if (e?.message && /人机验证|短信|手机号|隐私政策/.test(e.message)) return e.message;
  if (e?.status === 403) return "登录被拒绝：账号已被封禁。若认为有误，请联系管理员";
  if (e?.status === 400) return fallback;
  return e?.message || "操作失败，请稍后重试";
}

/* ---------- 邮箱验证状态（指南 32） ---------- */

export type VerifyOutcome = "ok" | "expired" | "invalid" | "network";
export type VerifyState = "checking" | "ok" | "expired" | "invalid" | "network";

/**
 * 验证链接的落态判定（纯函数）：
 * - 无 token → invalid（链接被截断/手输漏参数）
 * - 服务端 404/400/「invalid」「expired」→ expired（PB 的确认链接一次性，重复打开即此态）
 * - 其它非空错误（网络/5xx）→ network（可重试，不冒充"已过期"）
 * - 成功 → ok
 */
export function resolveVerifyOutcome(err: unknown): VerifyOutcome {
  const e = err as { status?: number; message?: string; response?: { message?: string } } | null;
  const msg = `${e?.message ?? ""} ${e?.response?.message ?? ""}`.toLowerCase();
  const status = e?.status;
  if (status === 400 || status === 404) return "expired";
  if (msg.includes("expired") || msg.includes("invalid") || msg.includes("token")) return "expired";
  if (typeof status === "number" && status >= 500) return "network";
  return status === 0 || status === undefined ? "network" : "expired";
}

export function verifyStateFor(hasToken: boolean, outcome?: VerifyOutcome): VerifyState {
  if (!hasToken) return "invalid";
  return outcome ?? "checking";
}

export interface VerifyCopy {
  title: string;
  desc: string;
  /** 主 CTA 文案（无则只显示次按钮） */
  primary?: string;
  /** 主 CTA 目标（站内路由） */
  primaryHref?: string;
  /** 次按钮文案 */
  secondary: string;
  secondaryHref: string;
  /** 是否展示「重发验证邮件」（仅过期/无效且后端支持时） */
  canResend: boolean;
  /** 是否展示「重试」（网络失败） */
  canRetry: boolean;
}

/** 四种落态的文案（指南 32：确认中不显示成功；已用链接给清楚解释；不泄露 token） */
export function verifyCopy(state: VerifyState): VerifyCopy {
  switch (state) {
    case "checking":
      return {
        title: "正在确认你的邮箱",
        desc: "请稍候，不要关闭页面。",
        secondary: "返回首页",
        secondaryHref: "/",
        canResend: false,
        canRetry: false,
      };
    case "ok":
      return {
        title: "验证成功",
        desc: "你的邮箱已完成验证。",
        primary: "返回个人中心",
        primaryHref: "/me",
        secondary: "返回首页",
        secondaryHref: "/",
        canResend: false,
        canRetry: false,
      };
    case "expired":
      return {
        title: "链接已失效",
        desc: "验证链接是一次性的，可能已被使用或超过有效期。可重新发送验证邮件后再点一次。",
        secondary: "返回首页",
        secondaryHref: "/",
        canResend: true,
        canRetry: false,
      };
    case "invalid":
      return {
        title: "链接不完整",
        desc: "这封验证邮件的链接缺少必要参数，可能被邮件客户端截断。请重新发送验证邮件。",
        secondary: "返回首页",
        secondaryHref: "/",
        canResend: true,
        canRetry: false,
      };
    case "network":
      return {
        title: "暂时无法确认",
        desc: "网络或邮件服务暂时不可用，验证没有完成。可以稍后重试。",
        secondary: "返回首页",
        secondaryHref: "/",
        canResend: false,
        canRetry: true,
      };
  }
}
