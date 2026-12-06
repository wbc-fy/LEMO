/**
 * 页面级路由的 PB 边界（复审 P1）。
 *
 * page.route 先于 context.route 执行；页面级 handler 若用宽泛通配 + continue，
 * 请求会绕过共享网络守卫。这里统一：
 *   - 只匹配本轮临时 PB 的确切 origin + path；
 *   - 普通放行走 route.fallback()（交给 context 级共享守卫继续判断）；
 *   - 需要读真实响应时先校验 origin，且 maxRedirects:0，拒绝任何重定向（含外部）。
 */
import type { Route } from "@playwright/test";

export const PB_ORIGIN = new URL(process.env.E2E_PB_URL ?? "http://127.0.0.1:18090").origin;

/** page.route 的 URL predicate：只命中本轮 PB 的确切 origin + 路径。 */
export function pbRouteMatcher(pathname: string) {
  return (url: URL) => url.origin === PB_ORIGIN && url.pathname === pathname;
}

/** 页面级 fetch：拒绝非本轮 PB origin 与任何重定向。 */
export async function fetchFromPb(route: Route) {
  const url = new URL(route.request().url());
  if (url.origin !== PB_ORIGIN) {
    throw new Error("页面级故障注入拒绝非本轮 PB origin 的请求");
  }
  const response = await route.fetch({ maxRedirects: 0 });
  if (response.status() >= 300 && response.status() < 400) {
    throw new Error(`页面级故障注入拒绝跟随重定向（HTTP ${response.status()}）`);
  }
  return response;
}
