import { currentTrends } from "@/lib/kitTrends.server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await currentTrends());
  } catch {
    return Response.json({ error: "走势暂不可用" }, { status: 503 });
  }
}
