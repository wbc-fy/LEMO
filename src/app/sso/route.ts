import { sharedEntry } from "../../lib/server/shared-entry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return sharedEntry(request, "/sso");
}

export const GET = POST;
