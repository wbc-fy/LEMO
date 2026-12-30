import { pb, persistedToken, persistedUserId, sessionUserId } from "@/lib/pocketbase";
import { createAccountAccess, SessionEnded, type Access } from "@lemo/auth/access";
export { SessionEnded, type Access };

export const { checkOwner, accountAction } = createAccountAccess({
  sessionUserId: () => sessionUserId(), persistedUserId: () => persistedUserId(),
  persistedToken: () => persistedToken(), token: () => pb().authStore.token,
  send: (path, options) => pb().send(path, options),
});

// 两端配置必须与固定站点一致。回环地址只允许本机双站验证。
function destination() {
  const target = process.env.NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN;
  if (target === "https://lemo67.net" && location.origin === "https://lemo67.com") return target;
  if (target && /^http:\/\/localhost:\d{1,5}$/.test(target) && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(location.origin))
    return target;
  throw new Error("国际社区地址暂不可用");
}

export async function openCommunity(owner: string, access: Access, agree: boolean, current: () => boolean) {
  const origin = destination();
  if (!access.notice || access.notice.origin !== origin || access.reason || (!agree && !access.accepted))
    throw new Error("请重新确认开通条件");
  const { code } = await accountAction<{ code: string }>(owner, agree ? "accept" : "issue", access.revision);
  if (!current() || window.self !== window.top) throw new SessionEnded("已离开国际社区");
  if (typeof code !== "string" || !/^[a-zA-Z0-9]{48}$/.test(code)) throw new Error("暂时无法进入国际社区");

  // 跨站顶层 POST，不共享登录存储。表单仅包含短时一次性码，国际站 303 返回干净地址。
  const form = document.createElement("form");
  form.hidden = true;
  form.method = "post";
  form.target = "_self";
  form.action = origin + "/sso";
  form.autocomplete = "off";
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "code";
  input.value = code;
  form.append(input);
  document.body.append(form);
  // 让浏览器后退回到原站设置页，避免重新签发或进入切换循环。
  try {
    window.history.replaceState(window.history.state, "", "/me/settings");
    form.submit();
  } finally {
    form.remove();
  }
}
