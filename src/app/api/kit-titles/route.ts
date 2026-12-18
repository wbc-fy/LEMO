import { liveNotes } from "@/lib/liveNotes.server";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await liveNotes();
  return Response.json(Object.fromEntries(Object.entries(rows).map(([id, row]) => {
    const { name, brand, sourceUrl, title } = row;
    return [id, { name, brand, sourceUrl, title }];
  })), { headers: { "Cache-Control": "private, max-age=60" } });
}
