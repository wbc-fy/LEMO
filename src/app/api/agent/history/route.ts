import { capabilities } from "@/lib/edition/capabilities";
import { addKitThumbnail } from "@/lib/knowledge/kit-thumbnails";
import PocketBase from "pocketbase";
import { NextResponse } from "next/server";

import { bearerFrom, pbBase, verifyBearer } from "@/lib/agent/auth";
import { attachInternalKey } from "@/lib/agent/pbInternal";
import { siteKnowledge } from "@/lib/knowledge/site-kits";
import { historySources } from "@/lib/knowledge/live";
import { parseStoredCitations } from "@/lib/knowledge/citation-metadata";
import { rateLimitResponse } from "@/lib/server/rateLimit";

async function authed(req: Request) {
  if (!capabilities.assistantChat) return { err: NextResponse.json({ error: "此功能目前还不被支持" }, { status: 403 }) };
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
  /* R2：citations 在 PB schema 层 hidden，只有带内部凭证的可信服务端路径才恢复序列化。
     浏览器直读 PB 永远拿不到原始引用；本路由读取后再按当前授权注册表二次校验。 */
  attachInternalKey(pb);
  return { pb };
}

/** GET /api/agent/history[?id=会话id] —— 会话列表 / 单会话消息（仅本人，PB 规则守底） */
export async function GET(req: Request) {
  const limited = rateLimitResponse(req, "agent-history", 120, 60_000);
  if (limited) return limited;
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
      const resolveSource = await historySources(rows.flatMap(row =>
        Array.isArray(row.citations) ? row.citations.map(c => String(c?.sourceId ?? "")) : []), siteKnowledge(pb.authStore.token,req.signal));
      return NextResponse.json({
        ok: true,
        messages: await Promise.all(rows.map(async (r) => ({
          id: r.id, role: r.role, content: r.content, status: r.status, toolResults: r.toolResults ?? [],
          /* P2-E：旧消息无 citations 字段 → []；读取时重新按当前授权注册表校验，
             撤权/伪造来源不会通过历史接口复活。 */
          citations: await addKitThumbnail(parseStoredCitations(r.citations, resolveSource)),
        }))),
      });
    }
    const rows = await pb.collection("agent_conversations").getFullList({ sort: "-lastMessageAt,-updated" });
    return NextResponse.json({
      ok: true,
      conversations: rows.map((r) => ({
        id: r.id,
        title: r.title,
        updated: r.updated,
        lastMessageAt: r.lastMessageAt ?? "",
      })),
    });
  } catch {
    return NextResponse.json({ ok: false, error: "历史读取失败" }, { status: 503 });
  }
}

/** PATCH /api/agent/history?id= —— 重命名本人会话（DeepSeek 式历史管理） */
export async function PATCH(req: Request) {
  const limited = rateLimitResponse(req, "agent-history", 120, 60_000);
  if (limited) return limited;
  const a = await authed(req);
  if (a.err) return a.err;
  const pb = a.pb;
  const cid = new URL(req.url).searchParams.get("id");
  if (!cid || !/^[a-zA-Z0-9]{15}$/.test(cid)) {
    return NextResponse.json({ ok: false, error: "会话 id 不对" }, { status: 400 });
  }
  const body = (await req.json().catch(() => null)) as { title?: string } | null;
  const title = (body?.title ?? "").trim().slice(0, 60);
  if (!title) return NextResponse.json({ ok: false, error: "标题不能为空" }, { status: 400 });
  try {
    await pb.collection("agent_conversations").update(cid, { title });
    return NextResponse.json({ ok: true, title });
  } catch {
    return NextResponse.json({ ok: false, error: "重命名失败（会话不存在或不属于你）" }, { status: 404 });
  }
}

/** DELETE /api/agent/history?id= —— 会话和消息由 PB 在同一事务中删除。 */
export async function DELETE(req: Request) {
  const limited = rateLimitResponse(req, "agent-history", 120, 60_000);
  if (limited) return limited;
  const a = await authed(req);
  if (a.err) return a.err;
  const pb = a.pb;
  const cid = new URL(req.url).searchParams.get("id");
  if (!cid || !/^[a-zA-Z0-9]{15}$/.test(cid)) {
    return NextResponse.json({ ok: false, error: "会话 id 不对" }, { status: 400 });
  }
  try {
    const result = await pb.send<{ ok: boolean }>("/api/lemo/agent/history/delete", {
      method: "POST",
      body: { conversationId: cid },
      signal: AbortSignal.timeout(10_000),
    });
    if (result?.ok === true) return NextResponse.json({ ok: true });
  } catch (err) {
    const failure = err as { status?: number; response?: { code?: string } } | null;
    if (failure?.status === 404 && failure.response?.code === "conversation_missing") {
      return NextResponse.json({ ok: false, error: "删除失败（会话不存在或不属于你）" }, { status: 404 });
    }
    if (failure?.status === 401 || failure?.status === 403) {
      return NextResponse.json({ ok: false, error: "当前无法删除该会话" }, { status: failure.status });
    }
  }
  return NextResponse.json({ ok: false, error: "未能确认删除，请刷新后重试" }, { status: 503 });
}
