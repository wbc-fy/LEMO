/** 移动底栏与桌面顶栏使用同一套路由归属。 */
export function isNavSection(pathname:string,href:string) {
  const root = pathname.split("/")[1];
  if (root==="about" || root==="help") return href==="/me";
  if (root==="kits") return href==="/mod-parts";
  if (root==="posts") return href==="/";
  return pathname===href || (href!=="/" && pathname.startsWith(href+"/"));
}
