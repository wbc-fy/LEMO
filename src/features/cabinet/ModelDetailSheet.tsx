"use client";

/**
 * 藏品详情抽屉（点击实体卡片进入）。
 * 全屏展示，照片相册位于留言区上方。
 * 批次3：own 模式（/cabinet）解禁编辑与删除；public 只读浏览（/u/[handle]）不显示动作。
 * 批次14：own 模式加「分享这件展品」——确认服务器存在该藏品后展示 /u/[handle]/collectibles/[id]
 *   详情页链接（落点页见该路由；探测与页面共用同一读取口，判定不会两侧漂移）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 *
 * 批次13④ 多图展示（「图片显示不全」根治 + 多图浏览）：
 * - 主图、占位与缩略条共用固定尺寸的展示区，原图等比完整显示。
 * - 多图缩略条（横滚，点击切换主图，aria-pressed 当前项）——photos 三档派生的
 *   640x0 小图；单图/无图不渲染缩略条；
 * - 主图点击 → Lightbox 全屏**原图**（urlFull 档，「查看原图」语义；多图左右切换
 *   与主图共享索引）。
 * - 批次14 切换提速：主图 `eager`（当帧内容不该 lazy）+ 展示档预取（仅相邻两张；原图永不预取）；
 * - 数据面：photos（getOwnedModels 三档派生）优先；本地副本/mock 行无 photos 但
 *   cover.url 有值 → 合成单图（urlFull=cover.url，dataURL/原图直链通吃）。
 */
import ClaimLink from "@/features/copyright/ClaimLink";
import ReviewImage from "@/components/ui/ReviewImage";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { cardPhoto } from "@/lib/cardPhoto";
import { useContext, useEffect, useMemo, useState } from "react";
import { JournalContext } from "./JournalContext";
import dynamic from "next/dynamic";
import StageAction from "./StageAction";
import { SameKitActions } from "./SameKit";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import Sheet from "@/components/ui/Sheet";
import styles from "./detail.module.css";
import CollectionTagLinks from "./CollectionTagLinks";
import { CabinetKitPicker } from "./CabinetKitPicker";
import { featureFlags } from "@/lib/config";
import { IconMore, IconGallery, IconShare, IconEdit, IconTrash } from "@/components/ui/Icons";
import ItemShare from "./ItemShare";
import { AlbumLeadProvider, useAlbumLead } from "./AlbumLead";
import ModelAlbum from "./ModelAlbum";
import { useAuth } from "@/features/auth/useAuth";
import { currentDisplayUrl } from "@/lib/cabinetPhotos";
import { preloadPhotoTiers } from "@/lib/image";
import type { ModelPhoto, OwnedModel } from "@/lib/types";
import { formatDate } from "@/lib/utils";

// 为留言区单独提供加载边界，首访等待分包时保持抽屉和系统返回记录挂载。
const Guestbook = dynamic(() => import("./Guestbook"), { loading: () => null });

interface ModelDetailSheetProps {
  model: OwnedModel | null;
  onClose: () => void;
  /** 批次3：own 模式可编辑/删除（public 浏览模式留空 = 只读） */
  canEdit?: boolean;
  featured: string[];
  onFeatured: (ids: string[]) => void;
  onKitUpdated?: (item: OwnedModel) => void;
  onEdit?: (model: OwnedModel) => void;
  onDelete?: (model: OwnedModel) => void;
}

export default function ModelDetailSheet(props: ModelDetailSheetProps) {
  return <AlbumLeadProvider key={(props.model?.ownerId ?? "") + ":" + props.model?.id + ":" + !!props.canEdit}><Detail {...props} /></AlbumLeadProvider>;
}

