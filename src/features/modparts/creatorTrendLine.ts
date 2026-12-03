function periodIndex(period: string) {
  if (period.length === 4) return Number(period);
  if (period.length === 7) {
    const [year, month] = period.split("-").map(Number);
    return year * 12 + month - 1;
  }
  return Date.parse(period) / 86_400_000;
}

// 按自然日、月或年等距绘图。缺失桶断开，已有的零值正常连线。
export function buildTrendLine(points: [string, number][], max: number) {
  const periods = points.map(([period]) => periodIndex(period));
  const span = periods[periods.length - 1] - periods[0];
  const dots = points.map(([, value], index) => ({
    x: span ? 4 + (periods[index] - periods[0]) / span * 592 : 300,
    y: 148 - value / max * 144,
  }));
  const path = dots.map(({ x, y }, index) => {
    const continues = index > 0 && periods[index] === periods[index - 1] + 1;
    return (continues ? "L " : "M ") + x + " " + y;
  }).join(" ");
  return { dots, path };
}
