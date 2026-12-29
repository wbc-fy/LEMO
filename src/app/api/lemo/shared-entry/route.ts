import { sharedEntry } from "../../../../lib/server/shared-entry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return sharedEntry(request, "/api/lemo/shared-entry");
}

export const GET = POST;