function Detail({
  model,
  onClose,
  canEdit,
  featured,
  onFeatured,
  onKitUpdated,
  onEdit,
  onDelete,
}: ModelDetailSheetProps) {
  /* 当前主图索引（多图切换；切换藏品时重置） */
  const [linkRevision, bumpLinks] = useState(0);
  const [idx, setIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { user } = useAuth();

  const modelId = model?.id ?? null;
  const tags = useContext(JournalContext)?.state.tags[modelId ?? ""];
  useEffect(() => {
    setSharing(false);
    setIdx(0);
    setLightboxOpen(false);
  }, [modelId]);

  /* 展示图集：photos 三档派生优先；本地副本/mock 行回落 cover.url 合成单图 */
  const lead = useAlbumLead()?.photos;
  const photos = useMemo<ModelPhoto[]>(() => {
    if (!model) return [];
    if (lead?.length) return lead;
    if (model.photos?.length) return model.photos;
    if (model.cover?.url) {
      const u = model.cover.url;
      return [{ filename: model.cover.photo ?? "", url: u, urlLg: u, urlFull: u }];
    }
    return [];
  }, [model, lead]);
  const leadKey = lead?.map(p => p.filename).join(",");
  useEffect(() => { setIdx(0); }, [leadKey]);
  const safeIdx = photos.length ? Math.min(Math.max(idx, 0), photos.length - 1) : 0;
  const main = photos[safeIdx];
  /* 主图 cover 对象：选中图 urlLg（1080x0 详情档）盖在藏品渐变上；无图 = 原 cover 渐变 */
  const mainCover = model
    ? main
      ? { ...model.cover, url: currentDisplayUrl(main.urlLg) }
      : model.cover
    : null;

  /* 只预取相邻展示档，原图留给灯箱。 */
  useEffect(() => {
    if (photos.length < 2) return;
    const n = photos.length;
    // WebP 的展示档就是原图，避免打开抽屉即额外下载两张原片。
    const neighbors = [photos[(safeIdx + 1) % n], photos[(safeIdx - 1 + n) % n]];
    preloadPhotoTiers(neighbors.filter(p => p.urlLg !== p.urlFull).map(p => currentDisplayUrl(p.urlLg)));
  }, [photos, safeIdx]);

  const thumbnails = photos.length > 1 ? (
    <div
      className={`lm-row ${styles.thumbnails}`}
      role="tablist"
      aria-label="藏品图片列表"
    >
      {photos.map((p, i) => (
        <button
          key={p.filename || i}
          type="button"
          role="tab"
          aria-selected={i === safeIdx}
          aria-label={`查看第 ${i + 1} 张图${i === safeIdx ? "（当前）" : ""}`}
          onClick={() => {
            setIdx(i);
          }}
          style={{
            width: 56,
            height: 56,
            flex: "none",
            borderRadius: 10,
            overflow: "hidden",
            padding: 0,
            cursor: "pointer",
            border: i === safeIdx ? "2px solid var(--lemo-primary)" : "2px solid transparent",
            background: "var(--lemo-surface-soft)",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 640x0 thumb 直吃（三档派生已是省流档） */}
          <ReviewImage src={p.urlLg === main?.urlLg && p.url === p.urlLg ? p.urlLg : cardPhoto(p.url, "owned_models")} alt="" loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        </button>
      ))}
    </div>
  ) : null;

  return (
    <Sheet open={Boolean(model)} onClose={onClose} title="藏品详情" full dismissFromFull toggleOnGrip={false}
      className={`${styles.detail} ${styles.full}`}
      hideClose
      headerExtra={canEdit && model && (
          <Menu.Root>
            <Menu.Trigger className={`lm-icon-btn ${styles.more}`} aria-label="更多藏品操作">
              <IconMore size={18} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content className={`lm-choice-menu ${styles.actions}`} align="end" sideOffset={4} collisionPadding={12} aria-label="藏品操作">
                <Menu.Item className="lm-choice-item" onSelect={() => onEdit?.(model)}>
                  <IconEdit size={17} />编辑
                </Menu.Item>
                <StageAction inMenu model={model} ids={featured} onChange={onFeatured} onPhoto={onEdit} />
                <Menu.Item className="lm-choice-item" disabled={sharing || !model.isPublic || !!model.reviewKey} onSelect={() => setSharing(true)}>
                  <IconShare size={17} />{sharing ? "准备中…" : model.reviewKey ? "分享（审核中）" : !model.isPublic ? "分享（需先编辑为公开展示）" : "分享"}
                </Menu.Item>
                <Menu.Item className="lm-choice-item" onSelect={() => onDelete?.(model)}>
                  <IconTrash size={17} />删除
                </Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
      )}
    >
      {model ? (
        <div className={styles.layout} data-detail-scroll onScroll={({ currentTarget }) => {
          currentTarget.toggleAttribute("data-scrolled", currentTarget.scrollTop > 0);
        }}>
          <div className={styles.reading}>
          <div className={styles.media}>
          <div className={`lm-photo-frame ${styles.photo}`} data-drawer-pull data-drawer-action
            onDragStart={event => event.preventDefault()}>
            <Cover
              key={model.id}
              cover={mainCover}
              artSize={52}
              rounded
              height="100%"
              fit="contain"
              eager
              onClick={main ? () => setLightboxOpen(true) : undefined}
            />
            {!main && onEdit ? (
              <button type="button" className={styles.supply} onClick={() => onEdit(model)}>
                <IconGallery size={17} />补充照片
              </button>
            ) : null}
          </div>
          </div>
          <section className={styles.record} data-drawer-pull>
            <h3 aria-live="polite">{model.modelName}</h3>
            {canEdit && <small>{!model.isPublic ? "仅自己可见" : model.reviewKey ? "尚未公开" : "公开展示"}</small>}
            {model.craftNote && <p><strong>心得</strong>{model.craftNote}</p>}
            {canEdit && model.note && <p><strong>心得 · 仅自己可见</strong>{model.note}</p>}
            <dl className={styles.facts}>
              <div><dt>品牌</dt><dd>{model.brand || "—"}</dd></div>
              {canEdit && <div><dt>入手价</dt><dd>{model.price != null ? "¥" + model.price : "—"}</dd></div>}
              <div><dt>入柜日期</dt><dd>{formatDate(model.addedAt).replaceAll("-", ".")}</dd></div>
            </dl>
            {thumbnails}
          </section>
          {!!tags?.length && <small>{tags.map(tag => "#" + tag).join("　")}</small>}
          <CollectionTagLinks renderSameKit={canEdit ? undefined : kit => <SameKitActions kit={kit} />} key={model.id + model.baseUpdated + JSON.stringify(model.marketPartIds) + linkRevision} model={model} loadParts={featureFlags.modPartsIndex} picker={featureFlags.modPartsIndex && canEdit && user?.id === model.ownerId && (
            <CabinetKitPicker key={model.id} model={model} onUpdated={item => { bumpLinks(n => n + 1); onKitUpdated?.(item); }} />
          )} />
          {model.isPublic&&!model.reviewKey&&<ClaimLink kind="owned_models" target={model.id} owner={model.ownerId}/>}
          <ModelAlbum key={model.ownerId + model.id} model={model} editable={!!canEdit} onEdit={onEdit} />
          {model.isPublic && !model.reviewKey && <Guestbook key={model.ownerId + ":" + model.id} modelId={model.id} ownerId={model.ownerId} />}
          </div>
        </div>
      ) : null}

      {/* 灯箱叠在抽屉之上（z 95/96 > Sheet 90/91，lightbox.css 层序注释）；
          Esc 只关最顶层灯箱（Radix DismissableLayer 栈语义），抽屉保留 */}
      {sharing && model && <ItemShare model={model} close={() => setSharing(false)} />}
      <Lightbox
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        images={photos.map((p) => p.urlFull)}
        index={safeIdx}
        onIndexChange={setIdx}
        alt={model ? `藏品 ${model.modelName} 原图` : "藏品原图"}
      />
    </Sheet>
  );
}
