/** 只解释构建参数。权限、票据与来源仍由各端核验，错误配置不能降级为单站登录。 */
export function accountMode(edition?: string, shared?: string, backend?: string) {
  if (shared !== "1") return "standalone";
  if (edition === "cn") return "tools";
  if (edition === "legacy" && backend === "pocketbase") return "paired";
  return "invalid";
}
