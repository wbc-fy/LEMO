import PocketBase from "pocketbase";
import { NextResponse } from "next/server";

import { bearerFrom, pbBase, verifyBearer } from "@/lib/agent/auth";

async function authed(req: Request) {
  const token = bearerFrom(req);
  if (!token) return { err: NextResponse.json({ ok: false, error: "请先登录" }, { status: 401 }) };
  const bearer = await verifyBearer(token);
  if (bearer.kind === "unreachable") {
    return { err: NextResponse.json({ ok: false, error: "后端暂不可达，稍后再试" }, { status: 503 }) };
  }
  if (bearer.kind === "invalid") {
    return { err: NextResponse.json({ ok: false, error: "登录状态已失效，请重新登录" }, { status: 401 }) };
  }
  const pb = new PocketBase(pbBase());
  pb.authStore.save(token, { id: bearer.uid, collectionId: "users", collectionName: "users" });
  return { pb };
}

/** GET /api/agent/history[?id=会话id] —— 会话列表 / 单会话消息（仅本人，PB 规则守底） */
export async function GET(req: Request) {
  const a = await authed(req);
  if (a.err) return a.err;
  const pb = a.pb;
  const cid = new URL(req.url).searchParams.get("id");
  try {
    if (cid) {
      if (!/^[a-zA-Z0-9]{15}$/.test(cid)) {
        return NextResponse.json({ ok: false, error: "会话 id 不对" }, { status: 400 });
      }
      const rows = await pb.collection("agent_messages").getFullList({
        filter: pb.filter("conversationId = {:cid}", { cid }),
        sort: "created",
      });
      return NextResponse.json({
        ok: true,
        messages: rows.map((r) => ({
          id: r.id, role: r.role, content: r.content, status: r.status, toolResults: r.toolResults ?? [],
        })),
      });
    }
    const rows = await pb.collection("agent_conversations").getFullList({ sort: "-updated" });
    return NextResponse.json({
      ok: true,
      conversations: rows.map((r) => ({ id: r.id, title: r.title, updated: r.updated })),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "历史读取失败" }, { status: 503 });
  }
}

/** DELETE /api/agent/history?id= —— 删除本人会话：先逐条删消息再删会话（PB 无级联） */
export async function DELETE(req: Request) {
  const a = await authed(req);
  if (a.err) return a.err;
  const pb = a.pb;
  const cid = new URL(req.url).searchParams.get("id");
  if (!cid || !/^[a-zA-Z0-9]{15}$/.test(cid)) {
    return NextResponse.json({ ok: false, error: "会话 id 不对" }, { status: 400 });
  }
  try {
    const msgs = await pb.collection("agent_messages").getFullList({
      filter: pb.filter("conversationId = {:cid}", { cid }),
    });
    for (const m of msgs) await pb.collection("agent_messages").delete(m.id);
    await pb.collection("agent_conversations").delete(cid);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "删除失败（会话不存在或不属于你）" }, { status: 404 });
  }
}