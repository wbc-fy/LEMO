// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceLabels } from "@/features/modparts/partSource";
import * as prices from "@/lib/kitPrices";
import * as chart from "@/lib/kitMarketBars";
import * as sharedPrices from "../../packages/model-library/kitPrices";
import * as sharedChart from "../../packages/model-library/kitMarketBars";
import { SRC, walk } from "../perf/import-graph";

it("模型详情经原有价格与行情入口消费同一份实现", () => {
  const { files } = walk(["app/kits/[id]/page.tsx"]);
  for (const name of ["kitPrices", "kitMarketBars"]) {
    expect(files.has(resolve(SRC, "lib", name + ".ts"))).toBe(true);
    expect(walk(["lib/" + name + ".ts"]).packages.has("@lemo/model-library")).toBe(true);
  }
  expect(prices).toEqual(sharedPrices);
  expect(chart).toEqual(sharedChart);
  expect(prices.dailyLowest).toBe(sharedPrices.dailyLowest);
  expect(chart.bars).toBe(sharedChart.bars);
  expect(sourceLabels.taobao).toBe(sharedPrices.markets.taobao);
  expect(sourceLabels.jd).toBe(sharedPrices.markets.jd);
});

it("价格纯计算不反向依赖页面、服务或第三方包，行情只读取价格模块", () => {
  for (const name of ["kitPrices", "kitMarketBars"]) {
    const source = readFileSync(resolve(SRC, "../packages/model-library", name + ".ts"), "utf8");
    const imports = ts.preProcessFile(source, true, true).importedFiles.map(item => item.fileName);
    expect(imports).toEqual(name === "kitPrices" ? [] : ["./kitPrices"]);
  }
});
