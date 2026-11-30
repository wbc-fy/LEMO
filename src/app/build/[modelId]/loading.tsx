/**
 * 预拼装工作台路由骨架。
 * 工作台本体是两级动态导入（three.js 独立 chunk）；骨架只画顶栏 +
 * 视口 + 控制条的占位，避免进入型号时页面空白。
 */
export default function BuildModelLoading() {
  return (
    <div className="lm-page lm-col" style={{ gap: 16 }}>
      <div className="lm-row" style={{ gap: 8, alignItems: "center" }}>
        <div className="lm-skel lm-skel--circle" style={{ width: 36, height: 36 }} />
        <div className="lm-col" style={{ gap: 6, flex: 1 }}>
          <div className="lm-skel lm-skel--text" style={{ width: "55%", height: 18 }} />
          <div className="lm-skel lm-skel--text" style={{ width: "34%", height: 12 }} />
        </div>
      </div>
      <div className="lm-skel lm-skel--card" style={{ width: "100%", aspectRatio: "4 / 3" }} />
      <div className="lm-skel" style={{ width: "100%", height: 56, borderRadius: 12 }} />
      <div className="lm-skel" style={{ width: "100%", height: 120, borderRadius: 12 }} />
    </div>
  );
}
