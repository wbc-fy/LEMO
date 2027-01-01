import { publicBase } from "@/lib/knowledge/public-index";
import { kitIndex } from "@/lib/kitIndex.server";
import { allCovers } from "@/lib/makerCovers";
import { sameEdition } from "@/lib/knowledge/kit-specs";
import { tagPage } from "@/lib/kitTags/page";
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  try {
    let fresh = false;
    const token = request.headers.get("authorization");
    if (p.get("fresh") === "1" && token) {
      const res = await fetch(publicBase("site") + "/api/lemo/self-flags", {
        headers: { Authorization: token },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      fresh = res.ok && (await res.json()).isAdmin === true;
    }
    const [{ entries, snapshots, photos }, covers] = await Promise.all([
      kitIndex(fresh),
      allCovers(),
    ]);
    const result = tagPage(p, entries, snapshots, kit => {
      const c = covers[kit.id];
      const images =
        c &&
        sameEdition(
          {
            id: kit.id,
            scale: kit.scale || "",
            priceJpy: null,
            productType: kit.productType || "",
            name: kit.name,
            brand: kit.brand || "",
            productNo: kit.productNo || "",
          },
          c.identity,
        )
          ? [...new Set([c.image, ...(c.gallery || [])])]
          : [];
      return [...new Set([...(photos.get(kit.id) || []), ...images])];
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "标签库暂时不可用" }, { status: 503 });
  }
}
