import { kitIndex } from "@/lib/kitIndex.server";
import { offlineRelease, resolveProduct } from "@/lib/releaseProduct";

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!/^(bandai|koto)-[0-9]{13}$/.test(key)) return new Response(null, { status:400 });
  const release = offlineRelease(key);
  const headers = { "Cache-Control": "no-store" };
  if (!release) return Response.json({ key, product:null }, { headers });
  try {
    const product = resolveProduct(release, (await kitIndex()).entries);
    return Response.json({ key, product }, { headers });
  } catch {
    return new Response(null, { status:503, headers });
  }
}
