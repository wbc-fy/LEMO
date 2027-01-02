export type Gesture = "back" | "next" | "previous" | "refresh";

export function gestureDirection(dx: number, dy: number, edge: boolean, home: boolean, pull: boolean): Gesture | null {
  if (Math.abs(dx) > 1.6 * Math.abs(dy)) {
    if (edge && dx > 0) return "back";
    if (home) return dx < 0 ? "next" : "previous";
  }
  if (pull && dy > 1.8 * Math.abs(dx)) return "refresh";
  return null;
}

export function gestureReady(action: Gesture, dx: number, dy: number, width: number) {
  if (action === "refresh") return dy >= 100 && dy > 1.5 * Math.abs(dx);
  const distance = action === "next" ? -dx : dx;
  return distance >= Math.min(112, Math.max(68, width * .21)) && distance > 1.4 * Math.abs(dy);
}
