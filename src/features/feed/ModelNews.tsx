"use client";

import Link from "next/link";
import { useState } from "react";
import ChipRow from "@/components/ui/Chips";

const topics = ["新品", "出货", "展会", "改良"] as const;
const filters = ["全部", ...topics].map(label => ({ key: label, label }));

interface Brief {
  date: string;
  topic: typeof topics[number];
  brand: string;
  title: string;
  summary: string;
  source: string;
  kitId?: string;
}

// 按品牌原帖日期倒序维护。source 是新浪原帖编号，kitId 只关联已收录的对应版本。
const briefs: Brief[] = [
  {
    date: "2026-12-11", topic: "展会", brand: "和模线", source: "5374924396957450",
    title: "因普塔亮相胡志明市 IBTE 展",
    summary: "和模线在 B-P09 展位展示了因普塔 INPUTER，官方发布了展台和模型近照。本届展会于 12 月 13 日闭幕。",
  },
  {
    date: "2026-12-03", topic: "新品", brand: "和模线", source: "5372096127698311",
    title: "因普塔公布两版配置，单体版 129 元",
    summary: "这款 1/10 拼装模型采用分段组装结构，可替换外甲。套装版定价 239 元，预计 2027 年第一季度发售。",
  },
  {
    date: "2026-11-30", topic: "出货", brand: "核金重构", source: "5371013216600827",
    title: "红莲 Padma 开启补款",
    summary: "已预订 1/9 包胶可动成品的玩家可留意购买渠道的通知。出货公告还列出了签收检查和漆面保护要点。",
    kitId: "cnmodel00000001",
  },
  {
    date: "2026-11-24", topic: "出货", brand: "和模线", source: "5368824112611675",
    title: "《胜利女神》小红帽陆续出货",
    summary: "和模线确认 Red Hood 拼装模型已分批发出，并公开了包装和组装完成后的实物照片。",
    kitId: "cnmodel00000005",
  },
  {
    date: "2026-10-31", topic: "新品", brand: "核金重构", source: "5359869781084051",
    title: "1/12 玄缄开启预订，预售价 399 元",
    summary: "成品模型配有磁吸帽冠、可动锁链和五种替换表情，预计 2027 年第二季度出货。",
    kitId: "cnmodel00000013",
  },
  {
    date: "2026-10-22", topic: "改良", brand: "和模线", source: "5356789487894885",
    title: "小红帽关节板件更换材料",
    summary: "针对评测中出现的关节受损问题，和模线公布了测试结果，并确认出货产品统一使用新材料板件。",
    kitId: "cnmodel00000005",
  },
];

export default function ModelNews() {
  const [topic, setTopic] = useState("全部");
  const items = briefs.filter(item => topic === "全部" || topic === item.topic);
  return (
    <section className="lm-news" aria-label="模型资讯">
      <header>
        <h2>模型资讯</h2>
        <Link href="/kits">模型资料库 ›</Link>
      </header>
      <ChipRow items={filters} activeKey={topic} onChange={setTopic} ariaLabel="资讯分类" />
      <div className="lm-news__list">
        {items.map(item => (
          <article key={item.source}>
            <time dateTime={item.date}>
              <strong>{item.date.slice(8)}</strong>
              {item.date.slice(0, 7).replace("-", ".")}
            </time>
            <div>
              <div className="lm-news__meta"><span>{item.topic}</span>{item.brand}</div>
              <h3>{item.title}</h3>
              <p>{item.summary}</p>
              <footer>
                <a href={`https://www.sina.cn/news/detail/${item.source}.html`} target="_blank"
                  rel="noopener noreferrer" aria-label={item.title + "，查看品牌原文"}>品牌原文 ↗</a>
                {item.kitId && <Link href={"/kits/" + item.kitId}>查看型号 ›</Link>}
              </footer>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
