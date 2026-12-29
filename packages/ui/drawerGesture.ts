export type DrawerLevel = "collapsed" | "open" | "full";

// 慢拖看距离，短促甩动看速度。保留起步死区，避免轻点误关。
export function resolveDrawerDrag(level: DrawerLevel, dy: number, elapsed: number): DrawerLevel {
  const distance = Math.abs(dy);
  if (distance < 14 || (distance < (dy > 0 ? 28 : 40) && distance / Math.max(elapsed, 1) < 0.55)) {
    return level;
  }
  return dy < 0 ? "full" : level === "full" ? "open" : "collapsed";
}
