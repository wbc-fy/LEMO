"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import Sheet from "@/components/ui/Sheet";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconChevronRight, IconGallery, IconPlus, IconForward, IconGlobe } from "@/components/ui/Icons";
import FollowButton from "@/features/profile/FollowButton";
import type { OwnedModel, User } from "@/lib/types";
import { IconSliders } from "@/components/ui/Icons";
import { storageGet, storageSet } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { coverSource, exhibition } from "./featured";
import FeaturedPicker from "./FeaturedPicker";
import s from "./gallery.module.css";

interface Props {
  owner: User;
  models: OwnedModel[];
  ids: string[];
  onPins: (ids: string[]) => void;
  preferenceKey: string;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  likes?: number;
  onShare: () => Promise<void>;
  toolbar?: ReactNode;
  section: string;
  onSection: (key: string) => void;
  onDetail: (model: OwnedModel) => void;
  add?: () => void;
  onStudio: (model: OwnedModel) => void;
}

export default function CabinetHeader10({
  owner,
  models,
  ids,
  onPins,
  preferenceKey: key,
  totalBoxes,
  virtualCount,
  setsCount,
  likes,
  onShare,
  toolbar,
  section,
  onSection,
  onDetail,
  add,
  onStudio,
}: Props) {
  const [sharing, setSharing] = useState(false);
  const [mobileBar, setMobileBar] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 959px)");
    const sync = () => setMobileBar(mobile.matches ? document.getElementById("cabinet-actions") : null);
    sync();
    mobile.addEventListener("change", sync);
    return () => mobile.removeEventListener("change", sync);
  }, []);
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [start, setStart] = useState<{ x: number; y: number }>();
  const [picking, setPicking] = useState(false);
  const [whole, setWhole] = useState<string[]>([]);
  const { show: notify } = useToast();
  useEffect(() => {
    setWhole(key ? storageGet<string[]>(key + ".whole", []) : []);
  }, [key]);
  const photos = exhibition(models, ids, failed);
  function save(ids: string[]) {
    onPins(ids);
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
    ["physical", "实体收藏", totalBoxes],
    ["virtual", "虚拟收藏", virtualCount],
    ["sets", "收藏集", setsCount],
  ] as const;
  const turn = (step: number) => setSelected(photos[(index + step + photos.length) % photos.length].id);
  // 镇柜作品属于整个展柜，分区只切换下方列表。
  const show = !!(current || add);
  const share = (
    <button type="button" className={s.share} onClick={() => setSharing(true)}>
      <IconForward size={18} />分享
    </button>
  );
  const addButton = add && current && (
    <button type="button" className={s.enter} onClick={add}>
      <IconPlus size={17} />入柜
    </button>
  );
  const follow = !add && <FollowButton profileUserId={owner.id} compact />;
  return (
    <>
      {mobileBar && createPortal(
        <div className={s.actions} role="group" aria-label="展柜操作">{share}{addButton}{follow}</div>,
        mobileBar,
      )}
      {sharing && (
        <Sheet open title="分享展柜" onClose={() => setSharing(false)}>
          <div className={s.shareList}>
            {add && owner.handle && (
              <Link href={"/u/" + encodeURIComponent(owner.handle) + "/cabinet"} aria-label="公开版">
                <IconGlobe size={19} />预览公开版
              </Link>
            )}
            <button type="button" onClick={() => { setSharing(false); void onShare(); }}>
              <IconForward size={19} />复制展柜链接
            </button>
            {current && (
              <button type="button" onClick={() => { setSharing(false); onStudio(current); }}>
                <IconGallery size={19} />海报工坊
              </button>
            )}
            {add && <p className={s.hint}>布展顺序仅保存在本机，公开链接按默认顺序展示。</p>}
          </div>
        </Sheet>
      )}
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
        {show && current && (
          <button
            className={s.fit}
            type="button"
            aria-label={full ? "铺满" : "全图"}
            title={full ? "铺满" : "全图"}
            aria-pressed={!!full}
            onClick={toggleFit}
          />
        )}
        <div className={s.bar}>
          <AvatarLink handle={owner.handle} cover={owner.avatar} name={owner.name} size={38} artSize={22} />
          <div className={s.identity}>
            <strong>{owner.name}的展柜</strong>
            <span>
              {owner.handle && "@" + owner.handle}
              {!!owner.stats?.followers && "　" + owner.stats.followers + " 粉丝"}
              {!!likes && "　" + likes + " 获赞"}
            </span>
          </div>
          {!mobileBar && <div className={s.actions} role="group" aria-label="展柜操作">{share}{follow}</div>}
          {add && current && (
            <button type="button" className={s.arrange} onClick={() => setPicking(true)}>
              <IconSliders size={15} />布展
            </button>
          )}
        </div>
        {show && (
          <div className={s.content}>
            <div className={s.caption}>
              <div className={s.kicker}>{current ? "镇柜之作" : "展柜示例"}</div>
              {current ? (
                <>
                  <h1>
                    <button type="button" onClick={() => onDetail(current)} title="查看藏品">
                      <span>{current.modelName}</span><IconChevronRight size={18} />
                    </button>
                  </h1>
                  {current.craftNote && <p>{current.craftNote}</p>}
                </>
              ) : (
                <>
                  <h1>你的第一件镇柜之作</h1>
                  <p>选一张模型照片，试试入柜效果</p>
                  {add && <button type="button" className={s.enter} onClick={add}><IconPlus size={18} />拍照入柜</button>}
                </>
              )}
            </div>
            <div className={s.tools}>
              {current && photos.length > 1 && (
                <div className={s.pager} role="group" aria-label="作品浏览">
                  <button type="button" aria-label="上一件镇柜作品" onClick={() => turn(-1)}>
                    <IconChevronLeft size={18} />
                  </button>
                  <span aria-live="polite">
                    {String(index + 1).padStart(2, "0")} / {String(photos.length).padStart(2, "0")}
                  </span>
                  <button type="button" aria-label="下一件镇柜作品" onClick={() => turn(1)}>
                    <IconChevronRight size={18} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
      <div className={s.dock}>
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
      </div>
      {toolbar}
      {!mobileBar && addButton}
      </div>
      {picking && show && add && (
        <FeaturedPicker models={models} initial={ids} onSave={save} onClose={() => setPicking(false)} />
      )}
    </>
  );
}
