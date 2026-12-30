import Link from "next/link";
import WaterfallFeed from "@/components/post/WaterfallFeed";

const highlights = [
  ["/cabinet", "我的展柜", "给刚完成的模型拍张照", "记录进度，整理藏品和相册"],
  ["/kits", "模型库", "下一盒拼什么？", "按型号查看版本、规格和价格"],
  ["/mod-parts", "精选改件", "看看有哪些适配件", "浏览审核通过的改件"],
  ["/tools", "工具箱", "准备开工", "打开常用模型制作工具"],
] as const;

export default function ToolHighlights() {
  return (
    <WaterfallFeed>
      {highlights.map(([href, label, title, desc]) => (
        <Link className="lm-note" href={href} prefetch={false} key={href} aria-label={label}>
          <div className="lm-note-paper"><small>{label}</small><strong>{title}</strong></div>
          <div className="lm-note__body"><div className="lm-note__title">{desc}</div></div>
        </Link>
      ))}
    </WaterfallFeed>
  );
}
