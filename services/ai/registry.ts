import "server-only";

import { z } from "zod";
import { calculatePaintRatio, paintInput } from "@/lib/tools/paint";
import { calculateScale, scaleInput } from "@/lib/tools/scale";
import { colorInput, convertColor } from "@/lib/tools/color";
import type { ToolDef } from "./providers/types";

export type RegisteredTool = ToolDef & { available?: (remaining: number) => boolean; run: (args: unknown) => unknown };

export function schemaOf(s: z.ZodType): Record<string, unknown> {
  const { $schema, ...rest } = z.toJSONSchema(s) as Record<string, unknown>;
  void $schema;
  return rest;
}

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
];

export function findTool(name: string): RegisteredTool | undefined {
  return TOOL_REGISTRY.find((t) => t.name === name);
}