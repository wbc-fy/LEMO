import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { originalLink, type CommunityLink } from "@/lib/communityLinks";
import styles from "./communityPicks.module.css";

export default function CommunityArticle({item}: {item: CommunityLink}) {
  const parts = item.section==="parts";
  return <>
    <TopBar title={parts ? "改件分享" : "制作教程"} showBack backHref={parts ? "/mod-parts" : "/"} />
    <main className="lm-page lm-page--thread">
      <div className="lm-thread-wrap">
        <section className="lm-thread">
          <article className="lm-note-view">
            <div className={"lm-note-view__main "+styles.article}>
              <div className="lm-note-view__badges">
                <strong>{parts ? item.credit : "原作者 · "+item.credit}</strong>
                <span className="lm-meta">{item.platform}</span>
              </div>
              <h1 className="lm-note-view__title">{item.title}</h1>
              <p className="lm-note-view__text">{item.summary}</p>
              <div className="lm-note-view__badges"><span className="lm-badge lm-badge--neutral">乐模整理</span></div>
              {item.paragraphs.map(p=><p key={p} className="lm-note-view__text">{p}</p>)}
              <div className="lm-note-view__tags">
                {item.tags.map(tag=><Link key={tag} className="lm-note-view__tag" href={"/?q="+encodeURIComponent(tag)}>#{tag}</Link>)}
              </div>
              <footer className="lm-note-view__meta">
                <span>来源 · {item.platform}</span>
                <a href={originalLink(item)!} rel="noopener noreferrer">查看原帖 ↗</a>
              </footer>
            </div>
          </article>
        </section>
      </div>
    </main>
  </>;
}
