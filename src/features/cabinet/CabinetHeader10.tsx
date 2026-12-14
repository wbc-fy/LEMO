"use client";

import { useEffect, useState, type ReactNode } from "react";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconChevronRight, IconGallery, IconPlus, IconCabinet } from "@/components/ui/Icons";
import FollowButton from "@/features/profile/FollowButton";
import { cabinetStatusMeta } from "@/lib/config";
import type { OwnedModel, User } from "@/lib/types";
import { IconSliders } from "@/components/ui/Icons";
import { storageGet, storageSet } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { coverSource, exhibition, featuredIds } from "./featured";
import FeaturedPicker from "./FeaturedPicker";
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
  const [start, setStart] = useState<{ x: number; y: number }>();
  const [picking, setPicking] = useState(false);
  const [pins, setPins] = useState<string[]>([]);
  const [whole, setWhole] = useState<string[]>([]);
  const { show: notify } = useToast();
  const key = add ? "lemo.cabinet.featured.v1." + owner.id : "";
  useEffect(() => {
    setPins(key ? storageGet<string[]>(key, []) : []);
    setWhole(key ? storageGet<string[]>(key + ".whole", []) : []);
  }, [key]);
  const ids = featuredIds(pins, models);
  const photos = exhibition(models, ids, failed);
  function save(ids: string[]) {
    setPins(ids);
    setSelected("");
    setPicking(false);
    requestAnimationFrame(() => window.scrollTo({ top: 0 }));
    notify(
      storageSet(key, ids)
        ? ids.length
          ? "镇柜作品已保存在本机"
          : "已恢复自动展示"
        : "浏览器存储不可用，仅本次生效",
    );
  }
  const index = Math.max(
    0,
    photos.findIndex((m) => m.id === selected),
  );
  const current = photos[index];
  const url = current && coverSource(current);
  const image = current?.photos?.find((p) => p.url === url)?.urlLg || url;
  const full = current && Array.isArray(whole) && whole.includes(current.id);
  function toggleFit() {
    const visible = new Set(models.map((m) => m.id));
    const previous = Array.isArray(whole) ? whole.filter((id) => visible.has(id)) : [];
    const next = full ? previous.filter((id) => id !== current.id) : [...previous, current.id];
    setWhole(next);
    if (key && !storageSet(key + ".whole", next)) notify("浏览器存储不可用，仅本次生效");
  }
  const tabs = [
    ...(worksCount === undefined ? [] : [["works", "设计作品", worksCount] as const]),
    ["physical", "实体收藏", totalBoxes],
    ["virtual", "虚拟收藏", virtualCount],
    ["sets", "收藏集", setsCount],
  ] as const;
  const turn = (step: number) => setSelected(photos[(index + step + photos.length) % photos.length].id);
  // 镇柜作品属于整个展柜，分区只切换下方列表。
  const show = !manage && !!(current || add);
  return (
    <>
      <section
        className={s.hero}
        data-expanded={!!show}
        aria-label="展柜资料"
        onTouchStart={(e) => setStart({ x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          if (!start) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (show && photos.length > 1 && Math.abs(dx) > Math.max(65, Math.abs(dy))) turn(dx < 0 ? 1 : -1);
          setStart(undefined);
        }}
      >
        {show && full && <img className={s.ambient} src={image} alt="" />}
        {show ? (
          <img
            key={image}
            className={s.picture}
            data-whole={!!full}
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
            <div className={s.caption}>
              <div className={s.kicker}>{current ? "镇柜之作" : "展柜示例"}</div>
              {current && (
                <div className={s.pager} role="group" aria-label="作品浏览">
                  <button type="button" className={s.fit} onClick={toggleFit} aria-pressed={!!full}>
                    {full ? "铺满" : "全图"}
                  </button>
                  {photos.length > 1 && (
                    <>
                      <button type="button" aria-label="上一件镇柜作品" onClick={() => turn(-1)}>
                        <IconChevronLeft size={17} />
                      </button>
                      <span aria-live="polite">
                        {String(index + 1).padStart(2, "0")}
                        <small> / {String(photos.length).padStart(2, "0")}</small>
                      </span>
                      <button type="button" aria-label="下一件镇柜作品" onClick={() => turn(1)}>
                        <IconChevronRight size={17} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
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
                  <IconCabinet size={17} />
                  查看藏品
                </button>
              )}
              {current && (
                <button type="button" onClick={() => onStudio(current)}>
                  <IconGallery size={17} />
                  海报工坊
                </button>
              )}
            </div>
          </div>
        )}
      </section>
      <div className={s.navigation}>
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
        {show && add && current && (
          <button type="button" className={s.arrange} onClick={() => setPicking(true)}>
            <IconSliders size={15} />
            布展
          </button>
        )}
      </div>
      {picking && show && add && (
        <FeaturedPicker models={models} initial={ids} onSave={save} onClose={() => setPicking(false)} />
      )}
    </>
  );
}
