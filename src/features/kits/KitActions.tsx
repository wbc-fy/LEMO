"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { kitHref } from "@/lib/siteTags";
import { useAuth } from "@/features/auth/useAuth";
import { pocketBuild } from "@/lib/pocketBuild";
import DiscussionLink from "@/features/feed/DiscussionLink";
import Button from "@/components/ui/Button";
import { IconPlus } from "@/components/ui/Icons";
import type { Kit } from "@/lib/types";
import { WishButton } from "./WatchActions";

const AddItemSheet = dynamic(() => import("@/features/cabinet/AddItemSheet"), { ssr: false });

export function KitActions({ kit, owned, onAdded }: {kit:Kit; owned?:boolean; onAdded?:()=>void}) {
  const {user, ready} = useAuth();
  const [owner, setOwner] = useState("");
  const [saved, setSaved] = useState("");
  const added = !!user && saved === user.id;
  return <>
    <WishButton kit={kit} />
    <div className="lm-library-actions">
      {ready && !user ? <Link className="lm-btn lm-btn--primary" href={"/login?returnTo=" + encodeURIComponent(kitHref(kit.id))}>登录后入柜</Link> :
        <Button disabled={!ready || !user} icon={<IconPlus size={17} />} onClick={() => setOwner(user!.id)}>{owned || added ? "再入一盒" : "加入展柜"}</Button>}
      <a className="lm-btn lm-btn--soft" href="#kit-buy">购买渠道</a>
      {!pocketBuild && <DiscussionLink className="lm-btn lm-btn--soft lm-product-discuss">参与评论</DiscussionLink>}
    </div>
    {added && <Link role="status" href="/cabinet" className="lm-library-entry">已保存，查看展柜 →</Link>}
    {user && owner === user.id && <AddItemSheet open ownerId={owner} author={user.name} initialKit={kit}
      onAdded={() => {setSaved(owner); onAdded?.();}} onClose={() => setOwner("")} />}
  </>;
}
