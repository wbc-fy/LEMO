// 不拦截网页请求，不缓存账号、页面、私信或通知详情。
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
