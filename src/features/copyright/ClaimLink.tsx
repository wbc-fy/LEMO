import Link from "next/link";
import { claimDestination } from "@/lib/edition/catalog-routing";

export default function ClaimLink({ kind, target, owner = "" }: { kind: string; target: string; owner?: string }) {
  const destination = claimDestination(kind, target, owner);
  if (!destination) return null;
  if (destination.external)
    return <a className="lm-product-link" referrerPolicy="no-referrer" href={destination.href}>版权投诉</a>;
  return <Link className="lm-product-link" href={destination.href}>版权投诉</Link>;
}
