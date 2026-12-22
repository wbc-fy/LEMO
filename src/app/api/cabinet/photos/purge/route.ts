import { RuntimeOptions } from "@darabonba/typescript";
import Client, { $OpenApiUtil } from "@alicloud/openapi-core";
import { photoBase } from "@/lib/photoCdn";

// 仅接受内部清理任务。固定加速域名、照片路径和档位，绝不透传任意刷新地址。
export async function POST(req: Request) {
  const { PHOTO_INTERNAL_KEY: secret, PHOTO_AK: accessKeyId, PHOTO_SK: accessKeySecret } = process.env;
  const fail = (status: number) => new Response(null, { status });
  if (!secret || req.headers.get("x-photo-key") !== secret) return fail(403);
  const body = await req.json().catch(() => null);
  if (body?.action !== "delete" || typeof body.id !== "string" || !/^[a-zA-Z0-9]{28}$/.test(body.id)) return fail(400);
  try {
    const base = photoBase();
    if (!base || !accessKeyId || !accessKeySecret) return fail(503);
    const client = new Client(new $OpenApiUtil.Config({
      accessKeyId, accessKeySecret, endpoint: "cdn.aliyuncs.com", connectTimeout: 3000, readTimeout: 5000,
    }));
    const paths = [480, 1440, 2560].map(edge => base + "/" + body.id + "/" + edge + ".jpg");
    const result = await client.callApi(new $OpenApiUtil.Params({
      action: "RefreshObjectCaches", version: "2018-05-10", protocol: "HTTPS", method: "POST",
      authType: "AK", pathname: "/", bodyType: "json", reqBodyType: "formData", style: "RPC",
    }), new $OpenApiUtil.OpenApiRequest({
      body: { ObjectType: "File", ObjectPath: paths.join("\n") },
    }), new RuntimeOptions({ autoretry: false }));
    return fail(result.body?.RefreshTaskId ? 204 : 502);
  } catch {
    return fail(502);
  }
}
