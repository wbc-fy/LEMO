/**
 * 用户公开主页路由骨架：头像 + 身份行 + 作品网格。
 */
export default function ProfileLoading() {
  return (
    <div className="lm-page lm-col" style={{ gap: 16 }}>
      <div className="lm-row" style={{ gap: 12, alignItems: "center" }}>
        <div className="lm-skel lm-skel--circle" style={{ width: 56, height: 56 }} />
        <div className="lm-col" style={{ gap: 6, flex: 1 }}>
          <div className="lm-skel lm-skel--text" style={{ width: 120, height: 18 }} />
          <div className="lm-skel lm-skel--text" style={{ width: 80, height: 12 }} />
        </div>
        <div className="lm-skel" style={{ width: 72, height: 32, borderRadius: 999 }} />
      </div>
      <div className="lm-skel lm-skel--text" style={{ width: "72%", height: 12 }} />
      <div className="lm-grid-2col">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="lm-skel lm-skel--card"
            style={{ width: "100%", aspectRatio: "4 / 5" }}
          />
        ))}
      </div>
    </div>
  );
}
