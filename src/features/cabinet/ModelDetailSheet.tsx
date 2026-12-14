"use client";

/**
 * 藏品详情抽屉（点击实体卡片进入）。
 * 展示字段：封面大图 / 名称 / 品牌、盒数与入手价格徽标 / 备注 / 制作日志 / 入库时间。
 * 批次3：own 模式（/cabinet）解禁编辑与删除；public 只读浏览（/u/[handle]）不显示动作。
 * 批次14：own 模式加「分享这件展品」——先探服务器有没有行再复制 /u/[handle]/collectibles/[id]
 *   详情页链接（落点页见该路由；探测与页面共用同一读取口，判定不会两侧漂移）。
 * 2026-10 模块化重构自 CabinetView.tsx 拆出，DOM 与文案逐字迁移。
 *
 * 批次13④ 多图展示（「图片显示不全」根治 + 多图浏览）：
 * - 主图**限高自适应完整显示**（批次14 贴吧式整改：旧版 16-9 fit=contain 竖图虽不裁
 *   但被钉死比例框内、两侧大留白又小又「看不全」——maxHeight 变体解除固定比例，
 *   容器高度随图片内容封顶 min(46vh,420px)，渐变底留作 letterbox）；
 * - 多图缩略条（横滚，点击切换主图，aria-pressed 当前项）——photos 三档派生的
 *   640x0 小图；单图/无图不渲染缩略条；
 * - 主图点击 → Lightbox 全屏**原图**（urlFull 档，「查看原图」语义；多图左右切换
 *   与主图共享索引）；批次14 追加右上角「原图」角标（PhotoOriginalAction）把这一层
 *   说明白——默认吃 1080x0 展示档是省流设计，看不见原图入口就等于没有；
 * - 批次14 切换提速：主图 `eager`（当帧内容不该 lazy）+ 展示档预取（相邻两张先行，
 *   用户翻过一张再补齐其余；原图永不预取）；
 * - 数据面：photos（getOwnedModels 三档派生）优先；本地副本/mock 行无 photos 但
 *   cover.url 有值 → 合成单图（urlFull=cover.url，dataURL/原图直链通吃）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Cover from "@/components/ui/Cover";
import Lightbox from "@/components/ui/Lightbox";
import PhotoOriginalAction from "@/components/ui/PhotoOriginalAction";
import Sheet from "@/components/ui/Sheet";
import { useDetailPull } from "./useDetailPull";
import styles from "./detail.module.css";
import { cabinetStatusMeta } from "@/lib/config";
import { IconChevronLeft, IconChevronRight, IconGallery, IconShare } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/features/auth/useAuth";
import { isOwnedModelOnServer } from "@/lib/api";
import { preloadPhotoTiers } from "@/lib/image";
import type { ModelPhoto, OwnedModel } from "@/lib/types";
import { copyText, formatDate } from "@/lib/utils";

interface ModelDetailSheetProps {
  model: OwnedModel | null;
  items: OwnedModel[];
  onSelect: (item: OwnedModel) => void;
  onClose: () => void;
  /** 批次3：own 模式可编辑/删除（public 浏览模式留空 = 只读） */
  canEdit?: boolean;
  onEdit?: (model: OwnedModel) => void;
  onDelete?: (model: OwnedModel) => void;
}

