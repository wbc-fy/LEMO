import { afterEach, expect, it, vi } from "vitest";
import { putGlbToOss } from "../../src/lib/api/modparts";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["model.glb", "", "model/gltf-binary"],
  ["model.stl", "application/octet-stream", "model/stl"],
])("直传 %s 时文件分段使用签名 MIME，保留文件名和内容", async (name, localType, contentType) => {
  const bytes = new Uint8Array([0, 255, 17]);
  const source = new File([bytes], name, { type: localType });
  let posted: FormData | undefined;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    posted = init.body as FormData;
    return new Response(null, { status: 204 });
  });
  const ticket = { key: "fixture", uploadUrl: "https://example.invalid/", contentType,
    fields: { key: "fixture", "Content-Type": contentType }, expiresAt: Math.floor(Date.now() / 1000) + 900 };
  expect((await putGlbToOss(ticket, source)).ok).toBe(true);
  const part = posted!.get("file") as File;
  expect(part.type).toBe(contentType);
  expect(part.name).toBe(name);
  expect(new Uint8Array(await part.arrayBuffer())).toEqual(bytes);
  expect(Array.from(posted!.keys()).at(-1)).toBe("file");
});
