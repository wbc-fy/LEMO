"use client";
import { featureFlags } from "@/lib/config";

import { navigateFromLayer } from "@/components/ui/useBackLayer";

import { useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useToast } from "@/components/ui/Toast";
import Sheet from "@/components/ui/Sheet";
import AvatarLink from "@/components/ui/AvatarLink";
import { IconChevronLeft, IconChevronRight, IconGallery, IconPlus, IconForward, IconShare } from "@/components/ui/Icons";
import FollowButton from "@/features/profile/FollowButton";
import type { OwnedModel, User } from "@/lib/types";
import { storageGet, storageSet } from "@/lib/utils";
import { coverSource, exhibition } from "./featured";
import s from "./gallery.module.css";
import dynamic from "next/dynamic";
const PrintSheet=dynamic(()=>import("./PrintSheet"),{ssr:false});
import {confirmAction} from "@/components/ui/ActionDialog";
import {JournalContext} from "./Journal";
import {Settings,cabinetName,intro,stageStyle} from "./ExhibitTools";
import {ShareExtras} from "./CabinetExport";
import {IconEdit,IconPlay} from "@/components/ui/Icons";
import Lightbox from "@/components/ui/Lightbox";
import {useAuth} from "@/features/auth/useAuth";

interface Props {
  preview?:()=>void;
  leavePreview?:()=>void;
  owner: User;
  models: OwnedModel[];
  ids: string[];
  preferenceKey: string;
  totalBoxes: number;
  virtualCount: number;
  setsCount: number;
  likes?: number;
  onShare: () => Promise<void>;
  toolbar?: ReactNode;
  treasures?: ReactNode;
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
  preferenceKey: key,
  totalBoxes,
  virtualCount,
  setsCount,
  likes,
  onShare,
  toolbar, treasures, preview, leavePreview,
  section,
  onSection,
  onDetail,
  add,
  onStudio,
}: Props) {
  const { show: notify } = useToast();
  const c=useContext(JournalContext)!;
  const {user}=useAuth();
  const [settings,edit]=useState(false);
  const [viewer,watch]=useState(false);
  const [small,setSmall]=useState(true);
  const [sample, setSample] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [poster,print]=useState<"wall"|"three">();
  const [mobileBar, setMobileBar] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 959px)");
    const sync = () => {setSmall(mobile.matches);setMobileBar(mobile.matches ? document.getElementById("cabinet-actions") : null)};
    sync();
    mobile.addEventListener("change", sync);
    return () => mobile.removeEventListener("change", sync);
  }, []);
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [start, setStart] = useState<{ x: number; y: number }>();
  const [localFit, setWhole] = useState<string[]>();
  const whole = c.status==="local" ? localFit : add ? c.state.whole : localFit??c.state.whole;
  const blocked=!!add&&c.status!=="synced"&&c.status!=="local";
  const problem=blocked&&c.status!=="saving"&&c.status!=="loading";
  useEffect(() => {
    setWhole(key && c.status==="local" ? storageGet<string[]>(key + ".whole", []) : undefined);
  }, [key,c.status]);
  const photos = exhibition(models, ids, failed);
  const index = Math.max(
    0,
    photos.findIndex((m) => m.id === selected),
  );
  const current = photos[index];
  const url = current && coverSource(current);
  const art=current&&ids.includes(current.id)?c.state.art[current.id]:undefined;
  const image = art?.banner || current?.photos?.find((p) => p.url === url)?.urlLg || url;
  const full = current && Array.isArray(whole) && whole.includes(current.id);
  function toggleFit() {
    const visible = new Set(models.map((m) => m.id));
    const previous = Array.isArray(whole) ? whole.filter((id) => visible.has(id)) : [];
    const next = full ? previous.filter((id) => id !== current.id) : [...previous, current.id];
    if(add&&c.status!=="local"){c.save({whole:next});return}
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
  async function sendCabinet() {
    if (c.status === "local" || ["localhost", "127.0.0.1"].includes(location.hostname)) {
      setSample(v => !v);
      return;
    }
    const title = cabinetName(c) + " · 乐模";
    const url = new URL("/u/" + encodeURIComponent(owner.handle) + "/cabinet", location.origin).href;
    const data = { title, text: "来看看「" + cabinetName(c) + "」里的模型收藏", url };
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
        await navigator.share(data);
        setSharing(false);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    await onShare();
  }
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
  const follow = !add && !leavePreview && <FollowButton profileUserId={owner.id} compact />;
  return (
    <>
      {mobileBar && createPortal(
        <div className={s.actions} role="group" aria-label="展柜操作">{share}{addButton}{follow}</div>,
        mobileBar,
      )}
      {problem&&<div className={s.shareList} role="alert"><button type="button" onClick={()=>setSharing(true)}>展柜未同步，查看并处理</button></div>}
      {settings&&<Settings c={c} close={()=>edit(false)}/>}
      {viewer&&<Lightbox open images={photos.map(m=>(ids.includes(m.id)&&c.state.art[m.id]?.banner)||coverSource(m)!)} index={index} alt={current.modelName} onIndexChange={i=>{if(photos[i])setSelected(photos[i].id)}} onClose={()=>watch(false)}/>}
      {poster && <PrintSheet c={c} wall={poster==="wall"} close={()=>{print(undefined);setSharing(true)}}/>}
      {sharing && (
        // 入柜提示也使用 Radix 浮层。焦点在分享抽屉内时，Esc 应始终能关闭它。
        <div style={{ display: "contents" }} onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) setSharing(false);
        }}>
        <Sheet open title="分享展柜" onClose={() => setSharing(false)}>
          <div className={s.shareList}>
            {blocked&&<p role="status" className={s.hint}>{c.status==="import"?"发现此账号在本机保存的旧展柜。确认同步后，已选为公开的内容会出现在分享链接中。":c.status==="conflict"?"本机与云端有不同的展柜资料。选择本机版会将标为公开的内容发布给访客。":c.status==="invalid"?"档案过大或格式无效，请精简图片后重试。":problem?"同步失败，原链接仍展示上次同步的公开内容。":"展柜同步中…"}</p>}
            {problem&&((c.status==="conflict"||c.status==="import")?<>
              <button type="button" onClick={async()=>{if(await confirmAction("采用云端版本","将放弃本机待同步的修改，继续吗？"))c.resolve(false)}}>{c.status==="import"?"从空白档案开始":"采用云端版本"}</button>
              <button type="button" onClick={async()=>{if(await confirmAction("采用本机版本","将替换云端展柜资料，公开名称、介绍、标签、展台构图、图鉴、虚拟型号、镇柜之宝及已设为公开的故事、日志和收藏集，继续吗？"))c.resolve(true)}}>采用本机版本并同步</button>
            </>:<button type="button" onClick={c.retry}>重试同步</button>)}
            {preview&&<button disabled={blocked} type="button" onClick={()=>{setSharing(false);preview()}}><IconPlay size={18}/>预览访客视角</button>}
            {leavePreview?<button type="button" onClick={()=>{setSharing(false);leavePreview()}}><IconChevronLeft size={19}/>返回我的展柜</button>:!add&&user?.id===owner.id?<button type="button" onClick={()=>navigateFromLayer("/cabinet")}><IconChevronLeft size={19}/>返回我的展柜</button>:null}
            <button type="button" disabled={blocked || !owner.handle} onClick={sendCabinet}>
              <IconShare size={19} />分享给好友
            </button>
            {sample && <div className={s.sample}>
              {image && <img src={image} alt="" />}
              <strong>{cabinetName(c)}</strong>
              <span>{c.data.modelsTotal + c.data.virtualTotal} 件收藏 · 乐模 LEMO</span>
              <small>分享样式预览 · 本机地址仅供调试，未发送</small>
            </div>}
            <button type="button" disabled={blocked} onClick={() => { setSharing(false); void onShare(); }}>
              <IconForward size={19} />复制展柜链接
            </button>
            {featureFlags.cabinetPosters && current && (
              <button type="button" onClick={() => { setSharing(false); onStudio(current); }}>
                <IconGallery size={19} />海报工坊
              </button>
            )}
            {featureFlags.cabinetPosters && add && <>
              <button type="button" disabled={blocked} onClick={()=>{setSharing(false);print("three")}}><IconGallery size={19}/>人生三柜海报</button>
              <button type="button" disabled={blocked} onClick={()=>{setSharing(false);print("wall")}}><IconGallery size={19}/>全柜合影</button>
            </>}
            {add&&<ShareExtras key={owner.id} c={c} current={current}/>}
            {add && <p className={s.hint}>{c.status==="local"?"离线预览仅在本机生效。":"访客预览与分享使用同一公开页面。"}公开心得会随藏品展示。入手价、私人心得和私密日志仅自己可见。</p>}
          </div>
        </Sheet>
        </div>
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
            style={full?undefined:stageStyle(art,small)}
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
            disabled={!!add && !c.ready}
            onClick={toggleFit}
          />
        )}
        <div className={s.bar}>
          <AvatarLink handle={owner.handle} cover={owner.avatar} name={owner.name} size={38} artSize={22} />
          <div className={s.identity}>
            <button className={s.name} type="button" disabled={!!add&&!c.ready} aria-label={add?"编辑展柜信息":"关于展柜"} onClick={()=>edit(true)}>
              <strong>{cabinetName(c)}</strong>{add&&<IconEdit size={14}/>}
            </button>
            {intro(c)&&<span className={s.intro}>{intro(c)}</span>}
            <span>
              {owner.handle && "@" + owner.handle}
              {!!owner.stats?.followers && "　" + owner.stats.followers + " 粉丝"}
              {!!likes && "　" + likes + " 获赞"}
            </span>
          </div>
          {current&&<button type="button" aria-label="沉浸欣赏" className={s.expandArt} onClick={()=>watch(true)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/></svg>
          </button>}
          {!mobileBar && <div className={s.actions} role="group" aria-label="展柜操作">{share}{follow}</div>}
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
      {treasures}
      <div className={s.dock} data-cabinet-dock>
      <div className={s.navigation}>
        <div className={s.tabs} role="tablist" aria-label="展柜分区">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => onSection(key)}
            >
              {label}

            </button>
          ))}
        </div>
      </div>
      {toolbar}
      {!mobileBar && addButton}
      </div>
    </>
  );
}
