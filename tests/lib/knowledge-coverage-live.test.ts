import { linkReviews } from "../../src/lib/knowledge/web-reviews";
import { assess } from "../../src/lib/knowledge/knowledge-health";
import { readFile } from "node:fs/promises";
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
    const dir = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
    const plan = resolve(dir, "knowledge-plan.json");
    const previous = new Map<string, string>();
    const last = await readFile(plan, "utf8").then(JSON.parse, (e) => {
      if (e.code === "ENOENT") return {};
      throw e;
    });
    for (const r of last.rows || []) previous.set(r.id, r.updated);
    const rows = [];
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
        "本轮厂商页核验",
        "图库张数",
        "配色检查张数",
        "多图配色",
        "语义图数",
        "向量图数",
        "检索别名数",
        "社区印证俗称数",
        "待办",
        "站内档案",
        "登记原页",
        "公开档案更新时间",
        "同版图库出处",
        "本轮核验字段出处",
        "玩家公开来源",
        "页面检查时间",
        "页面检查结果",
        "Flash已检查图数",
        "品牌页核对内容",
      ],
    ];
    const linked = await linkReviews(
      [...kits.values()]
        .filter((k) => k.feedback?.includes("〔评"))
        .map((k) => ({
          sourceId: "kits/" + k.id,
          marker: "S1",
          title: k.name,
          section: "模型档案",
          href: "/kits/" + k.id,
          excerpt: k.feedback!,
        })),
    );
    const bySource = new Map(
      linked.map((c) => [c.sourceId, c.reviewLinks ?? []]),
    );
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
      const v = assess(
        k,
        covers[id],
        f,
        "verified" in spec && !!spec.fields,
        previous.get(id),
      );
      const raw = detailRows[id] as
        | { key?: string; time?: number; issue?: string; info?: unknown }
        | undefined;
      const matched =
        raw &&
        k.detailKey &&
        raw.key === k.detailKey &&
        raw.time &&
        Number.isFinite(raw.time) &&
        raw.time <= Date.now()
          ? raw
          : undefined;
      const links = bySource.get("kits/" + id) ?? [];
      count(
        "有站内评论原文",
        links.some((u) => u.startsWith("/")),
      );
      rows.push({ ...v, links });
      count("原页已检查", matched);
      count("公开评价有链接", links?.length);
      count("有品牌原页补充", k.pageNote);
      count("有商品页汇总评分", k.pageNote?.includes("汇总评分"));
      count("多图有一致词", k.visual?.includes("多图一致"));
      count("多图语义", v.semantic >= 2);
      count("多图配色检查", v.colors >= 2);
      count("多图向量", v.vectors >= 2);
      count("已印证俗称", v.aliases);
      count("有检索别名", k.playerTerms?.length);
      count("新增或变更", v.changed);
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
        count("本轮厂商页核验", v.verified),
        String(v.pictures),
        String(v.colors),
        count("多图配色线索", k.palette),
        String(v.semantic),
        String(v.vectors),
        String(k.playerTerms?.length || 0),
        String(v.aliases),
        v.tasks.join("、"),
        "https://lemo67.com/kits/" + id,
        sourceHost(k.sourceUrl) ? k.sourceUrl : "",
        updated,
        v.pictures && sourceHost(covers[id].page) ? covers[id].page : "",
        f ? spec.summary : "",
        links?.join(" ") || "",
        matched?.time ? new Date(matched.time).toISOString() : "",
        matched
          ? matched.issue || (v.verified ? "有效" : "未采用或已过期")
          : "",
        String(v.flashChecked),
        k.pageNote || "",
      ]);
    }
    await mkdir(dir, { recursive: true });
    expect(mismatch).toBe(0);
    expect(kits.size).toBe(inventory.length);
    expect(rows.length).toBeGreaterThan(0);
    rows.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    await writeFile(
      plan + ".tmp",
      JSON.stringify({ checked: new Date().toISOString(), totals, rows }),
      { mode: 0o600 },
    );
    await rename(plan + ".tmp", plan);

    const quote = (s: string) =>
      '"' +
      s.replace(/^[\s]*[=+\-@]/, (v) => "'" + v).replaceAll('"', '""') +
      '"';
    for (const name of ["knowledge-coverage.csv", "knowledge-gaps.csv"]) {
      const file = resolve(dir, name);
      const data =
        name === "knowledge-coverage.csv"
          ? table
          : table.filter((row, i) => i === 0 || row[6] !== "同版清单");
      await writeFile(
        file + ".tmp",
        "\uFEFF" + data.map((row) => row.map(quote).join(",")).join("\r\n"),
        { mode: 0o600 },
      );
      await rename(file + ".tmp", file);
    }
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
