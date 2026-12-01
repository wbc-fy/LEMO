import { z } from "zod";

/** 比例换算：真实尺寸 ÷ 比例分母 = 模型尺寸（mm）。工具箱与 Agent 共用唯一实现。 */
export const scaleInput = z.object({
  realLengthMm: z.number().finite().positive(),
  scale: z.number().finite().positive(),
});

export type ScaleInput = z.infer<typeof scaleInput>;

export function calculateScale(input: ScaleInput) {
  const args = scaleInput.parse(input);
  return { modelLengthMm: args.realLengthMm / args.scale };
}