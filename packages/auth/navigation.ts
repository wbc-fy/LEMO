/** 固定目的地，不接收 URL 中的跳转地址、密码或票据。 */
export function accountDestination(path: string): string | undefined {
  if (path === "/login" || path === "/community") return "/community";
  if (path === "/verify" || path.startsWith("/verify/")) return "/me/settings";
  if (path === "/me/privacy" || path.startsWith("/me/privacy/")) return path;
}

export function communityPage(path: string) {
  // 草稿箱在工具站仅允许管理当前账号的本机记录，云端历史仍走个人信息申请。
  if (path === "/me/drafts") return false;
  return /^\/(posts|designers|messages)(\/|$)/.test(path) ||
    /^\/me\/(posts|follows|likes|drafts|shops)(\/|$)/.test(path);
}

export function toolSearch(key: string) {
  return key !== "notes" && key !== "users";
}
