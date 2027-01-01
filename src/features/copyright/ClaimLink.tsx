import Link from "next/link";
import { siteKit, siteLink } from "@lemo/cabinet/links";
import { configuredRoutes } from "@/lib/api/core/site-routing";

export default function ClaimLink({ kind, target, owner = "" }: { kind: string; target: string; owner?: string }) {
  // 证据留在原库。只有确认来源后才能转换为投诉表单所需的库内编号。
  const kit = kind === "kits";
  const local = kit && siteKit(target);
  const routes = kit ? configuredRoutes() : null;
  if (local && (!routes || !siteLink(target))) return null;
  const path = "/copyright?" + new URLSearchParams({ kind, target:local ? target.slice(4) : target, owner });
  if (routes && !local)
    return <a className="lm-product-link" referrerPolicy="no-referrer" href={routes.web.tools + path}>版权投诉</a>;
  return <Link className="lm-product-link" href={path}>版权投诉</Link>;
}
