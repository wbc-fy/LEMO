import { afterEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { imageHits, semanticHits, semanticPlan } from "@/lib/searchDiscovery.server";
import { visualSignature } from "@/lib/visualSignature.mjs";
import { decodeVector } from "@/lib/knowledge/clip";
import { kitSearchText } from "@/lib/kitMatching";
import type { Kit } from "@/lib/types";
import type { Appearance } from "@/lib/kitLooks.server";
import { POST } from "@/app/api/search/discover/route";

vi.mock("@/lib/kitIndex.server", () => ({ kitIndex: () => index }));
const entries = ["白发 猫耳", "白发", "白发 猫耳 限定版", "无特征", "白发 猫耳"].map((intro, i) => {
  const kit = { id: String(i), name: "样机 " + i, grade: i ? "MG" : "MGEX", intro } as Kit;
  return { kit, text: kitSearchText(kit) };
});
const looks = new Map(entries.slice(0, 4).map(({ kit: { id } }) => [id, {
  id, kind: "机娘", files: [id + "a", id + "b"],
} as Appearance]));
const index = { entries, looks };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("自然描述按同义词覆盖排序，排除词、等级和类别保持有效，未公开的型号不出现", async () => {
  const plan = semanticPlan("找一款白毛带猫耳的机娘 不要限定版");
  expect(plan.rest).toBe("");
  const result = await semanticHits(index, plan);
  expect(result.map(r => r.id)).toEqual(["0", "1"]);
  expect(result[0].reasons).toEqual(["机娘", "白发", "猫耳"]);
  expect((await semanticHits(index, semanticPlan("白毛机娘 -MG"))).map(r => r.id)).toEqual(["0"]);
  expect((await semanticHits(index, semanticPlan("MG 白毛机娘 -猫耳"))).map(r => r.id)).toEqual(["1"]);
  expect(await semanticHits(index, semanticPlan("白毛机甲"))).toEqual([]);
  expect(await semanticHits(index, semanticPlan("-白毛"))).toEqual([]);
});

it("多视角选最接近的一张，每个型号只出现一次，弱相似和失效图不参与", async () => {
  const vector = decodeVector(Buffer.alloc(512, 1).toString("base64"))!;
  const other = decodeVector(Buffer.alloc(512, 255).toString("base64"))!;
  const bank = new Map([["3a", vector], ["3b", vector], ["1a", other], ["4a", vector]]);
  expect(await imageHits(looks, { vector, bank })).toEqual([{ id: "3", reasons: ["外观相似"] }]);
  const hits = await semanticHits(index, semanticPlan("猫耳"), vector, bank);
  expect(hits.at(-1)).toEqual({ id: "3", reasons: ["图文相似"] });
});

function post(body: Buffer, mime = "image/jpeg") {
  return POST(new Request("http://localhost/api/search/discover", {
    method: "POST", headers: { "Content-Type": mime }, body: new Uint8Array(body),
  }));
}

it("拒绝网址、无效图、超限字节、超限像素和过长文字，均不外发", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await post(Buffer.from("http://localhost"), "text/plain")).status).toBe(415);
  expect((await post(Buffer.from([255, 216, 255, 1]))).status).toBe(400);
  expect((await post(Buffer.alloc(524289))).status).toBe(413);
  const big = await sharp({ create: { width: 1100, height: 1000, channels: 3, background: "red" } }).jpeg().toBuffer();
  expect((await post(big)).status).toBe(400);
  expect((await post(Buffer.from(JSON.stringify({ text: "猫".repeat(161) })), "application/json")).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it("仅向本机编码器发送重编码图片，模型版本不一致时不比较向量", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-local-encoder-"));
  try {
    vi.stubEnv("LEMO_SYNC_DIR", dir);
    vi.stubEnv("LEMO_CLIP_PORT", "18436");
    const model = "36e679e65c2a2fead755ae21162091293ad37834";
    const vector = Buffer.alloc(512, 2).toString("base64");
    await mkdir(join(dir, "public-covers"));
    await writeFile(join(dir, "public-covers/clip-images.json"), JSON.stringify({ model, vectors: { "2a": vector } }));
    const jpeg = await sharp({ create: { width: 700, height: 400, channels: 3, background: "green" } })
      .withMetadata().jpeg().toBuffer();
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ model, vector, subject: "invalid", words: [null, "私人备注"] }))
      .mockResolvedValueOnce(Response.json({ model: "old", vector }));
    vi.stubGlobal("fetch", fetch);
    expect(await (await post(jpeg)).json()).toEqual({ mode: "image", hits: [{ id: "2", reasons: ["外观相似"] }] });
    expect(fetch.mock.calls[0][0]).toBe("http://127.0.0.1:18436/encode");
    const { body, redirect } = fetch.mock.calls[0][1];
    expect(redirect).toBe("error");
    expect(Object.keys(JSON.parse(body)).sort()).toEqual(["discover", "image"]);
    expect(JSON.parse(body).discover).toBe(true);
    const metadata = await sharp(Buffer.from(JSON.parse(body).image, "base64")).metadata();
    expect(metadata.width).toBe(512);
    expect(metadata.exif).toBeUndefined();
    expect((await post(jpeg)).status).toBe(503);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("缺少编码器时用同一离线特征匹配压缩图片，缺少索引明确返回不可用", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-discover-"));
  try {
    vi.stubEnv("LEMO_SYNC_DIR", dir);
    const jpeg = await sharp({ create: { width: 90, height: 45, channels: 3, background: "navy" } })
      .extend({ left: 30, background: "orange" }).jpeg().toBuffer();
    expect((await post(jpeg)).status).toBe(503);
    const signature = await visualSignature(jpeg);
    expect(signature.length).toBe(256);
    await mkdir(join(dir, "public-covers"));
    await writeFile(join(dir, "public-covers/visual-grid-v1.json"), JSON.stringify({
      "1a": signature, "1b": signature, "2a": Buffer.alloc(192, 255).toString("base64"), "4a": signature,
    }));
    const response = await post(jpeg);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ mode: "grid", hits: [{ id: "1", reasons: ["构图与配色相近"] }] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
