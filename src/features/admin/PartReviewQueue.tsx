import { useCallback, useEffect, useRef, useState } from "react";
import type { ListResult } from "pocketbase";
import Button from "@/components/ui/Button";
import { pb } from "@/lib/pocketbase";
import { timeAgo } from "@/lib/utils";
import { MediaReview } from "./MediaReview";
import { errText } from "./shared";

type Part = {
  id: string;
  updated: string;
  title: string;
  intro: string;
  fitText: string;
  effectPhotos: string[];
  glbKey: string;
  processedKey: string;
  buyUrl: string;
  buyLabel: string;
  shopIds: string[];
};

// 两个后台入口共用同一条待审查询。直接读作品状态，历史稿和未派单的稿件也能处理。
export function PartReviewQueue({ onChange, refresh = 0 }: { onChange?: () => void; refresh?: number }) {
  const [list, setList] = useState<ListResult<Part>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const request = useRef(0);
  const load = useCallback(async (page: number) => {
    const current = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await pb().collection("mod_parts").getList<Part>(page, 5, {
        filter: "status='pending'", sort: "updated,id", requestKey: null,
      });
      if (current === request.current) setList(result);
    } catch (e) {
      if (current === request.current) setError(errText(e));
    } finally {
      if (current === request.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load(1);
    return () => { request.current++; };
  }, [load, refresh]);

  return (
    <section className="lm-flow-tools" aria-label="待审作品" aria-busy={busy}>
      <div className="lm-admin-heading">
        <strong>图文作品与改件{list && !error ? `（${list.totalItems}）` : ""}</strong>
        <Button size="sm" variant="soft" disabled={busy} onClick={() => void load(1)}>刷新作品</Button>
      </div>
      {busy && !list && <span role="status">正在读取待审作品…</span>}
      {error && <p role="alert">待审作品加载失败，请刷新作品。{error}</p>}
      {!busy && !error && list?.totalItems === 0 && <p className="lm-meta">暂无待审作品</p>}
      {!busy && !error && list && list.totalItems > 0 && !list.items.length && (
        <p className="lm-meta">本页作品已处理，请刷新作品。</p>
      )}
      {list?.items.map((p) => (
        <article className="lm-card lm-flow-tools lm-flow-wrap" key={p.id + p.updated}>
          <strong>{p.title}</strong>
          <p className="lm-meta">
            {p.glbKey || p.processedKey ? "含模型附件" : "图文展示"} · 提交于{timeAgo(p.updated)}
          </p>
          {p.intro && <p>{p.intro}</p>}
          {p.fitText && <p>{p.fitText}</p>}
          {(p.buyLabel || p.buyUrl) && <p>{p.buyLabel} {p.buyUrl}</p>}
          {!!p.shopIds?.length && <p className="lm-meta">关联店铺单独审核，放行作品不会放行店铺。</p>}
          <MediaReview
            kind="mod_parts"
            id={p.id}
            updated={p.updated}
            title={p.title}
            files={p.effectPhotos || []}
            processed={!!p.processedKey}
            attachment={[p.glbKey, p.processedKey].filter(Boolean).join(" / ")}
            blocked={busy || !!error}
            done={() => {
              void load(1);
              onChange?.();
            }}
          />
        </article>
      ))}
      {list && list.totalPages > 1 && (
        <div className="lm-flow-row">
          <Button disabled={busy || list.page === 1} variant="soft" onClick={() => void load(list.page - 1)}>上一页</Button>
          <span>{list.page} / {list.totalPages}</span>
          <Button disabled={busy || list.page >= list.totalPages} variant="soft" onClick={() => void load(list.page + 1)}>下一页</Button>
        </div>
      )}
    </section>
  );
}
