import { details, resolveSpecs } from "../../src/lib/knowledge/kit-detail";
import { it, expect } from "vitest";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { visualCatalog } from "../../src/lib/knowledge/visual-index";
import {
  kitSpecs,
  heightMm,
  sourceHost,
} from "../../src/lib/knowledge/kit-specs";
import { allCovers } from "../../src/lib/makerCovers";
import { catalogTools } from "../../src/lib/knowledge/catalog-tools";
import {
  pages,
  publicBase,
  refreshCatalog,
} from "../../src/lib/knowledge/public-index";
import { localizeKitCitation } from "../../src/lib/knowledge/kit-thumbnails";

// 显式运行。独立枚举公开目录，对照真实检索快照。报告仅写私有目录，不写业务库。
it.skipIf(process.env.LEMO_KNOWLEDGE_AUDIT !== "yes")(
  "逐款核对全站公开档案、规格和证据缺口",
  async () => {
    const signal = AbortSignal.timeout(60000);
    const inventory = await pages(
      publicBase(),
      "kits",
      "id,updated",
      "",
      signal,
    );
    const base = await refreshCatalog();
    const detailRows = await details();
    const [{ kits }, covers] = await Promise.all([
      visualCatalog(),
      allCovers(),
    ]);
    const totals: Record<string, number> = {
      公开档案: inventory.length,
      检索档案: kits.size,
    };
    const count = (name: string, ok: unknown) => {
      totals[name] = (totals[name] || 0) + (ok ? 1 : 0);
      return ok ? "有" : "";
    };
    const table = [
      [
        "档案ID",
        "品牌",
        "名称",
        "款式",
        "来源域名",
        "规格出处",
        "规格核对",
        "比例",
        "尺寸",
        "独立高度",
        "材质",
        "内容物",
        "货号",
        "条码",
        "日元参考价",
        "玩家反馈",
        "图库标签",
        "站内档案",
      ],
    ];
    let mismatch = 0;
    for (const { id, updated } of inventory) {
      const k = kits.get(id),
        original = base.kits.get(id);
      if (
        !k ||
        !original ||
        k.updated !== updated ||
        original.updated !== updated
      ) {
        mismatch++;
        table.push([id, "", "", "", "", "", "缺失或采样期间变化"]);
        continue;
      }
      const spec = resolveSpecs(original, covers, detailRows);
      const f = spec.fields;
      if (f && !k.text.includes(spec.summary))
        throw Error("规格未被注入 " + id);
      count("有补充字段", f);
      count(
        "从公开商品页补齐空档",
        f && !kitSpecs(original, covers[id]).fields,
      );
      count("待复核暂停推荐", k.pendingVerification);
      count("尺寸和材质同时有", f?.size && f?.material);
      count("仅比例", f && Object.keys(f).length === 1 && f.scale);
      count("明确数值比例", /^1\/\d+$/.test(k.scale));
      count("主表明确比例", original.scale);
      count("登记来源域名", sourceHost(k.sourceUrl));
      table.push([
        id,
        k.brand,
        k.name,
        k.productType,
        sourceHost(k.sourceUrl),
        spec.site || "",
        spec.issue || "同版清单",
        k.scale,
        count("尺寸", f?.size),
        count("独立高度", heightMm(f?.size)),
        count("材质", f?.material),
        count("内容物", f?.contents),
        count("品番或页面货号", k.productNo || f?.sku),
        count("条码", k.text.includes("条码 ")),
        count("日元参考价", k.priceJpy),
        count(
          "玩家反馈",
          k.feedback?.includes("玩家观察·") || k.feedback?.includes("位作者"),
        ),
        count("图库标签", k.visual),
        "https://lemo67.com/kits/" + id,
      ]);
    }
    const dir = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
    await mkdir(dir, { recursive: true });
    const file = resolve(dir, "knowledge-coverage.csv");
    const quote = (s: string) =>
      '"' +
      s.replace(/^[\s]*[=+\-@]/, (v) => "'" + v).replaceAll('"', '""') +
      '"';
    await writeFile(
      file + ".tmp",
      "\uFEFF" + table.map((row) => row.map(quote).join(",")).join("\r\n"),
      { mode: 0o600 },
    );
    await rename(file + ".tmp", file);
    console.log(JSON.stringify({ ...totals, 未匹配: mismatch }));
    expect(mismatch).toBe(0);
    expect(kits.size).toBe(inventory.length);
    expect(totals.有补充字段).toBeGreaterThan(0);
    const session = catalogTools(signal);
    const run = (name: string, args: Record<string, unknown>) =>
      session.tools.find((x) => x.name === name)!.run(args);
    const target = [...kits.values()].find(
      (k) =>
        k.size &&
        k.text.includes("材质 ") &&
        k.name.length < 35 &&
        k.brand !== "寿屋",
    )!;
    await run("search_models", { groups: [{ target: target.name }] });
    await run("compare_models", { keys: ["K1"], online: false });
    const citation = localizeKitCitation(session.citations[0]);
    expect(citation.sourceId).toBe("kits/" + target.id);
    expect(citation.excerpt).toContain(target.size);
    expect(citation.excerpt).toContain("规格出处");
    console.log(citation.title, citation.excerpt.slice(0, 180));
  },
  90000,
);
