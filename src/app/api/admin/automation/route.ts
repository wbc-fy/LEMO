import { createConnection } from "node:net";
import { bearerFrom, pbBase } from "@/lib/agent/auth";
import { control, result, snapshot } from "../../../../../apps/admin/automation";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

function query(token: string, message: string) {
  return new Promise<unknown>((resolve, reject) => {
    const socket = createConnection("/run/lemo-automation/control.sock");
    let data = "";
    socket.setEncoding("utf8");
    socket.setTimeout(12000, () => socket.destroy(Error("timeout")));
    socket.on("connect", () => socket.write(JSON.stringify([token, message]) + "\n"));
    socket.on("error", reject);
    socket.on("data", (chunk) => {
      data += chunk;
      if (data.length > 32768) socket.destroy(Error("size"));
    });
    socket.on("end", () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(Error("invalid"));
      }
    });
  });
}

async function handle(req: Request) {
  const token = bearerFrom(req);
  if (!token) return reply({}, 401);
  try {
    const auth = await fetch(pbBase() + "/api/lemo/self-flags", {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!auth.ok) return reply({}, auth.status >= 500 ? 503 : 403);
    const flags = await auth.json();
    if (flags.isAdmin !== true || flags.isBanned !== false || Date.parse(flags.bannedUntil) > Date.now())
      return reply({}, 403);
    if (req.method === "GET") return reply(snapshot.parse(await query(token, "status")));
    if (
      req.headers.get("X-Lemo-Automation") !== "1" ||
      !req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > 256
    )
      return reply({}, 400);
    const cmd = control.safeParse(await req.json().catch(() => null));
    if (!cmd.success) return reply({}, 400);
    const body = result.parse(await query(token, cmd.data.key + " " + cmd.data.action));
    if (body.result === "forbidden") return reply({}, 403);
    return reply(body, body.result === "accepted" ? 202 : 409);
  } catch {
    return reply({}, 503);
  }
}

export const GET = handle;
export const POST = handle;
