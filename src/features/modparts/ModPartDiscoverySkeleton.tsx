/**
 * 发现页专用骨架屏（Batch 01 复审整改，2026-12-08）
 *
 * 为什么不用通用 `SkeletonCard`：它固定 4:5，而发现页在 ≥960 是 16:9 封面。
 * 骨架与正式卡比例不同时，数据到达会改变封面高度 → 下方内容位移（CLS）。
 * 这里按同一断点出两套比例，并把圆角、标题盒、作者行占位对齐正式卡；
 * 网格壳复用 `.lm-discovery__grid`，列数/间距天然一致。
 *
 * 通用 `SkeletonCard` 保持原样，其他页面零影响。
 */
export default function ModPartDiscoverySkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="lm-discovery__grid" aria-busy="true" aria-label="内容加载中">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="lm-discovery__skel" aria-hidden>
          <div className="lm-skel lm-discovery__skel-cover" />
          <div className="lm-discovery__skel-body">
            <div className="lm-discovery__skel-titles">
              <div className="lm-skel lm-discovery__skel-title" />
              <div className="lm-skel lm-discovery__skel-title lm-discovery__skel-title--short" />
            </div>
            <div className="lm-discovery__skel-meta">
              <span className="lm-skel lm-discovery__skel-avatar" />
              <span className="lm-skel lm-discovery__skel-name" />
              <span className="lm-skel lm-discovery__skel-like" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
