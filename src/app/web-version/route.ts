// 与安卓 app-version.json 分开，避免页面更新依赖原生版本号。
export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_LEMO_WEB_BUILD });
}
