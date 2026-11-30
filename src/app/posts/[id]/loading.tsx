/**
 * 帖子详情路由骨架（移动端首屏占位）。
 * 详情页是动态 RSC，弱网下从卡片点进来会等一次服务端渲染；
 * 有 loading.tsx 即时给骨架，避免「点了没反应」。
 */
export default function PostLoading() {
  return (
    <div className="lm-page lm-col" style={{ gap: 16 }}>
      <div className="lm-skel lm-skel--text" style={{ width: "38%", height: 14 }} />
      <div className="lm-skel lm-skel--text" style={{ width: "88%", height: 26 }} />
      <div className="lm-row" style={{ gap: 8 }}>
        <div className="lm-skel lm-skel--circle" style={{ width: 32, height: 32 }} />
        <div className="lm-col" style={{ gap: 4, flex: 1 }}>
          <div className="lm-skel lm-skel--text" style={{ width: 120, height: 12 }} />
          <div className="lm-skel lm-skel--text" style={{ width: 80, height: 10 }} />
        </div>
      </div>
      <div className="lm-skel lm-skel--card" style={{ width: "100%", aspectRatio: "4 / 5" }} />
      <div className="lm-skel lm-skel--text" style={{ width: "100%", height: 15 }} />
      <div className="lm-skel lm-skel--text" style={{ width: "76%", height: 15 }} />
    </div>
  );
}
