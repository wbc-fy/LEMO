"use client";

import { useState, type ReactNode } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconChevronRight, IconGallery, IconPlus } from "@/components/ui/Icons";
import FollowButton from "@/features/profile/FollowButton";
import { cabinetStatusMeta } from "@/lib/config";
import type { OwnedModel, User } from "@/lib/types";
import s from "./gallery.module.css";

interface Props {
  owner: User;
  models: OwnedModel[];
  worksCount?: number;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  likes?: number;
  actions?: ReactNode;
  section: string;
  onSection: (key: string) => void;
  onDetail: (model: OwnedModel) => void;
  add?: () => void;
  manage: boolean;
  onStudio: (model: OwnedModel) => void;
}

export default function CabinetHeader10({
  owner,
  models,
  worksCount,
  totalBoxes,
  virtualCount,
  setsCount,
  likes,
  actions,
  section,
  onSection,
  onDetail,
  add,
  manage,
  onStudio,
}: Props) {
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [start, setStart] = useState<number>();
  const src = (m: OwnedModel) => m.cover.url || m.photos?.[0]?.url;
  const photos = models.filter((m) => src(m) && !failed.includes(src(m)!));
  // 演示展柜优先采用横幅样片。用户刚入柜的真图优先于所有示例。
  const featured = photos.findIndex((m) => src(m) === "/cabinet/comet.webp");
  if (featured > 0 && photos.every((m) => /^om\d+$/.test(m.id)))
    photos.unshift(...photos.splice(featured, 1));
  const index = Math.max(
    0,
    photos.findIndex((m) => m.id === selected),
  );
  const current = photos[index];
  const url = current && src(current);
  const image = current?.photos?.find((p) => p.url === url)?.urlLg || url;
  const tabs = [
    ...(worksCount === undefined ? [] : [["works", "设计作品", worksCount] as const]),
    ["physical", "实体收藏", totalBoxes],
    ["virtual", "虚拟收藏", virtualCount],
    ["sets", "收藏集", setsCount],
  ] as const;
  const turn = (step: number) => setSelected(photos[(index + step + photos.length) % photos.length].id);
  const show = section === "physical" && !manage && !!(current || add);
  return (
    <>
      <section
        className={s.hero}
        data-expanded={!!show}
        aria-label="展柜资料"
        onTouchStart={(e) => setStart(e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - (start ?? e.changedTouches[0].clientX);
          if (show && photos.length > 1 && Math.abs(dx) > 65) turn(dx < 0 ? 1 : -1);
          setStart(undefined);
        }}
      >
        {show ? (
          <img
            key={image}
            className={s.picture}
            src={image || "/cabinet/comet.webp"}
            data-panorama={!image || image === "/cabinet/comet.webp"}
            alt=""
            onError={() => {
              if (url) setFailed((prev) => [...prev, url]);
            }}
          />
        ) : (
          owner.coverUrl && <img className={s.picture} src={owner.coverUrl} alt="" />
        )}
        <div className={s.bar}>
          <AvatarLink handle={owner.handle} cover={owner.avatar} name={owner.name} size={38} artSize={22} />
          <div className={s.identity}>
            <strong>{owner.name}的展柜</strong>
            <span>
              {owner.stats?.followers ?? 0} 粉丝{likes != null ? "　" + likes + " 获赞" : ""}
              {owner.handle ? "　@" + owner.handle : ""}
            </span>
          </div>
          {actions || <FollowButton profileUserId={owner.id} compact />}
        </div>
        {show && (
          <div className={s.content}>
            <div className={s.kicker}>{current ? "镇柜之作" : "展柜示例"}</div>
            <h1>{current ? current.modelName : "你的第一件镇柜之作"}</h1>
            <p>
              {current
                ? [current.brand, cabinetStatusMeta[current.status]?.label].filter(Boolean).join("　/　")
                : "选一张模型照片，试试入柜效果"}
            </p>
            <div className={s.tools}>
              {add && (
                <button type="button" className={s.add} onClick={add}>
                  <IconPlus size={18} />
                  {current ? "入柜" : "拍照入柜"}
                </button>
              )}
              {current && (
                <button type="button" onClick={() => onDetail(current)}>
                  查看藏品
                </button>
              )}
              {current && (
                <button type="button" onClick={() => onStudio(current)}>
                  <IconGallery size={16} />
                  海报工坊
                </button>
              )}
            </div>
          </div>
        )}
        {show && photos.length > 1 && (
          <div className={s.pager}>
            <span>
              {String(index + 1).padStart(2, "0")} / {String(photos.length).padStart(2, "0")}
            </span>
            <button type="button" aria-label="上一件镇柜作品" onClick={() => turn(-1)}>
              <IconChevronLeft size={18} />
            </button>
            <button type="button" aria-label="下一件镇柜作品" onClick={() => turn(1)}>
              <IconChevronRight size={18} />
            </button>
          </div>
        )}
      </section>
      <div className={s.tabs} role="tablist" aria-label="展柜分区">
        {tabs.map(([key, label, n]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => onSection(key)}
          >
            {label}
            <span>{n}</span>
          </button>
        ))}
      </div>
    </>
  );
}
