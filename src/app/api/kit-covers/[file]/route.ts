import { allCovers } from "@/lib/makerCovers";
import { coverKey } from "@/lib/publicKitCovers";
import { resolveModGlbUrl } from "@/lib/modDelivery";
import { coverRedirect } from "@/lib/edition/catalog-routing";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const redirect = coverRedirect(_request, file);
  if (redirect) return redirect;
  const key = coverKey(await allCovers(), file);
  if (!key) return new Response(null, { status:404 });
  const link = resolveModGlbUrl(key);
  if (!link) return new Response(null, { status:503 });
  // 站内地址稳定。长时间停留后新进入视口的图片仍能拿到有效签名。
  // 不在浏览器缓存重定向，投诉处置后重新访问必须再检查。
  return new Response(null, { status:302, headers:{
    Location:link.url, "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer"
  } });
}
