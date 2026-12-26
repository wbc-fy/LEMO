import notes from "../src/lib/kitProductNotes.json";
import { kitReference } from "../src/lib/kitReferences";
import { expect, it } from "vitest";
import { displayKitTitle, hasKitTranslation, kitIntroduction, kitTitle } from "../src/lib/kitText";
import titles from "../src/lib/kitNames.json";

it("保留已有中文名、版本和简介，未知名称不猜译", () => {
  const kit = { id: "k", name: "MG 自由高达 Ver.2.0", englishName: "Freedom", intro: "保留原简介。" };
  expect(kitTitle(kit.name)).toBe(kit.name);
  expect(kitIntroduction(kit)).toBe(kit.intro);
  expect(kitTitle("XYZ 3.0")).toBe("XYZ 3.0");
});

it("译名有中文内容，不合并不同商品，支持译名检索", () => {
  const values = Object.values(titles);
  expect(new Set(values).size).toBe(values.length);
  expect(values.every(name => /[一-龥]/.test(name.replaceAll("版", "")))).toBe(true);
  expect(hasKitTranslation("HG 阿斯塔隆")).toBe(true);
  expect(kitTitle("HG 1/144 ガンダムアシュタロン")).toBe("HG 1/144 阿斯塔隆高达");
});

it("英语商品名保留中文和完整原文，已有双语名不重复追加", () => {
  for (const name of Object.keys(titles)) {
    if (!/^[ -~]+$/.test(name) || !/[a-z]/i.test(name)) continue;
    const original = name.replaceAll("&lt;", "<").replaceAll("&gt;", ">");
    const title = displayKitTitle({ id: "k", name });
    expect(title, name).toMatch(/[一-龥]/);
    expect(title, name).toContain(original);
  }
  const name = "BULLET KNIGHTS EXECUTIONER HELL BLAZE";
  expect(displayKitTitle({ id: "k", name })).toBe("子弹骑士 处刑者 狱焰版 · " + name);
});

it("简介根据现有资料补写，缺少规格时不捏造", () => {
  const kit = { id: "k", name: "FT-60 Oceanus", brand: "Fans Toys", productType: "成品", intro: "Original" };
  expect(kitIntroduction(kit)).toBe("「俄刻阿诺斯」是Fans Toys推出的成品模型。");
  expect(kitIntroduction(kit, "海洋", { size: "18厘米" })).toContain("海洋」系列。成品尺寸为18厘米。");
});

it("拼装模型介绍保留比例和造型信息，不重复解释拼装", () => {
  const intro = kitIntroduction({ id: "k", name: "MG 1/100 自由高达", grade: "MG", productType: "拼装", scale: "1/100" });
  expect(intro).toContain("大型翼展");
  expect(intro.match(/1\/100/g)).toHaveLength(1);
});

it("厂商单品资料只用于对应厂商和版本", () => {
  const kit = { id: "k", name: "MG 自由高达 Ver.2.0", brand: "万代" };
  const source = kitReference(kit, []);
  expect(source?.specific).toBe(true);
  expect(source?.text).toContain("全弹发射");
  expect(source?.url).toContain("4549660048831000");
  expect(kitReference({ ...kit, brand: "其他厂商" }, [])).toBeUndefined();
  expect(kitReference({ ...kit, name: kit.name + " 透明蓝" }, [])).toBeUndefined();
  expect(kitReference({ ...kit, intro: "编者简介" }, [])).toBeUndefined();
});

it("区分单品、系列和无参考资料，不把普通版配件写到其他款", () => {
  const kit = { id: "k", name: "黏土人 2925 初音未来 深海少女版", brand: "Good Smile" };
  expect(kitReference(kit, [])?.text).toContain("珊瑚椅");
  const other = { ...kit, name: "黏土人 测试角色" };
  const note = kitReference(other, []);
  expect(note?.specific).toBeFalsy();
  expect(kitIntroduction(other)).toContain("测试角色");
  expect(note?.text).not.toContain("珊瑚椅");
  expect(kitReference({ ...kit, name: "黏土人 Basic 测试角色" }, [])).toBeUndefined();
  expect(kitReference({ ...kit, name: "HG 其他机体", brand: "万代", productType: "拼装", grade: "HG" }, [])).toBeUndefined();
});

it("逐款介绍可按完整商品名读取，正文唯一并附来源", () => {
  const entries = Object.entries(notes);
  expect(new Set(entries.map(([, note]) => note.text.trim())).size).toBe(entries.length);
  for (const [key, note] of entries) {
    const split = key.indexOf("/");
    const kit = { id: key, brand: key.slice(0, split), name: key.slice(split + 1) };
    expect(kitReference(kit, [])).toMatchObject({ ...note, specific: true });
    expect(note.text).toMatch(/[一-龥]/);
    expect(new URL(note.url).protocol).toBe("https:");
  }
});

it("杰洛的坐骑仅在 DX 版介绍里出现", () => {
  const read = (name: string) => kitReference({ id: name, brand: "Medicos Entertainment", name }, [])?.text;
  expect(read("黏土人 3031-DX JOJO 杰洛·齐贝林 DX版")).toContain("瓦尔基里");
  expect(read("黏土人 3031 JOJO 杰洛·齐贝林")).toContain("望远镜");
  expect(read("黏土人 3031 JOJO 杰洛·齐贝林")).not.toContain("瓦尔基里");
});
