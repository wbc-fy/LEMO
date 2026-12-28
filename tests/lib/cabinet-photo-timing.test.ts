import { afterEach, expect, it, vi } from "vitest";
import { prepareDirect, commitDirect, currentDisplayUrl, originalPhoto, prepareEditPhotos } from "@/lib/cabinetPhotos";

const authStore = vi.hoisted(() => ({ token: "fixture", record: { id: "user-a" } }));
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ authStore }) }));
afterEach(() => {
  authStore.record.id = "user-a";
  authStore.token = "fixture";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it.each([false, true])("双路解码按选图顺序确认，签名和高清同步按账号隔离，切号 %s", async switched => {
  vi.useFakeTimers();
  const base = "https://photos.example.invalid/cabinet";
  vi.stubEnv("NEXT_PUBLIC_PHOTO_CDN", base);
  vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 8 });
  vi.stubGlobal("window", new EventTarget());
  const loads: string[] = [];
  vi.stubGlobal("Image", class {
    set src(url: string) { loads.push(url); }
  });
  vi.stubGlobal("document", {
    head: { querySelector: () => true },
    createElement: () => {
      let size = 0;
      return {
        getContext: () => ({ fillRect() {}, drawImage(img: { width: number }) { size = img.width; } }),
        toBlob: (done: (b: Blob) => void) => done(new Blob([new Uint8Array(size)], { type: "image/jpeg" })),
      };
    },
  });
  const decoded: number[] = [];
  vi.stubGlobal("createImageBitmap", async (f: File) => {
    if (f.size === 101) await new Promise(resolve => setTimeout(resolve, 10));
    decoded.push(f.size);
    return { width: f.size, height: 1, close() {} };
  });
  const ticket = { uploadUrl: "https://upload.invalid/", fields: {} };
  let confirmed: string[] = [];
  let hd = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === ticket.uploadUrl) return new Response();
    const { action, items } = JSON.parse(String(init.body));
    if (action === "reserve") return Response.json(items.map(([n]: number[]) => ({
      id: String(n).padStart(28, "0"), tickets: [ticket, ticket],
    })));
    if (action === "hd") { hd = true; return Response.json({}); }
    confirmed = items;
    return Response.json({ row: {}, hdTickets: items.map(() => ticket),
      displays: items.map((id: string) => base + "/" + id + "/1440.jpg?auth_key=test") });
  });
  const files = [101, 102, 103, 104].map(n => new File([new Uint8Array(n)], "test.jpg"));
  const work = prepareDirect(files, new AbortController().signal, () => {});
  await vi.advanceTimersByTimeAsync(10);
  const add = await work;
  expect(add.map(originalPhoto)).toEqual(files);
  expect(decoded[0]).toBe(102);
  expect(loads).toEqual([]);
  await commitDirect("owned_models", "fixture", { add, keep: [], remove: [] });
  expect(confirmed.map(Number)).toEqual(files.map(f => f.size));
  expect(loads).toEqual(confirmed.map(id => currentDisplayUrl("/api/cabinet/photos?id=" + id + "&edge=1440")));
  expect(loads.every(url => url.startsWith(base))).toBe(true);
  authStore.token = "refreshed";
  if (switched) authStore.record.id = "user-b";
  const stable = "/api/cabinet/photos?id=" + confirmed[0] + "&edge=1440";
  expect(currentDisplayUrl(stable)).toBe(switched ? stable : loads[0]);
  if (switched) await expect(commitDirect("owned_models", "other", { add, keep: [], remove: [] })).rejects.toThrow("账号已切换");
  await vi.advanceTimersByTimeAsync(1199);
  expect(decoded).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(20);
  expect(hd).toBe(!switched);
  expect(decoded).toHaveLength(switched ? 4 : 8);
});

it("恢复文件和直传中断的照片重新领取凭据，成功的展示图复用，顺序和高清源文件不变", async () => {
  vi.stubEnv("NEXT_PUBLIC_PHOTO_CDN", "https://photos.example.invalid");
  vi.stubEnv("NEXT_PUBLIC_PHOTO_UPLOAD", "1");
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close() {} }));
  vi.stubGlobal("document", {
    head: { querySelector: () => true },
    createElement: () => ({
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toBlob: (cb: BlobCallback) => cb(new Blob(["view"], { type: "image/jpeg" })),
    }),
  });
  const ticket = { uploadUrl: "https://upload.invalid/", fields: {} };
  let reserved = 0;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === ticket.uploadUrl) return new Response();
    const { action, items } = JSON.parse(String(init.body));
    expect(action).toBe("reserve");
    reserved += items.length;
    if (reserved === 1) throw Error("断网");
    return Response.json(items.map(() => ({ id: String(reserved), tickets: [ticket, ticket] })));
  });
  const originals = [1, 2, 3].map(n => new File([String(n)], n + ".jpg", { type: "image/jpeg" }));
  const [failed, ready] = await prepareDirect(originals.slice(0, 2), new AbortController().signal, () => {});
  const prepared = await prepareEditPhotos([failed, ready, originals[2]]);
  expect(reserved).toBe(4);
  expect(prepared[0]).not.toBe(failed);
  expect(prepared[1]).toBe(ready);
  expect(prepared[2]).not.toBe(originals[2]);
  prepared.forEach((file, i) => expect(originalPhoto(file)).toBe(originals[i]));
});
