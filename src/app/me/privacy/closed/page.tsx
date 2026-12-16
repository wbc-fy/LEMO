import Link from "next/link";

export default function ClosedPage() {
  return <div className="lm-page lm-settings">
    <section className="lm-panel lm-settings__detail">
      <h1>账号已注销</h1>
      <p>本机草稿与下载文件仍可能保存在设备上。你可以继续管理本机搜索记录。</p>
      <Link href="/me/privacy">管理本机记录 ›</Link>
      <Link className="lm-btn lm-btn--primary" href="/">返回首页</Link>
    </section>
  </div>;
}
