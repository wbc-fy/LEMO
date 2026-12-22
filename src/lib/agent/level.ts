/** 养成等级曲线（服务端与客户端共用唯一实现）。每 100 亲密度升一级。 */
export const EXP_PER_LEVEL = 100;
/** 客户端仅用于满额后省去请求，实际奖励由 agent_pet.pb.js 原子限额。 */
export const DAILY_TAP_LIMIT = 5;
export const LEVEL_NAMES = ["初识", "熟悉", "伙伴", "挚友", "默契", "心有灵犀"] as const;

export type LevelInfo = {
  level: number;
  name: string;
  into: number;
  per: number;
  progress: number;
};

export function levelInfo(exp: number): LevelInfo {
  const safe = Number.isFinite(exp) && exp > 0 ? exp : 0;
  const level = Math.floor(safe / EXP_PER_LEVEL) + 1;
  const into = safe % EXP_PER_LEVEL;
  return {
    level,
    name: LEVEL_NAMES[Math.min(level - 1, LEVEL_NAMES.length - 1)],
    into,
    per: EXP_PER_LEVEL,
    progress: into / EXP_PER_LEVEL,
  };
}

/** 单轮对话亲密度增量：完成 +10，用到工具再 +5 */
export function expGain(toolCount: number): number {
  return 10 + (toolCount > 0 ? 5 : 0);
}