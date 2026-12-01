import type { FC } from "react";
import Cover from "@/components/ui/Cover";
import { IconFactory, IconGlobe, IconInfo, IconPalette, IconShop, IconTent, type IconProps } from "@/components/ui/Icons";
import { VerifyBadge } from "@/components/ui/Badges";
import { orgKindMeta } from "@/lib/config";
import type { Organization } from "@/lib/types";

const ORG_KIND_ART: Record<string, FC<IconProps>> = {
  "🏭": IconFactory,
  "🏪": IconShop,
  "🎨": IconPalette,
  "🎪": IconTent,
};

export default function OrgHeader({ org }: { org: Organization }) {
  const kind = orgKindMeta[org.kind];
  const KindIcon = ORG_KIND_ART[kind?.icon] ?? IconGlobe;

  return (
    <section className="lm-col lm-v31-org-header">
      <Cover cover={org.cover} ratio="16-9" artSize={52} rounded className="lm-v31-org-cover" />
      <div className="lm-row lm-v31-org-identity">
        <span className="lm-v31-org-mark" aria-hidden><KindIcon size={24} strokeWidth={1.7} /></span>
        <div className="lm-v31-org-name">
          <h1>{org.name}</h1>
          <span className="lm-meta">{kind?.label ?? "机构"} · {org.slug}</span>
        </div>
        {org.verified ? <VerifyBadge kind={org.kind} /> : null}
      </div>
      {org.intro ? <p className="lm-v31-org-intro">{org.intro}</p> : null}
      {org.verified ? (
        <details className="lm-v31-org-source">
          <summary className="lm-meta"><IconInfo size={16} aria-hidden />认证说明</summary>
          <p className="lm-meta">认证仅代表身份核验，站内不提供交易担保。</p>
        </details>
      ) : null}
    </section>
  );
}
