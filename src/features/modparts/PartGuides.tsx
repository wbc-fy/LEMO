"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import { IconBook, IconCheck, IconChevronRight } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import styles from "./PartGuides.module.css";

// 选件清单独立于商品数据，配图只作示意，不赋予价格、销量或店铺身份。
const guides = [
  {
    name: "头雕", title: "换头雕，先量哪三个尺寸？", image: "/demo-parts/mp1.webp",
    checks: [
      ["颈部球径", "量原件颈球最宽处，和新头雕的球窝规格核对。"],
      ["颈座高度", "从肩线量到下巴底部，留出低头时的空间。"],
      ["头部宽度", "把两侧天线也算进去，检查转头时会不会碰到肩甲。"],
    ],
  },
  {
    name: "胸甲", title: "胸甲换装，别让肩关节卡住", image: "/note-covers/mecha.webp",
    checks: [
      ["骨架版本", "核对盒侧型号和说明书里的胸部零件编号。同一比例也可能用不同骨架。"],
      ["肩轴行程", "对照原件的肩轴开口，检查手臂前伸、上抬时的活动范围。"],
      ["腰部间隙", "看胸甲下沿与腰部的距离，给弯腰和转身留出余量。"],
    ],
  },
  {
    name: "肩甲", title: "左右肩甲怎么配？先看连接位", image: "/demo-parts/mp2.webp",
    checks: [
      ["左右件", "对照连接柱和开口方向，确认清单包含左右一对。"],
      ["连接方式", "核对肩甲固定在肩轴还是上臂，确认转接件是否随附。"],
      ["活动空间", "对照侧面图，检查肩甲后沿与背包、头部之间的间隙。"],
    ],
  },
  {
    name: "背包", title: "背包改件的孔距和重心怎么看？", image: "/demo-parts/mp3.webp",
    checks: [
      ["接口形状", "先看背部是单孔、双孔还是专用卡扣，再核对插柱直径。"],
      ["双孔间距", "从一个孔的中心量到另一个孔的中心，和商品标注的孔距比较。"],
      ["支撑位置", "确认装上背包后支架仍能插入，较重的背包还要预留独立支撑位。"],
    ],
  },
];

type Guide = typeof guides[number];

function GuideCard({ guide, onOpen }: { guide: Guide; onOpen: () => void }) {
  return (
    <button type="button" className={styles.card} data-explore-swipe="" onClick={onOpen} aria-haspopup="dialog">
      <span className={styles.cover}>
        <Image src={guide.image} alt="" width={800} height={1000} unoptimized />
        <span className={styles.tag}>选件指南</span>
        <small>AI 示意</small>
      </span>
      <strong>{guide.title}</strong>
      <span className={styles.byline}><IconBook size={15} />乐模 · {guide.name}<IconChevronRight size={14} /></span>
    </button>
  );
}

export default function PartGuides({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<Guide>();
  const [checked, setChecked] = useState<string[]>([]);
  const card = (guide: Guide) => (
    <GuideCard key={guide.name} guide={guide} onOpen={() => setActive(guide)} />
  );
  return <>
    {guides.slice(0, 2).map(card)}
    {children}
    {guides.slice(2).map(card)}
    <Sheet open={!!active} title={active ? active.name + "选件清单" : "选件清单"} onClose={() => setActive(undefined)}>
      {active && <div className={styles.checklist}>
        <div className={styles.intro}>
          <Image src={active.image} alt="AI 示意" width={88} height={88} unoptimized />
          <div>
            <h2>{active.title}</h2>
            <span role="status">已核对 {active.checks.filter(([name]) => checked.includes(name)).length} / {active.checks.length}</span>
          </div>
        </div>
        {active.checks.map(([name, tip]) => (
          <label key={name}>
            <input type="checkbox" checked={checked.includes(name)}
              onChange={() => setChecked(prev => prev.includes(name) ? prev.filter(x => x !== name) : [...prev, name])} />
            <span><IconCheck size={15} /></span>
            <span><strong>{name}</strong><small>{tip}</small></span>
          </label>
        ))}
      </div>}
    </Sheet>
  </>;
}
