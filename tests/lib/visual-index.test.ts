import "../fixtures/emptyKitReviews";
import { it, expect, vi } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { enrich } from "../../src/lib/knowledge/visual-index";
import { hash, type Kit } from "../../src/lib/knowledge/public-index";
import { lookMatches } from "../../src/lib/knowledge/appearance";
import {
  localizedName,
  foreignTopics,
} from "../../src/lib/knowledge/kit-chinese";
import { localizeKitCitation } from "../../src/lib/knowledge/kit-thumbnails";

const id = "test12345678901",
  name = "RG 1/144 ウイングガンダムゼロ",
  brand = "万代",
  productNo = "2773802";
const identity = { brand, name, productNo };
const kit: Kit = {
  ...identity,
  id,
  text: brand + " · " + name,
  search: name,
  scale: "1/144",
  grade: "RG",
  updated: "1",
  sourceUrl: "",
  priceJpy: null,
  productType: "拼装",
};
const stem = id + "-" + hash(hash("original") + hash("thumb")).slice(0, 20);
const file = stem + ".jpg";
const covers = {
  [id]: {
    image: "/api/kit-covers/" + file,
    site: "万代",
    page: "https://example.com",
    identity,
  },
};
const key = hash(JSON.stringify([id, name, brand, productNo, file]));
const row = { key, zh: "飞翼零式高达", tags: ["蓝色", "白色", "翅膀", "科幻"] };
it("用可见特征检索，用户明确限高时不把画面比例当成实物高度", () => {
  const k = enrich(kit, covers, { [id]: row });
  expect(k.search).toContain("飞翼零式高达");
  const q = {
    kind: "机甲" as const,
    traits: [["蓝色"], ["白色"], ["翅膀"], ["科幻风格"]],
  };
  expect(lookMatches([k], undefined, q)[0].coverage).toBe(4);
  expect(lookMatches([k], undefined, { ...q, exclude: ["白色"] })).toHaveLength(
    0,
  );
  expect(lookMatches([k], undefined, { ...q, maxHeightMm: 180 })).toHaveLength(
    0,
  );
  expect(kit.text).not.toContain("封面");
});
it("撤图、改版、换品番、标签非法都回到原始公开档案", () => {
  for (const bad of [
    { ...row, key: "a".repeat(64) },
    { ...row, tags: ["[S2]"] },
    { ...row, zh: "https://x?!" },
  ]) {
    expect(enrich(kit, covers, { [id]: bad })).toBe(kit);
  }
  expect(enrich(kit, {}, { [id]: row })).toBe(kit);
  expect(
    enrich({ ...kit, productNo: "2" }, covers, { [id]: row }).visual,
  ).toBeUndefined();
  expect(
    enrich(
      kit,
      { [id]: { ...covers[id], image: covers[id].image + "x" } },
      { [id]: row },
    ),
  ).toBe(kit);
});
it("中文引用保留档案定位和价格，不用机器翻译替换审计原文", () => {
  const c = {
    title: name,
    href: "/kits/" + id,
    section: "小乐推荐",
    marker: "S2",
    sourceId: "kits/" + id,
    excerpt:
      brand +
      " · " +
      name +
      " · 品番 2773802 · 封面识别（仅供参考）白色 · 参考价 2000 日元 · 万代商品页 新しい商品",
  };
  const mapped = localizeKitCitation(c);
  expect(mapped.title).toBe("RG 1/144 飞翼零式高达");
  expect(mapped.excerpt).toContain("封面识别");
  expect(mapped.excerpt).toContain("2000 日元");
  expect(mapped.excerpt).not.toContain("新しい商品");
  expect(mapped.href).toBe(c.href);
  expect(c.title).toBe(name);
  expect(localizedName("FRAME ARMS GIRL DURGA II 〈Noire Ver.〉")).toContain(
    "杜尔迦 II",
  );
  expect(localizedName("REDLINE")).toBe("");
  expect(localizeKitCitation({ ...c, sourceId: "help/test" }).title).toBe(name);
});
it("图库增量任务仅给本地模型发送验过的缩略图，未变不重复推理，撤图回收", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-visual-"));
  const root = join(dir, ".model-sync/public-covers");
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    calls.push(JSON.parse(body).messages[0].images[0]);
    res.end(
      JSON.stringify({
        message: {
          content: JSON.stringify({
            zh: "飞翼零式高达",
            colors: "蓝白",
            style: "科幻",
            shape: "翅膀",
            face: "无",
          }),
        },
      }),
    );
  });
  try {
    await mkdir(root, { recursive: true });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    const sync = () =>
      promisify(execFile)(
        process.execPath,
        [resolve("scripts/kit-visual-index.mjs"), dir],
        {
          cwd: dir,
          env: { ...process.env, LEMO_VISION_PORT: String(addr.port) },
        },
      );
    const catalog = join(root, "catalog-gallery.json");
    const output = async () =>
      JSON.parse(await readFile(join(root, "visual-zh.json"), "utf8"));
    await writeFile(catalog, JSON.stringify({ [id]: { ...identity, file } }));
    await writeFile(join(dir, file), "original");
    await writeFile(join(dir, stem + "-thumb.webp"), "tampered");
    await expect(sync()).rejects.toThrow();
    expect(calls).toHaveLength(0);
    await writeFile(join(dir, stem + "-thumb.webp"), "thumb");
    await sync();
    await sync();
    expect(calls).toEqual([Buffer.from("thumb").toString("base64")]);
    expect(enrich(kit, covers, await output()).visual).toBe(
      "单图线索：蓝色、白色、科幻、翅膀",
    );
    const second = id + "-" + hash(hash("second") + hash("side")).slice(0, 20);
    const gallery = [second + ".jpg"];
    await writeFile(join(dir, gallery[0]), "second");
    await writeFile(join(dir, second + "-thumb.webp"), "side");
    await writeFile(
      catalog,
      JSON.stringify({ [id]: { ...identity, file, gallery } }),
    );
    await sync();
    expect(calls).toHaveLength(2);
    const pair = await output();
    expect(enrich(kit, covers, pair)).toBe(kit);
    const full = {
      [id]: { ...covers[id], gallery: ["/api/kit-covers/" + gallery[0]] },
    };
    expect(enrich(kit, full, pair).visual).toContain("多图一致");
    await writeFile(catalog, JSON.stringify({ [id]: { ...identity, file } }));
    await sync();
    expect(calls).toHaveLength(2);
    expect(Object.keys((await output())[id].views)).toEqual([file]);
    await writeFile(
      catalog,
      JSON.stringify({ [id]: { ...identity, name: "新版", file } }),
    );
    await sync();
    expect(calls).toHaveLength(3);
    expect(enrich(kit, covers, await output())).toBe(kit);
    await writeFile(catalog, "{}");
    await sync();
    expect(await output()).toEqual({});
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 20000);

