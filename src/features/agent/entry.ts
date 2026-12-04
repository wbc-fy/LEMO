import { storageKeys } from "@/lib/config";

/** 会带对象 id 的页面：第二段路径即资源 id（服务端仍会按 id 重查并受行级权限约束） */
const RESOURCE_ROUTES = new Set(["/build", "/mod-parts"]);

export type EntryContext = { page: string; modelId?: string };

/**
 * 读取进入 /agent 前记下的入口页（路线图 D1）。
 *
 * /agent 是独立全屏路由，进来后已经拿不到「从哪来」，所以由桌宠在跳转前写一次
 * sessionStorage。这里只输出「白名单内的顶层路由 + 可能的资源 id」，不传任何文案；
 * 服务端会再校验一遍页面白名单，并按 id 重新查名字。
 *
 * sessionStorage 被禁用（隐私模式）时静默退化为无上下文，不影响对话。
 */
export function readEntryContext(): EntryContext | undefined {
  let raw = "";
  try {
    raw = window.sessionStorage.getItem(storageKeys.agentEntry) ?? "";
  } catch {
    return undefined;
  }
  if (!raw.startsWith("/")) return undefined;
  const parts = raw.split(/[?#]/)[0].split("/").filter(Boolean);
  const page = parts.length === 0 ? "/" : "/" + parts[0];
  if (RESOURCE_ROUTES.has(page) && parts[1] && /^[a-zA-Z0-9]{15}$/.test(parts[1])) {
    return { page, modelId: parts[1] };
  }
  return { page };
}
