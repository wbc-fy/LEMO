import { modelSnapshot } from "@/lib/modelSnapshot.server";

export const dynamic = "force-dynamic";

export async function GET() {
  const { news, products } = await modelSnapshot();
  const kits = process.env.NEXT_PUBLIC_LEMO_BACKEND === "mock" ? products.map(row => row.kit) : [];
  return Response.json({ news, kits }, { headers: { "Cache-Control": "no-store" } });
}
