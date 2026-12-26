export interface InstallRequest extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function guide(ua: string, touchPoints: number) {
  const apple = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
  if (/MicroMessenger|QQ\//i.test(ua)) return {
    title: "先在浏览器中打开",
    steps: ["轻点右上角的「…」。", "选择在" + (apple ? " Safari " : "系统浏览器") + "中打开，再进入「我 → 安装乐模」。"],
  };
  if (apple) return {
    title: "添加到主屏幕",
    steps: ["在 Safari 中打开乐模，轻点「分享」。", "选择「添加到主屏幕」，如有「作为网页 App 打开」请开启，再点「添加」。"],
  };
  if (/Android/i.test(ua)) return {
    title: "添加到手机桌面",
    steps: ["在 Chrome 等浏览器中打开乐模，轻点菜单。", "选择「安装应用」或「添加到主屏幕」，按提示完成安装。"],
  };
  return {
    title: "安装到电脑",
    steps: ["在 Chrome 或 Edge 中打开乐模。", "点击地址栏的安装图标，或从浏览器菜单选择安装此网站。"],
  };
}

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
