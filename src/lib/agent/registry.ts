import "server-only";

import { z } from "zod";
import { calculatePaintRatio, paintInput } from "@/lib/tools/paint";
import { calculateScale, scaleInput } from "@/lib/tools/scale";
import { colorInput, convertColor } from "@/lib/tools/color";
import { findPartFits, partFitInput, PART_FIT_TOOL_NAME } from "./tools/partfit";
import { createPartFitDeps } from "./tools/partfitPb";
import type { ToolDef } from "./providers/types";

/** 工具执行允许异步（如只读适配查询要访问 PocketBase）；编排器统一 await。 */
export type RegisteredTool = ToolDef & { run: (args: unknown) => unknown | Promise<unknown> };

function schemaOf(s: z.ZodType): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(s) as Record<string, unknown>;
  void $schema;
  return rest;
}

/** 适配查询的 JSON Schema：zod 的“至少一个”refine 不进 JSON Schema，这里显式补 anyOf，
 *  让模型从参数定义就能看出 kit/part 不能都省略（服务端仍会再用 zod 校验）。 */
const PART_FIT_PARAMETERS: Record<string, unknown> = {
  ...schemaOf(partFitInput),
  anyOf: [{ required: ["kit"] }, { required: ["part"] }],
};

/** 工具白名单：模型只能请求这里登记的名字；参数服务端重新校验，不信模型 JSON。 */
export const TOOL_REGISTRY: RegisteredTool[] = [
  {
    name: "calculate_scale",
    description: "把真实尺寸（毫米）按比例分母换算成模型尺寸。涉及比例、高度、长度换算时调用。",
    parameters: schemaOf(scaleInput),
    run: (a) => calculateScale(scaleInput.parse(a)),
  },
  {
    name: "calculate_paint_ratio",
    description: "涂料稀释计算：给定漆量(ml)与每份漆的稀释剂份数，返回稀释剂与混合总量。",
    parameters: schemaOf(paintInput),
    run: (a) => calculatePaintRatio(paintInput.parse(a)),
  },
  {
    name: "convert_color",
    description: "数字颜色空间换算：hex 转 rgb 与 hsl。只保证数学准确，不承诺上漆效果。",
    parameters: schemaOf(colorInput),
    run: (a) => convertColor(colorInput.parse(a)),
  },
  {
    name: PART_FIT_TOOL_NAME,
    /* 只在明确的“机体↔改件适配”意图下调用；闲聊/计算/其他话题不要调用，避免无谓查库。 */
    description:
      "只读查询站内已发布改件与机体的适配关系。只在用户问“某机体能用哪些改件”或“某改件适配哪些机体”时调用；闲聊、计算和其他话题不要调用。" +
      "kit=机体型号/名称，part=改件标题，至少给一个，同时给则取交集；编号（itemNo/canonicalId）必须完整精确，" +
      "名称模糊命中只返回候选。返回四态适配与公开证据摘要；适配状态仅由服务端公开记录决定，模型不得升级或改写。" +
      "status=ambiguous 时必须把 choices 交给用户确认，不要猜选；unverified 只是线索，不得说成兼容。",
    parameters: PART_FIT_PARAMETERS,
    run: (a) => findPartFits(partFitInput.parse(a), createPartFitDeps()),
  },
];

export function findTool(name: string): RegisteredTool | undefined {
  return TOOL_REGISTRY.find((t) => t.name === name);
}