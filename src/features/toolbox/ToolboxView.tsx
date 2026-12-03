import Image from "next/image";
import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
import { IconBot, IconChevronRight, IconGrid, IconHome, IconPalette, IconRows, IconSliders, IconWrench } from "@/components/ui/Icons";
import ColorConverter from "./ColorConverter";
import PaintRatioCalculator from "./PaintRatioCalculator";
import ScaleCalculator from "./ScaleCalculator";

const workbenchTools = [
  { label: "零件配色", Icon: IconPalette },
  { label: "板件查看", Icon: IconGrid },
  { label: "结构观察", Icon: IconRows },
] as const;

const calculators = [
  { id: "scale", label: "比例换算", Icon: IconSliders },
  { id: "paint", label: "漆料配比", Icon: IconWrench },
  { id: "color", label: "颜色转换", Icon: IconPalette },
] as const;

export default function ToolboxView({ assistantEnabled }: { assistantEnabled: boolean }) {
  return (
    <>
      <TopBar title={<h1 className="lm-toolbox__title">模型工具箱</h1>}>
        <Link href="/" className="lm-icon-btn lm-only-mobile" aria-label="返回首页">
          <IconHome size={20} />
        </Link>
      </TopBar>
      <div className="lm-page lm-toolbox">
        <section className="lm-toolbox__hero" aria-labelledby="toolbox-build">
          <div className="lm-toolbox__hero-copy">
            <h2 id="toolbox-build">3D 预拼装</h2>
            <p>查看模型结构与拼装步骤。</p>
            <Link href="/build" prefetch={false} className="lm-btn lm-btn--primary lm-toolbox__enter">
              进入型号库 <IconChevronRight size={16} />
            </Link>
          </div>
          <div className="lm-toolbox__preview">
            <Image src="/toolbox/lm01-preview.webp" alt="" width={432} height={486} unoptimized />
          </div>
        </section>

        <p className="lm-toolbox__compatibility">设备不支持 WebGL 时，工作台会切换到 2D 视图。</p>

        <section aria-labelledby="toolbox-workbench">
          <h2 className="lm-toolbox__heading" id="toolbox-workbench">工作台工具</h2>
          <ul className="lm-toolbox__tiles">
            {workbenchTools.map(({ label, Icon }) => (
              <li key={label}>
                <Link href="/build" prefetch={false} className="lm-btn lm-btn--secondary lm-toolbox__tile" aria-label={`进入型号库，在工作台使用${label}`}>
                  <span className="lm-toolbox__icon"><Icon size={20} /></span>
                  <strong>{label}</strong>
                  <span className="lm-toolbox__detail">在工作台使用</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="toolbox-calculators">
          <h2 className="lm-toolbox__heading" id="toolbox-calculators">实用计算</h2>
          <nav aria-label="计算工具快捷入口">
            <ul className="lm-toolbox__tiles">
              {calculators.map(({ id, label, Icon }) => (
                <li key={id}>
                  <a href={`#tool-${id}`} className="lm-btn lm-btn--secondary lm-toolbox__tile">
                    <span className="lm-toolbox__icon"><Icon size={20} /></span>
                    <strong>{label}</strong>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="lm-tool-grid">
            <ScaleCalculator />
            <PaintRatioCalculator />
            <ColorConverter />
          </div>
        </section>

        {assistantEnabled ? (
          <Link href="/agent" prefetch={false} className="lm-toolbox__assistant lm-list-item">
            <IconBot size={22} />
            <strong>小乐制作助手</strong>
            <IconChevronRight size={16} />
          </Link>
        ) : null}
        <p className="lm-toolbox__planned">制作清单 · 规划中</p>
      </div>
    </>
  );
}
