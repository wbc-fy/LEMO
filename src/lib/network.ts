// 仅用于浏览器端 PocketBase 记录读取。写入、文件传输、实时订阅保持原有语义。
export async function readWithRetry(url: RequestInfo | URL, init: RequestInit = {}) {
  if ((init.method ?? "GET").toUpperCase() !== "GET") return fetch(url, init);
  const signal = init.signal;
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    const timeout = setTimeout(cancel, 10000);
    try {
      const result = await fetch(url, { ...init, signal: controller.signal });
      if (![502, 503, 504].includes(result.status)) return result;
      if (attempt || result.headers.has("Retry-After") || !navigator.onLine) {
        window.dispatchEvent(new Event("lemo:unreachable"));
        return result;
      }
      void result.body?.cancel().catch(() => {});
    } catch (error) {
      if (signal?.aborted) throw error;
      if (attempt || !navigator.onLine) {
        window.dispatchEvent(new Event("lemo:unreachable"));
        throw error;
      }
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", cancel);
    }
    await new Promise(resolve => setTimeout(resolve, 400));
    if (signal?.aborted) throw new DOMException("请求已取消", "AbortError");
  }
}
