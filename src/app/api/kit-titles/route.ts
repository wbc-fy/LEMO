import { liveNotes } from "@/lib/liveNotes.server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ids = new URL(request.url).searchParams.get("ids")?.split(",");
  if (ids && (ids.length > 30 || !ids.every(id => /^[a-zA-Z0-9_-]{1,64}$/.test(id)))) {
    return new Response(null, { status: 400 });
  }
  const rows = await liveNotes();
  const keys = ids ? ids.filter(id => Object.hasOwn(rows, id)) : Object.keys(rows);
  return Response.json(Object.fromEntries(keys.map(id => {
    const row = rows[id];
    const { name, brand, sourceUrl, title } = row;
    return [id, { name, brand, sourceUrl, title }];
  })), { headers: { "Cache-Control": "private, max-age=60" } });
}
