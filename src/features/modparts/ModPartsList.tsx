"use client";

/**
 * 改件索引列表（M0-b）——ModelList 同款三段：SearchInput + ChipRow 筛选 + 瀑布流。
 * 数据由 RSC 一次拉全目录传下来（getModPartCatalog 头注已论证 M0 量级读端 join），
 * 本组件纯本地 useMemo 过滤、零请求。公开只读，不碰登录身份（与 /cabinet 划清）。
 */
import { useMemo, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import { IconGrid } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import ModPartCard from "@/features/modparts/ModPartCard";
import WaterfallFeed from "@/components/post/WaterfallFeed";
import { modPartLicenseMeta } from "@/lib/config";
import type { Kit, ModPart, ModPartLicense } from "@/lib/types";

interface ModPartsListProps {
  parts: ModPart[];
  kits: Kit[];
  /** 深链初始筛选（/mod-parts?kit=<id>，条目页"适配机体"chip 的落点） */
  initialKitId?: string;
  initialKeyword?: string;
}

const ALL = "全部";

export default function ModPartsList({ parts, kits, initialKitId, initialKeyword }: ModPartsListProps) {
  const [keyword, setKeyword] = useState(initialKeyword ?? "");
  const [kitId, setKitId] = useState(
    initialKitId && kits.some((k) => k.id === initialKitId) ? initialKitId : ALL
  );
  const [license, setLicense] = useState<ModPartLicense | typeof ALL>(ALL);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const kitNameById = new Map(kits.map((k) => [k.id, k.name]));
    return (parts ?? []).filter((p) => {
      if (kitId !== ALL && !p.kitIds.includes(kitId)) return false;
      if (license !== ALL && p.license !== license) return false;
      if (!kw) return true;
      return (
        p.title.toLowerCase().includes(kw) ||
        (p.intro ?? "").toLowerCase().includes(kw) ||
        (p.authorName ?? "").toLowerCase().includes(kw) ||
        p.kitIds.some((id) => (kitNameById.get(id) ?? "").toLowerCase().includes(kw))
      );
    });
  }, [parts, kits, keyword, kitId, license]);

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索改件 / 设计师 / 机体…" ariaLabel="搜索改件" />
      <ChipRow
        items={[{ key: ALL, label: ALL }, ...kits.map((k) => ({ key: k.id, label: k.name }))]}
        activeKey={kitId}
        onChange={setKitId}
        ariaLabel="按适配机体筛选"
      />
      <ChipRow
        items={[
          { key: ALL, label: "全部授权" },
          ...(Object.keys(modPartLicenseMeta) as ModPartLicense[]).map((k) => ({
            key: k,
            label: modPartLicenseMeta[k].label,
          })),
        ]}
        activeKey={license}
        onChange={(k) => setLicense(k as ModPartLicense | typeof ALL)}
        ariaLabel="按授权档筛选"
      />
      {filtered.length === 0 ? (
        <EmptyState
          icon={<IconGrid size={40} strokeWidth={1.5} />}
          text={
            (parts?.length ?? 0) === 0
              ? "索引还没有收录改件：设计师入驻与收录正在推进，先回预拼装逛逛。"
              : "没有符合条件的改件：换个机体或授权档试试。"
          }
        />
      ) : (
        <WaterfallFeed>
          {filtered.map((p) => (
            <ModPartCard key={p.id} part={p} />
          ))}
        </WaterfallFeed>
      )}
      <p className="lm-meta" style={{ textAlign: "center" }}>
        改件由设计师自主上传与授权 · 跳转店铺外链指向其站外小店
      </p>
    </div>
  );
}
