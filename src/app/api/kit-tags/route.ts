import { publicBase } from "@/lib/knowledge/public-index";
import { kitIndex } from "@/lib/kitIndex.server";
import { allCovers } from "@/lib/makerCovers";
import { sameEdition } from "@/lib/knowledge/kit-specs";
import { usable } from "@/lib/kitTags/model";
export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const id = p.get("id"),
    q = p.get("q")?.trim().toLowerCase() || "",
    tag = p.get("tag"),
    mode = p.get("mode");
  const page = Math.max(1, parseInt(p.get("page") || "1") || 1);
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
    const rows = [];
    let acceptedAI = 0,
      rejectedAI = 0,
      ai = 0,
      verified = 0,
      conflicts = 0,
      rejected = 0;
    for (const { kit } of entries) {
      if (id && kit.id !== id) continue;
      const s = snapshots.get(kit.id);
      if (
        !s ||
        (q &&
          ![kit.name, kit.brand, kit.productNo, kit.id].some((v) =>
            v?.toLowerCase().includes(q),
          ))
      )
        continue;
      const filtered = s.tags.filter((t) => !tag || t.tagId === tag);
      if (tag && !filtered.length) continue;
      if (
        (mode === "conflict" && !s.conflicts.length) ||
        (mode === "pending" &&
          !filtered.some(
            (t) => t.sources.length === 1 && t.sources[0] === "ai",
          )) ||
        (mode === "empty" && s.tags.some(usable))
      )
        continue;
      if (s.conflicts.length) conflicts++;
      for (const t of filtered) {
        if (t.sources.includes("ai")) {
          ai++;
          if (t.status === "verified") acceptedAI++;
          if (t.status === "rejected") rejectedAI++;
        }
        if (t.status === "verified") verified++;
        if (t.status === "rejected") rejected++;
      }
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
      rows.push({
        ...s,
        images: [...new Set([...(photos.get(kit.id) || []), ...images])],
        name: kit.name,
        brand: kit.brand,
      });
    }
    return Response.json(
      {
        total: rows.length,
        ai,
        acceptedAI,
        rejectedAI,
        verified,
        conflicts,
        rejected,
        items: rows.slice((page - 1) * 24, page * 24),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ error: "标签库暂时不可用" }, { status: 503 });
  }
}
