import type { CapacitorConfig } from "@capacitor/cli";

/**
 * LEMO App 壳配置
 *
 * 设计原则：
 * 1. 只做受控 WebView 容器，线上页面仍是 https://lemo67.com，绝不复制一套前端。
 * 2. 域名白名单只放行站点自身；外链（设计师小店、备案查询等）交给系统浏览器。
 * 3. 远程页面只在应用自身 origin 获得 Capacitor 桥；不启用任何文件/相机/通讯录插件。
 * 4. 开发配置与正式配置分离：正式包强制 HTTPS、关闭 WebView 调试；调试包才允许
 *    通过 LEMO_APP_URL 指向本机联调地址。
 */
const profile = process.env.LEMO_APP_PROFILE === "production" ? "production" : "development";
const isProduction = profile === "production";
const configuredUrl = process.env.LEMO_APP_URL?.trim() || "https://lemo67.com";

const APP_ORIGIN = "https://lemo67.com";
/* APK 原生桥只允许唯一 apex origin；www 由壳层规范化，不进入桥。 */
const PRODUCTION_HOSTS = ["lemo67.com"];
const DEVELOPMENT_EXTRA_HOSTS = ["10.0.2.2", "localhost", "127.0.0.1"];

let appUrl: URL;
try {
  appUrl = new URL(configuredUrl);
} catch {
  throw new Error(`LEMO_APP_URL 不是合法 URL：${configuredUrl}`);
}

const allowedHosts = new Set(PRODUCTION_HOSTS);
if (!isProduction) {
  DEVELOPMENT_EXTRA_HOSTS.forEach((host) => allowedHosts.add(host));
}

if (!allowedHosts.has(appUrl.hostname)) {
  throw new Error(
    `LEMO_APP_URL 主机不在域名白名单内：${appUrl.hostname}。` +
      `正式包仅允许 ${PRODUCTION_HOSTS.join(" / ")}。`
  );
}
if (isProduction && appUrl.protocol !== "https:") {
  throw new Error("正式包只允许 HTTPS 地址，拒绝明文 HTTP。");
}
if (isProduction && appUrl.origin !== APP_ORIGIN) {
  throw new Error(`正式包固定加载 ${APP_ORIGIN}，当前为 ${appUrl.origin}。`);
}
if (isProduction && (appUrl.pathname !== "/" || appUrl.search !== "" || appUrl.hash !== "")) {
  throw new Error("正式包只允许根路径，不允许 path/query/hash。");
}
if (isProduction && (appUrl.username !== "" || appUrl.password !== "")) {
  throw new Error("正式包地址不允许携带 userinfo。");
}

const navigationAllowlist = Array.from(allowedHosts);
const isCleartext = !isProduction && appUrl.protocol === "http:";

const config: CapacitorConfig = {
  appId: "com.lemo67.app",
  appName: "乐模 LEMO",
  webDir: "www",
  server: {
    url: appUrl.toString(),
    androidScheme: "https",
    cleartext: isCleartext,
    allowNavigation: navigationAllowlist,
    // 网络断开/主文档加载失败时，Capacitor 会加载本地离线页；不依赖线上 404 页面。
    errorPath: "offline.html"
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#fafafa",
    webContentsDebuggingEnabled: !isProduction,
    // 旧版 WebView 的 JS 接口/渲染能力不可控；低于 80 直接走本地 errorPath。
    minWebViewVersion: 80
  },
  plugins: {
    // 远程站点不需要原生 HTTP/Cookie 桥；关闭可缩小桥接攻击面。
    CapacitorHttp: { enabled: false },
    CapacitorCookies: { enabled: false }
  }
};

export default config;
