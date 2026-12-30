import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";
import { rateLimitResponse } from "@/lib/server/rateLimit";

export async function GET(req: Request) {
  const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (process.env.NEXT_PUBLIC_LEMO_MEDIA !== "1" || process.env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT !== "1" ||
      process.env.NEXT_PUBLIC_LEMO_EDITION !== "legacy") return missing();
  const limited = rateLimitResponse(req, "mod-thumbnail", 300, 60_000);
  if (limited) return limited;
  const query = new URL(req.url).searchParams;
  const id = query.get("id") ?? "";
  const file = query.get("file") ?? "";
  if (!/^[a-zA-Z0-9]{15}$/.test(id) || !/^[\w.-]+\.(png|jpe?g|webp|gif)$/i.test(file)) return missing();
  try {
    // 不带用户票据，撤稿后即便本地索引仍未清空也不能再签发跳转。
    const res = await fetch(process.env.LEMO_PB_SERVER_URL + "/api/collections/mod_parts/records/" + id, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return missing();
    const row = await res.json();
    if (row.id !== id || row.status !== "published" || !Array.isArray(row.effectPhotos) ||
        !row.effectPhotos.includes(file)) return missing();
    const index = await readFile("/media-state/" + id + ".json", "utf8").then(JSON.parse).catch(() => null);
    const entry = index?.[file];
    const ready = entry?.ready && entry.rev === row.rev && !row.rightsPaused && !row.rightsReview &&
      row.license === "original" && ["print", "remix"].includes(row.usageGrant) &&
      /^[a-f0-9]{64}$/.test(entry.hash);
    const url = ready ? "https://media.lemo67.net/mod-thumbs/" + entry.hash + ".webp"
      : "https://api.lemo67.net/api/files/mod_parts/" + id + "/" + file + "?thumb=640x0";
    return NextResponse.redirect(url, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return missing(); }
}