it("中文单独提问也能召回外语资料，同义词不重复加分，否定语境仍保留原文", () => {
  const feed = new Map([
    [
      "#rg1144ウイングガンダムゼロ",
      "military style with heavy armor and clear parts",
    ],
  ]);
  const rows = lookMatches([kit], feed, {
    kind: "机甲",
    traits: [["军事风"], ["重装甲", "heavy armor"], ["透明件"]],
  });
  expect(rows[0].coverage).toBe(3);
  expect(
    foreignTopics(
      "armored core does not include cat ears, twin tails, ツインテール",
    ),
  ).toEqual(["猫耳", "双马尾"]);
  const c = {
    title: name,
    href: "/kits/" + id,
    section: "模型档案",
    marker: "S1",
    sourceId: "kits/" + id,
    excerpt:
      brand + " · " + name + " · 万代商品页 Clear parts are not included",
  };
  expect(localizeKitCitation(c).excerpt).toContain(
    "原文关键词（不代表标配）透明件",
  );
});

it("中文点名可省略比例，保留版本，不能错认联名款", async () => {
  vi.stubEnv("LEMO_PB_SERVER_URL", "http://pb.test");
  vi.stubGlobal("fetch", async () =>
    Response.json({
      totalItems: 2,
      items: [
        { ...kit, id: "test12345678900", name: name + " EW 限定版" },
        kit,
      ],
    }),
  );
  try {
    const { catalogTools } = await import(
      "../../src/lib/knowledge/catalog-tools"
    );
    const session = catalogTools(new AbortController().signal);
    const found = await session.tools
      .find((t) => t.name === "search_models")!
      .run({
        groups: [{ target: "RG 飞翼零式高达", grade: "RG", any: ["飞翼"] }],
      });
    expect(found).toMatchObject([{ count: 1 }]);
    expect(JSON.stringify(found)).not.toContain("限定版");
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("方括号版名按原始身份核对，不因净化标题丢图，也不串入同名版本", () => {
  const raw = name + " [限定]";
  const changed = {
    ...kit,
    name: name + "  限定",
    identityHash: hash(JSON.stringify([id, raw, brand, productNo])),
  };
  const sources = {
    [id]: { ...covers[id], identity: { ...identity, name: raw } },
  };
  const data = {
    [id]: {
      ...row,
      key: hash(JSON.stringify([id, raw, brand, productNo, file])),
    },
  };
  expect(enrich(changed, sources, data).visual).toContain("翅膀");
  expect(
    enrich(
      {
        ...changed,
        identityHash: hash(
          JSON.stringify([id, name + "  限定", brand, productNo]),
        ),
      },
      sources,
      data,
    ).visual,
  ).toBeUndefined();
  expect(
    enrich({ ...changed, identityHash: "wrong" }, sources, data).visual,
  ).toBeUndefined();
});
