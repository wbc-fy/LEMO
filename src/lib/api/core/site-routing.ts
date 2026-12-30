// 完整原站与国内工具站共用一个部署开关，旧 cn 实例不自动改变行为。
export const toolsOnly = process.env.NEXT_PUBLIC_LEMO_EDITION === "cn" &&
  process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";

/** 完整原站实例沿用两端 PB 的原接口。仅分派已知路径，不从请求内容推断身份。 */
export type Side = "site" | "tools";
export type SiteRoutes = Readonly<{ site: string; tools: string }>;

function origin(value?: string) {
  if (!value) throw Error("缺少站点地址");
  const url = new URL(value);
  if ((value !== url.origin && value !== url.origin + "/") ||
      !(url.protocol === "https:" || (url.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)))) {
    throw Error("站点地址无效");
  }
  return url.origin;
}

export function siteRoutes(enabled: boolean, site?: string, tools?: string): SiteRoutes | null {
  if (!enabled) return null;
  const routes = { site: origin(site), tools: origin(tools) };
  if (routes.site === routes.tools) throw Error("站点与工具服务必须隔离");
  return Object.freeze(routes);
}

const tools = new Set([
  "kits", "kit_prices", "kit_quote_reviews", "kit_requests", "kit_tag_audits", "kit_tag_proposals",
  "kit_tag_definitions", "kit_tag_decisions",
  "build_models", "build_sessions", "cabinet_stages", "collection_sets", "owned_albums",
  "owned_model_parts", "owned_models", "virtual_collectibles",
]);
const site = new Set([
  "posts", "comments", "comment_reactions", "follows", "user_blocks", "user_interactions",
  "mod_parts", "mod_part_kits", "mod_part_likes", "mod_part_favorites", "shops",
  "notifications", "private_messages", "user_prefs", "reports", "report_audit", "sensitive_words",
  "ad_slots", "announcements", "ops_snapshots", "agent_quotas", "org_claims", "orgs",
]);

// users 在站点用于作者资料，在国内用于账号与展柜归属。调用方须明确所用客户端。
export function collectionSide(name: string, users?: Side): Side {
  if (name === "users" && users) return users;
  if (tools.has(name)) return "tools";
  if (site.has(name)) return "site";
  throw Error("未指定集合归属");
}

const toolPaths = new Set([
  "account/close", "cabinet/album-lead", "cabinet/showcase", "cabinet/journal", "cabinet/stage", "kit-dealers", "kit-market",
  "kit-tags", "international/identity", "international/account", "sms/bind", "sms/phone-send", "sms/phone-auth",
  "sms/request-reset", "sms/reset", "sms/send", "sms/status", "youth", "privacy", "privacy/review",
]);
const sitePaths = new Set([
  "admin/community", "admin/honors", "admin/message-context", "agent/pet-tap", "author-posts",
  "comment-engagement", "copyright", "designer-honors", "designers/query", "growth", "job-retry",
  "messages/conversations", "messages/hide", "messages/read", "messages/send", "mod-events",
  "mod-magnitude", "mod-stats", "my-follows", "notifications/read", "patrol", "posts/view",
  "push/device", "safety", "safety/review", "self-flags", "set-user-flag", "user-flags", "users/query",
]);

function pathname(path: string) {
  const raw = path.split("?", 1)[0];
  if (!/^\/api\/[a-zA-Z0-9_./-]+$/.test(raw) || raw.includes("//") || /\/\.{1,2}(\/|$)/.test(raw) ||
      /[#\u0000-\u001f\\]/.test(path)) throw Error("无效的接口路径");
  return raw;
}

export function pbSide(path: string, side?: Side): Side {
  const key = pathname(path);
  const row = /^\/api\/collections\/([a-z_]+)\/records(?:\/[A-Za-z0-9_-]+)?$/.exec(key);
  if (row) return collectionSide(row[1], side);
  const file = /^\/api\/files\/([a-z_]+)\/[A-Za-z0-9_-]+\/[\w.-]+$/.exec(key);
  if (file) return collectionSide(file[1], side);
  if (key === "/api/files/token" || key.startsWith("/api/lemo/patrol/album/")) return "tools";
  if (/^\/api\/collections\/users\/(auth-with-password|auth-refresh|request-verification|request-password-reset|confirm-password-reset|confirm-verification)$/.test(key)) return "tools";
  if (key === "/api/realtime") return "site";
  if ((key === "/api/lemo/sms/status" || key === "/api/lemo/self-flags") && side) return side;
  if ((key === "/api/health" || key === "/api/lemo/international/identity") && side) return side;
  const endpoint = key.slice("/api/lemo/".length);
  if (key.startsWith("/api/lemo/")) {
    if (toolPaths.has(endpoint)) return "tools";
    if (sitePaths.has(endpoint) || /^profile-region\/[a-zA-Z0-9]+$/.test(endpoint)) return "site";
  }
  // 换票两端路径相同，必须独立发送，不能由 SDK 自动附带 Authorization。
  throw Error("未指定接口归属");
}

export function nextSide(path: string): Side {
  const key = pathname(path);
  if (/^\/api\/(cabinet\/photos|kit-previews|kit-releases|kit-tags|kit-titles|kits\/(similar|trends)|model-sync(\/admin)?|search\/(discover|kits))$/.test(key)) return "tools";
  if (/^\/api\/(mod-parts\/(upload-ticket|job-status|play-url)|admin\/automation|agent\/(chat|history|state)|push\/deliver)$/.test(key)) return "site";
  throw Error("未指定业务接口归属");
}

// 沿用原站 legacy 页面与开关。缺配置不得使用 apiConfig 的本机默认地址。
export const sharedAccount = !toolsOnly && process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT === "1";

export function configuredRoutes() {
  if (!sharedAccount) return null;
  if (process.env.NEXT_PUBLIC_LEMO_EDITION !== "legacy" ||
      process.env.NEXT_PUBLIC_LEMO_BACKEND !== "pocketbase") throw Error("原站实例配置无效");
  const pb = siteRoutes(true, process.env.NEXT_PUBLIC_POCKETBASE_URL, process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL)!;
  const web = siteRoutes(true, process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN, process.env.NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN)!;
  if (pb.site === web.tools || pb.tools === web.site ||
      (typeof window !== "undefined" && window.location.origin !== web.site)) throw Error("站点来源无效");
  return { pb, web };
}
