import { capabilities } from "@/lib/edition/capabilities";
import PocketBase from "pocketbase";
import { NextResponse } from "next/server";

import { bearerFrom, pbBase, verifyBearer } from "@/lib/agent/auth";
import { levelInfo } from "@/lib/agent/level";
import { rateLimitResponse } from "@/lib/server/rateLimit";

/** GET /api/agent/state —— 本人养成状态（亲密度/等级/心情/累计对话）。无行=初始值。 */
export async function GET(req: Request) {
  if (!capabilities.assistantChat) return NextResponse.json({ enabled: false }, { headers: { "Cache-Control": "no-store" } });
  const limited = rateLimitResponse(req, "agent-state", 120, 60_000);
  if (limited) return limited;
  const token = bearerFrom(req);
  if (!token) return NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 });
  const bearer = await verifyBearer(token);
  if (bearer.kind === "unreachable") {
    return NextResponse.json({ ok: false, error: "后端暂不可达" }, { status: 503 });
  }
  if (bearer.kind === "invalid") {
    return NextResponse.json({ ok: false, error: "登录状态已失效" }, { status: 401 });
  }
  const pb = new PocketBase(pbBase());
  pb.authStore.save(token, { id: bearer.uid, collectionId: "users", collectionName: "users" });
  try {
    const filter = pb.filter("ownerId = {:u}", { u: bearer.uid });
    const [row, taps] = await Promise.all([
      pb.collection("agent_preferences").getFirstListItem(filter).catch(() => null),
      pb.collection("agent_pet_rewards").getFirstListItem(filter).catch(() => null),
    ]);
    const tapExp = taps?.total ?? 0;
    const exp = (row?.exp ?? 0) + tapExp;
    return NextResponse.json({
      ok: true,
      exp,
      tapExp,
      tapDay: taps?.day ?? "",
      tapToday: taps?.today ?? 0,
      mood: row?.mood ?? "idle",
      chatCount: row?.chatCount ?? 0,
      /** 与 chat 路由同源：false 时页面仍可看历史/工具箱，但输入会 503 */
      enabled: process.env.LEMO_AGENT_ENABLED === "true",
      ...levelInfo(exp),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "状态读取失败" }, { status: 503 });
  }
}