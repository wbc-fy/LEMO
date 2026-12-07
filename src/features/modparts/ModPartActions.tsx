"use client";

/**
 * 改件详情页动作簇（M1-h）：下载按钮（授权三档）+ 小店跳转信标 + D3 量级展示。
 *   - 下载档：online=无按钮（授权档文案已解释"没有下载按钮≠对方拿不到"）；
 *     display=加工件（平台产出的 DRACO 档）；original=原始件。取链复用 M1-f play-url，
 *     信标在拿到 URL 后 fire-and-forget（keepalive 保导航后仍发出）。
 *   - 跳转信标挂小店外链 onClick：target=_blank 不阻塞，信标丢了可接受（D2 不反刷）。
 *   - D3 量级：冷启动期（<10）什么都不显；达阈值只显 10+/100+/1000+，真值只进作者看板。
 * 样式复用 lm- 既有类，不新增范式。
 */
import { useEffect, useState } from "react";

import Button from "@/components/ui/Button";
import { IconChevronRight } from "@/components/ui/Icons";
import { fetchModMagnitudes, fetchModPlayUrl, reportModEvent } from "@/lib/api/modparts";
import { shopPlatformMeta } from "@/lib/config";
import type { DesignerShop, ModPartLicense } from "@/lib/types";

const DOWNLOAD_LABEL: Record<string, string> = {
  display: "下载展示档",
  original: "下载原始档",
};

export function ModPartDownload({
  partId,
  license,
  processedKey,
}: {
  partId: string;
  license: ModPartLicense;
  /** 空 = 平台没产出加工档（STL 直播原始件 / 加工失败）：展示档按钮 honest 回落原始件并改标签 */
  processedKey?: string;
}) {
  const [mag, setMag] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let dead = false;
    fetchModMagnitudes(partId).then((m) => {
      if (!dead) setMag(m.download);
    });
    return () => {
      dead = true;
    };
  }, [partId]);

  if (license === "online") return null;

  /* R-09：display 没有加工档时不能再“回落原始件”给公开访客；按钮如实禁用。
     作者/管理员仍可通过 play-url 按角色取原始件（服务端判定）。 */
  if (license === "display" && !processedKey) {
    return (
      <div className="lm-row">
        <Button size="sm" variant="soft" disabled>展示档暂不可下载</Button>
        {mag ? <span className="lm-meta">累计 {mag} 人次</span> : null}
      </div>
    );
  }

  const onDownload = async () => {
    setBusy(true);
    const r = await fetchModPlayUrl(partId, license === "original" ? "original" : "processed");
    setBusy(false);
    if (!r.ok) return;
    reportModEvent(partId, "download", license);
    window.location.href = r.link.url;
  };

  return (
    <div className="lm-row">
      <Button size="sm" variant="soft" loading={busy} onClick={onDownload}>
        {DOWNLOAD_LABEL[license]}
      </Button>
      {mag ? <span className="lm-meta">累计 {mag} 人次</span> : null}
    </div>
  );
}

export function ModPartShops({ partId, shops }: { partId: string; shops: DesignerShop[] }) {
  const [mag, setMag] = useState("");
  useEffect(() => {
    let dead = false;
    fetchModMagnitudes(partId).then((m) => {
      if (!dead) setMag(m.jump);
    });
    return () => {
      dead = true;
    };
  }, [partId]);

  return (
    <>
      <div>
        {/* R-14：needsReview 行（改过 url 未复核）只展示标记，不渲染可点击外链 */}
        {shops.filter((s) => s.status !== "disabled").map((s, i) => (
          <div key={s.id}>
            {i > 0 ? <div className="lm-panel__divider" /> : null}
            {s.needsReview ? (
              <div
                className="lm-list-item lm-row--between"
                aria-label={`小店：${s.label || shopPlatformMeta[s.platform].label}（链接待复核，暂不可跳转）`}
              >
                <span className="lm-ellipsis-1">{s.label || shopPlatformMeta[s.platform].label}</span>
                <span className="lm-row" style={{ gap: 4 }}>
                  <span className="lm-badge lm-badge--neutral">待复核</span>
                  <span className="lm-badge lm-badge--neutral">{shopPlatformMeta[s.platform].label}</span>
                </span>
              </div>
            ) : (
              <a
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="lm-list-item lm-row--between"
                aria-label={`前往小店：${s.label || shopPlatformMeta[s.platform].label}（站外链接，新窗口打开）`}
                onClick={() => reportModEvent(partId, "jump", s.url)}
              >
                <span className="lm-ellipsis-1">{s.label || shopPlatformMeta[s.platform].label}</span>
                <span className="lm-row" style={{ gap: 4 }}>
                  <span className="lm-badge lm-badge--neutral">{shopPlatformMeta[s.platform].label}</span>
                  <IconChevronRight size={16} strokeWidth={2} />
                </span>
              </a>
            )}
          </div>
        ))}
      </div>
      <p className="lm-moddetail__foot">
        外链直达设计师自营小店，交易与售后由小店负责，平台不代售。
        {mag ? ` 累计 ${mag} 人次跳转。` : ""}
      </p>
    </>
  );
}
