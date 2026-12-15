import { communityLinks, originalLink, type CommunityLink } from "@/lib/communityLinks";
import styles from "./communityPicks.module.css";

export default function CommunityPicks({ section }: { section: CommunityLink["section"] }) {
  const items = communityLinks.filter(item => item.section===section && originalLink(item));
  if (!items.length) return null;
  const label = section==="learn" ? "站外制作教程" : "站外改件信息";
  return (
    <section className={styles.picks} aria-label={label}>
      <h2>{label}</h2>
      <div className={styles.links}>
        {items.map(item => (
          <a key={item.platform+item.id} href={originalLink(item)!} target="_blank" rel="noopener noreferrer">
            <strong>{item.title}</strong>
            <p>{item.summary}</p>
            <footer><span>{item.platform} · {item.credit}</span><b>查看原帖 ↗</b></footer>
          </a>
        ))}
      </div>
    </section>
  );
}
