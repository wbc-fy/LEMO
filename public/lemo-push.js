// 只缓存无账号的展柜路由外壳和前端静态资源。藏品与上传队列在客户端按账号隔离。
self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("乐模", {
    body: "你有新的消息或互动，点击查看", tag: "lemo-inbox", renotify: false,
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL("/messages", self.location.origin);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const target = windows.find(client => client.url === url.href);
    if (target) return target.focus();
    return self.clients.openWindow(url.href);
  })());
});

// 推送与离线共用根作用域。更新需确认，不能中途刷新编辑、上传或拼装中的页面。
const cabinetCache = "lemo-cabinet-ui-v2";
const fallbackCache = "lemo-pwa-fallback-v1";
const fallback = "/pwa/offline.html";
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(fallbackCache);
    await cache.addAll([fallback, "/brand/lemo-m15.svg"].map(path =>
      new Request(path, { cache: "reload", credentials: "omit" })));
  })());
});
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => {
  if (event.data === "lemo:activate") event.waitUntil(self.skipWaiting());
});

async function navigate(req, path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let response;
  try {
    // 普通 HTTP 缓存中的旧 HTML 可能已经缺少依赖，断网只使用完整准备过的入口。
    response = await fetch(req, { signal: controller.signal, cache: "no-store" });
    if (response.status < 500) return response;
  } catch {
    // 断网、超时和网关故障才回退，保留服务器的登录跳转、拒绝访问和 404。
  } finally {
    clearTimeout(timer);
  }
  if (["/", "/cabinet", "/cabinet/"].includes(path)) {
    const hit = await caches.match("/cabinet", { cacheName: cabinetCache });
    if (hit) {
      if (path === "/") return Response.redirect(new URL("/cabinet", req.url), 302);
      return hit;
    }
  }
  return await caches.match(fallback, { cacheName: fallbackCache }) || response ||
    new Response("网络连接失败，请联网后重试。", { status: 503, headers: { "Content-Type": "text/plain;charset=utf-8" } });
}

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || req.headers.has("range")) return;
  const local = url.origin === self.location.origin;
  if (local && req.mode === "navigate" && !/^\/(api|_next)(\/|$)/.test(url.pathname)) {
    event.respondWith(navigate(req, url.pathname));
    return;
  }
  // 只匹配准备阶段写入的完整 URL（含可信静态域名），绝不按路径跨域替换或运行时写入。
  const logo = local && url.pathname === "/brand/lemo-m15.svg";
  if (!logo && (!url.pathname.startsWith("/_next/static/") ||
      !["script", "style", "font"].includes(req.destination))) return;
  event.respondWith(caches.match(req, { cacheName: logo ? fallbackCache : cabinetCache })
    .catch(() => undefined).then(hit => hit || fetch(req)));
});
