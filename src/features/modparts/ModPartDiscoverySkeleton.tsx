/** 改件骨架与作品共用探索网格、4:5 封面和作者行。 */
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
