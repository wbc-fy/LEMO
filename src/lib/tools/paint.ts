import { z } from "zod";

/** 涂料稀释：thinnerParts = 每 1 份漆加几份稀释剂（刷涂常见 0.5–1，喷笔 1–2.5）。 */
export const paintInput = z.object({
  paintMl: z.number().finite().positive(),
  thinnerParts: z.number().finite().min(0).max(10),
});

export type PaintInput = z.infer<typeof paintInput>;

export function calculatePaintRatio(input: PaintInput) {
  const args = paintInput.parse(input);
  const thinnerMl = args.paintMl * args.thinnerParts;
  return { thinnerMl, totalMl: args.paintMl + thinnerMl };
}