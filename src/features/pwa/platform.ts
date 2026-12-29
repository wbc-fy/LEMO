export { guide, type InstallRequest } from "../../../apps/pwa-cn/install";

// 只在无编辑任务的入口刷新当前窗口。隐藏窗口和其他标签页自行决定何时更新。
export function safeRoute(path: string) {
  return ["/", "/me", "/me/settings", "/about", "/kits", "/mod-parts"].includes(path);
}

export async function checkVersion() {
  const result = await fetch("/web-version", {
    cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(8000),
  });
  if (!result.ok) throw Error("版本检查失败");
  const { build } = await result.json();
  if (typeof build !== "string" || !build) throw Error("版本信息缺失");
  return build !== process.env.NEXT_PUBLIC_LEMO_WEB_BUILD;
}
