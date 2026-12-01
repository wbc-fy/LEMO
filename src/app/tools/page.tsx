import Link from "next/link";
import { IconBuild, IconChevronRight, IconPalette, IconPuzzle, IconWrench } from "@/components/ui/Icons";
import Cover from "@/components/ui/Cover";
import TopBar from "@/components/ui/TopBar";
import { getBuildModels } from "@/lib/api";

export const metadata = { title: "工具箱" };
export const revalidate = 60;

const tools = [
  { name: "零件配色", Icon: IconPalette },
  { name: "板件查看", Icon: IconPuzzle },
  { name: "结构观察", Icon: IconWrench },
];

export default async function ToolsPage() {
  const models = await getBuildModels();
  const cover = models.find((model) => model.cover.url)?.cover;
  return (
    <>
      <TopBar title="模型工具箱" />
      <div className="lm-page lm-task lm-v31-tools">
        <section className="lm-v31-tools-hero">
          <div className="lm-col lm-v31-tools-hero__copy">
            <h1>3D 预拼装</h1>
            <p>提前了解模型结构与拼装过程</p>
            <Link href="/build" className="lm-btn lm-btn--primary lm-v31-tools-hero__open">
              进入体验 <IconChevronRight size={16} aria-hidden />
            </Link>
          </div>
          {cover ? <Cover cover={cover} ratio="3-4" className="lm-v31-tools-hero__image" /> : (
            <span className="lm-v31-tools-hero__image lm-v31-tools-hero__art" aria-hidden><IconBuild size={48} strokeWidth={1.4} /></span>
          )}
        </section>
        <section className="lm-v31-tools-section">
          <h2>已开放工具</h2>
          <ul className="lm-v31-tools-grid">
            {tools.map(({ name, Icon }) => (
              <li key={name}>
                <Icon size={22} strokeWidth={1.7} aria-hidden />
                <strong>{name}</strong><span className="lm-meta">进入预拼装后使用</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="lm-v31-tools-section">
          <h2>后续规划</h2>
          <ul className="lm-v31-tools-grid">
            {["比例换算", "漆料配比", "制作清单"].map((name) => (
              <li key={name}><strong>{name}</strong><span className="lm-meta">规划中</span></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
