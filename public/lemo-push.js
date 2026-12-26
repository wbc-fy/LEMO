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

const cabinetCache = "lemo-cabinet-ui-v1";
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname === "/brand/lemo-m15.svg" || (url.pathname.startsWith("/_next/static/") && !url.pathname.includes("hot-update"))) {
    event.respondWith(fetch(req).catch(async error => {
      const hit = await caches.match(req, { cacheName: cabinetCache });
      if (!hit) throw error;
      return hit;
    }));
    return;
  }
  if (req.mode !== "navigate" || !["/", "/cabinet", "/cabinet/"].includes(url.pathname)) return;
  event.respondWith(fetch(req).catch(async error => {
    const hit = await caches.match("/cabinet", { cacheName: cabinetCache });
    if (!hit) throw error;
    if (url.pathname === "/") return Response.redirect(new URL("/cabinet", url), 302);
    const headers = new Headers(hit.headers);
    headers.set("Server-Timing", "cabinet-local");
    return new Response(hit.body, { headers });
  }));
});
