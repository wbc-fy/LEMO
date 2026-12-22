import { afterEach, expect, it, vi } from "vitest";
import { prepareDirect, commitDirect, currentDisplayUrl } from "@/lib/cabinetPhotos";

vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ authStore: { token: "fixture" } }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("双路解码逆序完成仍按选图顺序确认，展示图绑定后优先读取，高清等待首轮加载", async () => {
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
  expect(decoded[0]).toBe(102);
  expect(loads).toEqual([]);
  await commitDirect("owned_models", "fixture", { add, keep: [], remove: [] });
  expect(confirmed.map(Number)).toEqual(files.map(f => f.size));
  expect(loads).toEqual(confirmed.map(id => currentDisplayUrl("/api/cabinet/photos?id=" + id + "&edge=1440")));
  expect(loads.every(url => url.startsWith(base))).toBe(true);
  await vi.advanceTimersByTimeAsync(1199);
  expect(decoded).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(20);
  expect(hd).toBe(true);
});
