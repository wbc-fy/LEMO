import { kitIndex } from "@/lib/kitIndex.server";
import { pictureBank, pictureStamp } from "@/lib/knowledge/clip";
import { recommendations } from "@/lib/kitLooks.server";
import { hash } from "@/lib/knowledge/public-index";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[a-z0-9]{15}$/.test(id)) return new Response(null, { status: 400 });
  try {
    const { looks } = await kitIndex();
    const source = looks.get(id);
    if (!source) return new Response(null, { status: 404 });
    const stamp = await pictureStamp();
    const vectors = stamp ? await pictureBank(stamp) : undefined;
    const items = await recommendations(id, looks, vectors);
    return Response.json(
      { id, source: source.key, bank: hash(stamp).slice(0, 16), items },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}
