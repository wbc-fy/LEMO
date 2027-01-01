import type PocketBase from "pocketbase";

export function createSiteRefresh({ pb, sessionUserId, q }: {
  pb(): PocketBase;
  sessionUserId(): string | null;
  q(value: string): string;
}) {
  // 站点逐次验权，不能让长连接越过撤权。页面可见且仍为同一票据时才执行原有补拉。
  function watchSite(refresh: (current: () => boolean) => Promise<void>, delay = 45000) {
    const store = pb().authStore;
    const owner = sessionUserId();
    const token = store.token;
    let active = true;
    let busy = false;
    let failures = 0;
    let retryAt = 0;
    let lastStart = -Infinity;
    const current = () => active && token === store.token && sessionUserId() === owner;
    async function tick() {
      if (!current()) return stop();
      if (busy || document.hidden || !navigator.onLine || Date.now() < retryAt) return;
      lastStart = Date.now();
      busy = true;
      try {
        await refresh(current);
        failures = 0;
      } catch {
        failures++;
        // 短故障继续补拉。连续失败后逐步退避，网络没有触发 online 也能恢复。
        if (failures >= 3) retryAt = Date.now() + Math.min(300000, delay * 2 ** Math.min(failures - 1, 5));
      } finally { busy = false; }
    }
    const resume = () => { failures = 0; retryAt = 0; void tick(); };
    // 切回窗口时提前验票。可见性和焦点连续变化只拉一次，计时器不紧接重复请求。
    const focus = () => { if (Date.now() - lastStart >= Math.min(5000, delay)) void tick(); };
    const timer = window.setInterval(focus, delay);
    const off = store.onChange(() => { if (!current()) stop(); });
    function stop() {
      if (!active) return;
      active = false;
      off();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", focus);
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("focus", focus);
    void tick();
    return stop;
  }

  type Topic = "notifications" | "private_messages" | "user_prefs";
  type Listener = (created: boolean) => void;
  const streams = new Map<string, { listeners: Set<Listener>; stop: () => void; token: string }>();

  function topicPage(topic: Topic, filter: string) {
    return pb().collection(topic).getList(1, 1, {
      filter, sort: topic === "private_messages" ? "-updated,-id" : "-created,-id",
      fields: topic === "private_messages" ? "id,created,updated,read,deletedForRecipient" : "id,created,updated,notifReadAt",
      requestKey: null, cache: "no-store",
    });
  }

  // 只复用正在读取的同一账号、同一票据。完成、失败或已读写入后立即失效。
  let cursor: { owner: string; token: string; pending: ReturnType<typeof topicPage> } | undefined;
  function invalidateSiteCursor(owner: string) {
    if (cursor?.owner === owner) cursor = undefined;
  }

  async function readSiteCursor(owner: string) {
    const token = pb().authStore.token;
    if (!token || sessionUserId() !== owner) throw Error("登录已变化");
    if (!cursor || cursor.owner !== owner || cursor.token !== token) {
      cursor = { owner, token, pending: topicPage("user_prefs", "ownerId=" + q(owner)) };
    }
    const read = cursor;
    try {
      const page = await read.pending;
      if (sessionUserId() !== owner || token !== pb().authStore.token) throw Error("登录已变化");
      return page;
    } finally {
      if (cursor === read) cursor = undefined;
    }
  }

  // 徽标、列表和前台提醒共用一次最小投影。首屏、已读变化和删除不能重放新消息提醒。
  function watchSiteTopic(topic: Topic, owner: string, listener: Listener, sent = false) {
    const key = [owner, topic, sent].join(":");
    const token = pb().authStore.token;
    let stream = streams.get(key);
    if (!stream || stream.token !== token) {
      stream?.stop();
      const listeners = new Set<Listener>();
      const recipient = "recipientId=" + q(owner);
      const filter = topic === "private_messages" ? (sent ? recipient + " || senderId=" + q(owner) : recipient) : "ownerId=" + q(owner);
      let previous: string | undefined;
      let latest: string | undefined;
      const stop = watchSite(async current => {
        const page = await (topic === "user_prefs" ? readSiteCursor(owner) : topicPage(topic, filter));
        if (!current()) return;
        const item = page.items[0];
        const name = item ? item.created + ":" + item.id : "";
        const revision = JSON.stringify([page.totalItems, item]);
        const changed = previous !== undefined && revision !== previous;
        const created = latest !== undefined && name > latest && !item?.read && !item?.deletedForRecipient;
        previous = revision;
        if (latest === undefined || name > latest) latest = name;
        if (changed) for (const fn of listeners) fn(created);
      }, topic === "user_prefs" ? 45000 : 15000);
      stream = { listeners, stop, token };
      streams.set(key, stream);
    }
    stream.listeners.add(listener);
    return () => {
      stream.listeners.delete(listener);
      if (!stream.listeners.size) {
        stream.stop();
        if (streams.get(key) === stream) streams.delete(key);
      }
    };
  }

  return {
    watchSite, invalidateSiteCursor, readSiteCursor, watchSiteTopic,
  };
}
