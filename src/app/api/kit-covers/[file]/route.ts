import { allCovers } from "@/lib/makerCovers";
import { coverKey } from "@/lib/publicKitCovers";
import { resolveModGlbUrl } from "@/lib/modDelivery";
import { configuredRoutes } from "@/lib/api/core/site-routing";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const routes = configuredRoutes();
  if (routes) {
    // 原站负责封面清单、下架与签名。只重定向公开文件名，不传查询参数或用户凭据。
    if (_request.headers.has("authorization") ||
        !/^[a-z0-9]{15}-[a-f0-9]{20}(?:\.(?:jpg|png|webp)|-thumb\.webp)$/.test(file))
      return new Response(null, { status:404 });
    return new Response(null, { status:302, headers:{
      Location:routes.web.tools + "/api/kit-covers/" + file,
      "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer",
    } });
  }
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
