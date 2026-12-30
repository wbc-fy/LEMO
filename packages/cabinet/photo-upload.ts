export type Ticket = { uploadUrl: string; fields: Record<string, string>; expiresAt: number };

/** 缩略图、展示图和后台原图共享同一并发上限。签发、图像编码与提交仍由应用负责。 */
export function createPhotoUpload({ slow, activeOwner, requireOwner, fetch }: {
  slow: boolean;
  activeOwner(): string | null | undefined;
  requireOwner(owner: string): void;
  fetch: typeof globalThis.fetch;
}) {
  let active = 0,
    limit = slow ? 2 : 5;
  const queue: (() => void)[] = [];
  function pump() {
    while (active < limit && queue.length) {
      active++;
      queue.shift()!();
    }
  }
  async function put(ticket: Ticket, blob: Blob, signal: AbortSignal, owner: string, background = false) {
    for (let attempt = 0; attempt < 3; attempt++) {
      signal.throwIfAborted();
      await new Promise<void>((resolve) => {
        if (background) queue.push(resolve);
        else queue.unshift(resolve);
        pump();
      });
      try {
        signal.throwIfAborted();
        requireOwner(owner);
        const form = new FormData();
        for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
        form.append("file", blob, "photo.jpg");
        const res = await fetch(ticket.uploadUrl, {
          method: "POST",
          body: form,
          credentials: "omit", redirect: "error",
          priority: background ? "low" : "high",
          signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
        });
        // 上一次成功但响应丢失时 OSS 拒绝覆盖，仍需业务端核验。
        if (!res.ok && res.status !== 409) throw Error("上传失败");
        requireOwner(owner);
        if (!slow) limit = Math.min(6, limit + 1);
        return;
      } catch (err) {
        if (signal.aborted || activeOwner() !== owner || attempt === 2) throw err;
        limit = Math.max(2, limit - 1);
      } finally {
        active--;
        pump();
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }

  return put;
}