export default function ModelDetailSheet({
  model,
  items,
  onSelect,
  onClose,
  canEdit,
  onEdit,
  onDelete,
}: ModelDetailSheetProps) {
  /* 当前主图索引（多图切换；切换藏品时重置） */
  const pull = useDetailPull();
  const [idx, setIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { user } = useAuth();
  const toast = useToast();
  const modelId = model?.id ?? null;
  const position = items.findIndex(item => item.id === modelId);
  const rail = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = rail.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (list && active) list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
  }, [modelId, pull.full]);

  function selectItem(item: OwnedModel) {
    if (item.id === modelId) return;
    if (content.current?.parentElement) content.current.parentElement.scrollTop = 0;
    setIdx(0);
    onSelect(item);
  }
  /* 用户是否手动翻过图（换藏品时重置）——翻过才补齐其余展示档 */
  const engagedRef = useRef(false);
  useEffect(() => {
    setIdx(0);
    setLightboxOpen(false);
    engagedRef.current = false;
  }, [modelId]);

  /* 展示图集：photos 三档派生优先；本地副本/mock 行回落 cover.url 合成单图 */
  const photos = useMemo<ModelPhoto[]>(() => {
    if (!model) return [];
    if (model.photos?.length) return model.photos;
    if (model.cover?.url) {
      const u = model.cover.url;
      return [{ filename: model.cover.photo ?? "", url: u, urlLg: u, urlFull: u }];
    }
    return [];
  }, [model]);
  const safeIdx = photos.length ? Math.min(Math.max(idx, 0), photos.length - 1) : 0;
  const main = photos[safeIdx];
  /* 主图 cover 对象：选中图 urlLg（1080x0 详情档）盖在藏品渐变上；无图 = 原 cover 渐变 */
  const mainCover = model
    ? main
      ? { ...model.cover, url: main.urlLg }
      : model.cover
    : null;

  /* 展示档预取（批次14 切换提速，PostGallery 同款两条）：相邻两张先行，翻过一张
     之后补齐其余；原图永不预取（灯箱是唯一原图出口，按需）。单图无需预取。 */
  useEffect(() => {
    if (photos.length < 2) return;
    const n = photos.length;
    preloadPhotoTiers([photos[(safeIdx + 1) % n]?.urlLg, photos[(safeIdx - 1 + n) % n]?.urlLg]);
    if (engagedRef.current) preloadPhotoTiers(photos.map((p) => p.urlLg));
  }, [photos, safeIdx]);

  /* 删除前二次确认（不可逆）；确认后交父组件落 api + 更新列表 */
  const confirmDelete = () => {
    if (!model) return;
    if (window.confirm(`删除「${model.modelName}」？此操作不可撤销。`)) {
      onDelete?.(model);
    }
  };

  /**
   * 分享这件展品（批次14）：探测 → 复制详情页链接。
   * 探测不能跳：本机未写穿的副本（saveOwnedModel 远程失败仍留本地行）与 om1-om11
   * 演示种子在**访客端根本不存在**，跳过探测就等于把一张 404 发进群里。
   * 复制用既有 copyText（与展柜级分享同一条路，全仓不引 navigator.share）。
   */
  const onShare = async () => {
    if (!model || !user?.handle) return;
    setSharing(true);
    try {
      const synced = await isOwnedModelOnServer(model.ownerId, model.id);
      if (!synced) {
        toast.show("这件还没同步到服务器，分享出去别人看不到——先编辑保存一次", "error");
        return;
      }
      const url = `${window.location.origin}/u/${user.handle}/collectibles/${model.id}`;
      const ok = await copyText(url);
      toast.show(ok ? "展品链接已复制，发给朋友就能看这一件" : "复制失败，请手动复制地址栏链接", ok ? "success" : "error");
    } finally {
      setSharing(false);
    }
  };

  return (
    <Sheet open={Boolean(model)} onClose={onClose} title="藏品详情"
      className={pull.full ? `${styles.detail} ${styles.full}` : styles.detail}
      headerExtra={
        <button type="button" className={styles.grip} {...pull.gestures}
          onClick={pull.toggle} aria-expanded={pull.full}
          aria-label={pull.full ? "收起藏品详情" : "全屏展示藏品详情"}>
          {pull.full ? "收起" : "全屏"}<IconChevronRight size={15} />
        </button>
      }
    >
      {model ? (
        <div className="lm-col" ref={content} style={{ gap: 12 }}>
          <div className={`lm-photo-frame ${styles.photo}`} {...pull.gestures}
            onDragStart={event => event.preventDefault()}>
            <Cover
              key={model.id}
              className={!main && pull.full ? styles.placeholder : undefined}
              cover={mainCover}
              artSize={52}
              rounded
              maxHeight={pull.full ? "72dvh" : "min(46vh, 420px)"}
              eager
              onClick={main ? () => setLightboxOpen(true) : undefined}
            />
            {/* 有真实照片才给原图入口（渐变封面没有原图可看，诚实降级） */}
            {main ? (
              <PhotoOriginalAction
                onOpen={() => setLightboxOpen(true)}
                label={photos.length > 1 ? `查看第 ${safeIdx + 1} 张原图` : "查看原图"}
              />
            ) : pull.full && onEdit ? (
              <button type="button" className={styles.supply} onClick={() => onEdit(model)}>
                <IconGallery size={17} />补充照片
              </button>
            ) : null}
          </div>
          {/* 多图缩略条（横滚；点击切换主图。单图不渲染——主图点击仍可看原图） */}
          {photos.length > 1 ? (
            <div
              className="lm-row"
              style={{ gap: 8, overflowX: "auto", paddingBottom: 2 }}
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
                    engagedRef.current = true; // 翻过一张 = 真在用图集，补齐其余展示档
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
                  <img src={p.url} alt="" loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                </button>
              ))}
            </div>
          ) : null}
          {pull.full ? (
            <section className={styles.record}>
              <div className={styles.headline}>
                <h3 aria-live="polite">{model.modelName}</h3>
                <span data-status={model.status}>{cabinetStatusMeta[model.status]?.label}</span>
              </div>
              <dl className={styles.facts}>
                {model.brand && <div><dt>品牌</dt><dd>{model.brand}</dd></div>}
                <div><dt>数量</dt><dd>{model.boxes || 1} 盒</dd></div>
                {model.price != null && <div><dt>入手价</dt><dd>¥{model.price}</dd></div>}
                <div><dt>入柜日期</dt><dd>{formatDate(model.addedAt).replaceAll("-", ".")}</dd></div>
              </dl>
              {model.craftNote && <p><strong>制作说明</strong>{model.craftNote}</p>}
              {model.note && <p><strong>私人备注</strong>{model.note}</p>}
            </section>
          ) : (
          <>
          {main ? (
            <p className="lm-meta" style={{ margin: 0, textAlign: "center" }}>
              点图看原图
            </p>
          ) : null}
          <div>
            <h3 style={{ fontSize: 18, fontWeight: 700 }}>{model.modelName}</h3>
            <div className="lm-row" style={{ gap: 8, marginTop: 6 }}>
              {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
              {model.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{model.boxes} 盒</span> : null}
              {model.price != null ? <span className="lm-badge lm-badge--neutral">入手 ¥{model.price}</span> : null}
            </div>
          </div>
          {model.note ? <p className="lm-muted">{model.note}</p> : null}
          </>
          )}
          {model.buildLog?.length ? (
            <div className="lm-panel lm-col" style={{ padding: 12, gap: 6 }}>
              <span className="lm-field__label">制作日志</span>
              {model.buildLog.map((line, i) => (
                <span key={i} className="lm-meta">· {line}</span>
              ))}
            </div>
          ) : null}
          {!pull.full && <p className="lm-meta">入库时间：{formatDate(model.addedAt)}</p>}

          {/* 批次14：分享入口只在本件确属本人时出现（canEdit=own 模式）。
              放抽屉不放卡片：窄卡上常驻图标会挤掉藏品名，且"一个视图仅一个主动作"
              的纪律下分享属次要动作，走 soft 次要色 */}
          {canEdit ? (
            <Button variant="soft" block icon={<IconShare size={15} />} loading={sharing} onClick={() => void onShare()}>
              分享这件展品 · 复制链接
            </Button>
          ) : null}

          {/* 批次3：own 模式的编辑 / 删除入口（一个视图仅一个主动作，编辑用次要色、删除用危险色） */}
          {canEdit ? (
            <div className="lm-row" style={{ gap: 10, marginTop: 4 }}>
              <Button variant="secondary" style={{ flex: 1 }} onClick={() => onEdit?.(model)}>
                编辑
              </Button>
              <Button variant="danger" style={{ flex: 1 }} onClick={confirmDelete}>
                删除
              </Button>
            </div>
          ) : null}
          {pull.full && items.length > 1 && position >= 0 && (
            <nav className={styles.neighbors} aria-label="同柜藏品">
              <div className={styles.controls}>
                <strong>同柜藏品</strong>
                <span>{position + 1} / {items.length}</span>
                <button type="button" aria-label="上一件藏品"
                  onClick={() => selectItem(items[(position + items.length - 1) % items.length])}>
                  <IconChevronLeft size={18} />
                </button>
                <button type="button" aria-label="下一件藏品"
                  onClick={() => selectItem(items[(position + 1) % items.length])}>
                  <IconChevronRight size={18} />
                </button>
              </div>
              <div className={styles.rail} ref={rail}>
                {items.map(item => (
                  <button type="button" key={item.id} aria-current={item.id === model.id}
                    aria-label={"查看藏品 " + item.modelName} title={item.modelName} onClick={() => selectItem(item)}>
                    <Cover cover={item.cover} ratio="1-1" artSize={24} />
                  </button>
                ))}
              </div>
            </nav>
          )}
        </div>
      ) : null}

      {/* 灯箱叠在抽屉之上（z 95/96 > Sheet 90/91，lightbox.css 层序注释）；
          Esc 只关最顶层灯箱（Radix DismissableLayer 栈语义），抽屉保留 */}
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
