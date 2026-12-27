/**
 * 帮助与反馈（路由 /help，2026-12-02 用户令）
 * - 动因：移动端信息流末尾的备案页脚"太影响观感"→ 移动端不再渲染页脚，
 *   备案公示（ICP + 公安双号 + 官方图标）收进本页「备案信息」一节；
 *   桌面端仍由 SiteFooter 常驻（≥960px），两处共用 FilingLinks，号码单一来源
 * - 内容纪律：只写产品当前真有的入口（发布 / 预拼装 / 展柜 / 资料设置 /
 *   举报记录 / 小乐助手），不给"即将上线"的承诺，不做客服邮箱占位
 * - 页面为纯静态服务端组件：无登录要求、无请求，离线也照常渲染
 */
import FamilyEntry from "@/features/youth/FamilyEntry";
import { SafetyTickets } from "@/features/reports/SafetyTickets";
import Link from "next/link";
import FilingLinks from "@/components/ui/FilingLinks";
import TopBar from "@/components/ui/TopBar";
import { IconInfo, IconChevronRight, IconFlag, IconSpark } from "@/components/ui/Icons";

export const metadata = { title: "帮助与反馈" };

/** 常见问题：每条一句话，问答都可对照站内真实入口核实 */
const FAQ = [
  { q: "怎么发布笔记？", a: "底部导航中间的「+」→ 发布笔记，最多 9 张图。" },
  { q: "预拼装是什么？", a: "在乐模中预拼装模型，记录每一步进度，随时接着拼。" },
  { q: "展柜放什么？", a: "收进你的模型与改件，按「堆积 / 制作中 / 完成」管理。" },
  { q: "怎么改头像和资料？", a: <>「我」→ 右上角<Link className="lm-product-link" href="/me/edit">编辑资料</Link>。</> },
] as const;

/** 反馈渠道：只列站内真实可用的两个入口 */
const FEEDBACK = [
  { icon: IconInfo, label: "关于乐模", desc: "检查更新、隐私政策与用户协议", href: "/about" },
  { icon: IconFlag, label: "举报违规内容", desc: "帖子、评论、私信右上角举报", href: "/me/reports" },
  { icon: IconSpark, label: "功能建议与问题", desc: "找小乐聊聊，或在任意帖子下留言", href: "/agent" },
] as const;

export default function HelpPage() {
  return (
    <>
      {/* 顶栏标题用「帮助中心」：桌面端左侧栏宽度只够 4 个汉字，5 字会被省略号截成
          「帮助与…」；菜单名与浏览器标题仍是「帮助与反馈」 */}
      <TopBar title="帮助中心" showBack backHref="/me" />

      <div className="lm-page lm-col" style={{ gap: 16, maxWidth: 720 }}>
        <FamilyEntry />
        <Link className="lm-product-link" href="/copyright">版权投诉、查询与作者申辩</Link>
        <Link className="lm-product-link" href="/copyright/rules">作品投稿与版权保护规则</Link>
        <SafetyTickets />
        <section className="lm-col" style={{ gap: 8 }}>
          <h2 className="lm-section-title">常见问题</h2>
          <div className="lm-panel">
            {FAQ.map((item, i) => (
              <div key={item.q}>
                {i > 0 ? <div className="lm-panel__divider" /> : null}
                <div className="lm-col" style={{ gap: 2, padding: "var(--lemo-space-3)" }}>
                  <b>{item.q}</b>
                  <span className="lm-meta">{item.a}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lm-col" style={{ gap: 8 }}>
          <h2 className="lm-section-title">反馈</h2>
          <div className="lm-panel">
            {FEEDBACK.map((item, i) => (
              <div key={item.label}>
                {i > 0 ? <div className="lm-panel__divider" /> : null}
                <Link href={item.href} className="lm-list-item">
                  <span className="lm-list-item__icon" aria-hidden>
                    <item.icon size={19} strokeWidth={1.7} />
                  </span>
                  <span className="lm-list-item__main lm-col" style={{ gap: 1 }}>
                    <b>{item.label}</b>
                    <span className="lm-meta">{item.desc}</span>
                  </span>
                  <span className="lm-list-item__arrow" aria-hidden style={{ display: "inline-flex" }}>
                    <IconChevronRight size={15} strokeWidth={2} />
                  </span>
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* 桌面上页脚常驻，备案节不再重复一遍；移动端页脚隐藏，本节就是唯一入口 */}
        <section className="lm-col lm-only-mobile" style={{ gap: 8 }}>
          <h2 className="lm-section-title">备案信息</h2>
          <div className="lm-panel">
            <div className="lm-col" style={{ gap: 6, padding: "var(--lemo-space-3)" }}>
              <span className="lm-meta">网站已完成 ICP 备案与公安联网备案，可在官方平台查询。</span>
              <FilingLinks className="lm-filing--page" />
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
