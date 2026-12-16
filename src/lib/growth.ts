export type GrowthCounts = { notes: number; parts: number; models: number; sets: number };
export const milestones = [
  { key: "models", label: "实体藏品", href: "/cabinet", value: 2, limit: 50 },
  { key: "sets", label: "收藏集", href: "/cabinet", value: 5, limit: 10 },
  { key: "notes", label: "公开笔记", href: "/me/posts", value: 10, limit: 30 },
  { key: "parts", label: "公开改件", href: "/me/parts", value: 15, limit: 20 },
] as const;
const levels = [
  { name: "新手玩家", min: 0 },
  { name: "入门玩家", min: 10 },
  { name: "模型爱好者", min: 50 },
  { name: "资深玩家", min: 150 },
  { name: "模型达人", min: 350 },
  { name: "收藏名家", min: 600 },
];

export function growth(counts: GrowthCounts) {
  const tasks = milestones.map(task => {
    const count = counts[task.key];
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("成长记录不完整");
    return { ...task, count, points: Math.min(count, task.limit) * task.value };
  });
  const score = tasks.reduce((sum, task) => sum + task.points, 0);
  const level = levels.filter(step => step.min <= score).length;
  return { tasks, score, level, name: levels[level - 1].name, next: levels[level] };
}
