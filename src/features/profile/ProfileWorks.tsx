"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import { IconGrid } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonGrid } from "@/components/ui/States";
import ModPartCard from "@/features/modparts/ModPartCard";
import { listModPartsPage, type ModPartPage } from "@/lib/api/modparts";
import type { ModPart } from "@/lib/types";

const mediaOptions = [
  { key: "all", label: "全部作品" },
  { key: "model", label: "3D 体验" },
  { key: "photos", label: "图文展示" },
] as const;

type MediaKey = (typeof mediaOptions)[number]["key"];
type WorkPage = { parts: ModPart[]; page: number; pages: number };

export default function ProfileWorks({
  authorId,
  firstPage,
  canManage = false,
}: {
  authorId: string;
  firstPage: ModPartPage | null;
  canManage?: boolean;
}) {
  const [media, setMedia] = useState<MediaKey>("all");
  const [results, setResults] = useState<Partial<Record<MediaKey, WorkPage>>>(() =>
    firstPage ? { all: { parts: firstPage.parts, page: firstPage.page, pages: firstPage.totalPages } } : {},
  );
  const [errors, setErrors] = useState<Partial<Record<MediaKey, boolean>>>({});
  const pending = useRef(new Set<MediaKey>());
  const [loading, setLoading] = useState<MediaKey[]>([]);
  const active = results[media];
  const pull = async (key: MediaKey, page: number) => {
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setLoading((old) => [...old, key]);
    setErrors((old) => ({ ...old, [key]: false }));
    try {
      const next = await listModPartsPage({
        authorId,
        media: key === "all" ? undefined : key,
        page,
        perPage: firstPage?.perPage,
        strict: true,
      });
      setResults((old) => {
        const existing = page === 1 ? [] : old[key]?.parts ?? [];
        const items = new Map(existing.map((part) => [part.id, part]));
        for (const part of next.parts) items.set(part.id, part);
        return { ...old, [key]: { parts: [...items.values()], page: next.page, pages: next.totalPages } };
      });
    } catch {
      setErrors((old) => ({ ...old, [key]: true }));
    } finally {
      pending.current.delete(key);
      setLoading((old) => old.filter((item) => item !== key));
    }
  };

  return (
    <div className="lm-col lm-v3-profile__panels">
      <ChipRow
        items={[...mediaOptions]}
        activeKey={media}
        ariaLabel="按作品形式筛选"
        onChange={(value) => {
          const key = mediaOptions.find((item) => item.key === value)?.key;
          if (!key) return;
          setMedia(key);
          if (!results[key]) void pull(key, 1);
        }}
      />
      {canManage ? <Link className="lm-btn lm-btn--secondary" href="/me/parts">管理设计作品</Link> : null}
      {active?.parts.length ? (
        <div className="lm-v3-profile__works">
          {active.parts.map((part) => <ModPartCard key={part.id} part={part} />)}
        </div>
      ) : loading.includes(media) ? (
        <SkeletonGrid count={4} ratio="4-5" />
      ) : !errors[media] ? (
        <EmptyState
          icon={<IconGrid size={40} strokeWidth={1.5} />}
          text={media === "all" ? "还没有公开设计作品" : "暂时没有这种形式的作品"}
          action={canManage && media === "all" ? <Link className="lm-btn lm-btn--primary" href="/publish/mod-part">发布改件</Link> : undefined}
        />
      ) : null}
      {errors[media] ? (
        <ErrorBox desc="作品加载失败" onRetry={() => void pull(media, active ? active.page + 1 : 1)} />
      ) : active && active.page < active.pages ? (
        <Button variant="secondary" loading={loading.includes(media)} onClick={() => void pull(media, active.page + 1)}>
          加载更多作品
        </Button>
      ) : null}
    </div>
  );
}
