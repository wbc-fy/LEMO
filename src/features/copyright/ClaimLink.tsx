import Link from "next/link";
export default function ClaimLink({ kind, target, owner = "" }: { kind: string; target: string; owner?: string }) {
  return (
    <Link className="lm-product-link" href={"/copyright?" + new URLSearchParams({ kind, target, owner })}>
      版权投诉
    </Link>
  );
}
