import { it, expect } from "vitest";
import { writeFile } from "node:fs/promises";
import { visualCatalog } from "../../src/lib/knowledge/visual-index";
import { lookMatches } from "../../src/lib/knowledge/appearance";
import { textVector } from "../../src/lib/knowledge/clip";
import { rankDocument } from "../../src/lib/knowledge/rerank";

it.skipIf(process.env.LEMO_RANK_SAMPLE !== "yes")(
  "导出同一批真实档案用于本地盲评",
  async () => {
    const { kits } = await visualCatalog();
    const cases = [];
    const holdout = process.env.LEMO_RANK_HOLDOUT === "yes";
    const questions = [
      ["像个穿金甲的圆桌骑士，机身厚实一点", "金色", "重装"],
      ["像天使一样有一对大翅膀，蓝白机身", "白色", "蓝色"],
      ["军绿色像陆军步兵，还能举盾的", "绿色", "军事"],
      ["要像日本武者那种，红色拿长柄枪", "红色", "长枪"],
      ["黑金色，手上想要一把很大的剑", "黑色", "金色"],
      ["头发雪白、头上有猫耳朵的机娘", "猫耳"],
      ["机娘要萌一点，粉色头发扎两个马尾", "双马尾", "可爱"],
      ["机娘，头发是蓝的，气质清冷", "清冷"],
      ["个子小小的机娘，兔子耳朵", "兔耳"],
      ["像未来战场的钢铁堡垒，黑色厚重的装甲", "黑色", "重装"],
    ];

    for (const [query, ...terms] of holdout
      ? questions
      : [
          ["找金色重装骑士风机甲", "金色", "重装", "骑士"],
          ["想要蓝白配色带翅膀的机甲", "蓝色", "白色", "翅膀"],
          ["军绿色军事风机甲，最好有盾牌", "绿色", "军事", "盾牌"],
          ["红色有长枪的武士机甲", "红色", "长枪", "武士"],
          ["黑金配色的机甲，最好有巨剑", "黑色", "金色", "巨剑"],
          ["找白发猫耳的机娘", "白发", "猫耳"],
          ["想要粉发双马尾可爱机娘", "粉发", "双马尾", "可爱"],
          ["蓝发冷酷风格的机娘", "蓝发", "冷酷"],
          ["小巧娇小的兔耳机娘", "娇小", "兔耳"],
          ["想要黑色重甲科幻机甲", "黑色", "重装", "科幻"],
        ]) {
      const traits = terms.map((t) => [t]);
      const vector = await textVector(traits, AbortSignal.timeout(3000));
      const rows = lookMatches(
        [...kits.values()],
        undefined,
        { kind: query.includes("机娘") ? "机娘" : "机甲", traits },
        vector,
      )
        .filter((r) => r.coverage || r.imageRank || r.related.length)
        .map((r) => ({
          id: r.kit.id,
          document: rankDocument(r.kit),
          coverage: r.coverage,
          consensus: r.consensus,
        }));
      cases.push({ query, vector: !!vector, rows });
    }
    expect(cases.some((c) => c.vector)).toBe(true);
    await writeFile(
      holdout ? ".model-sync/rank/holdout.json" : ".model-sync/rank/cases.json",
      JSON.stringify(cases),
    );
  },
  90000,
);
