import { allCovers } from "@/lib/makerCovers";
import { coverKey } from "@/lib/publicKitCovers";
import { resolveModGlbUrl } from "@/lib/modDelivery";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const key = coverKey(await allCovers(), (await params).file);
  if (!key) return new Response(null, { status:404 });
  const link = resolveModGlbUrl(key);
  if (!link) return new Response(null, { status:503 });
  // 站内地址稳定，短期缓存跳转。长时间停留后新进入视口的图片仍能拿到有效签名。
  const ttl = Math.max(0, Math.min(900, link.expiresAt - Math.floor(Date.now()/1000) - 60));
  return new Response(null, { status:302, headers:{
    Location:link.url, "Cache-Control":"private, max-age=" + ttl, "Referrer-Policy":"no-referrer"
  } });
}
