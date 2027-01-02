import { siteKit, siteLink } from "@lemo/cabinet/links";
import { configuredRoutes } from "../api/core/site-routing";

export function similarSource(id: string, request: Request) {
  const authorized = request.headers.has("authorization");
  if (siteKit(id) && !authorized) return "denied";
  if (configuredRoutes() && authorized) return "catalog";
  return siteKit(id) ? "denied" : "public";
}

// 原站负责封面清单、下架与签名。只重定向公开文件名，不传查询参数或用户凭据。
export function coverRedirect(request: Request, file: string) {
  const routes = configuredRoutes();
  if (!routes) return;
  if (request.headers.has("authorization") ||
      !/^[a-z0-9]{15}-[a-f0-9]{20}(?:\.(?:jpg|png|webp)|-thumb\.webp)$/.test(file))
    return new Response(null, { status:404 });
  return new Response(null, { status:302, headers:{
    Location:routes.web.tools + "/api/kit-covers/" + file,
    "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer",
  } });
}

// 证据留在原库。只有确认来源后才能转换为投诉表单所需的库内编号。
export function claimDestination(kind: string, target: string, owner: string) {
  const kit = kind === "kits";
  const local = kit && siteKit(target);
  const routes = kit ? configuredRoutes() : null;
  if (local && (!routes || !siteLink(target))) return;
  const path = "/copyright?" + new URLSearchParams({ kind, target:local ? target.slice(4) : target, owner });
  return routes && !local ? { external: true, href: routes.web.tools + path } : { external: false, href: path };
}
