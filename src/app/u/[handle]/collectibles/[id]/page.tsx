/**
 * 公开展品页（路由 /u/[handle]/collectibles/[id]）——批次14 展品分享链接的落点。
 *
 * 骨架照 collections/[id] 先例：纯 RSC、`handle → user → (ownerId && legacyId) 双条件取行`、
 * 查无 notFound()。数据面走 getPublicOwnedModel（只讲服务器事实，不并本机副本、不垫
 * om1-om11 演示种子），与展柜里分享按钮的 isOwnedModelOnServer 探测是同一个读取口，
 * 「探到能分享」与「打开能渲染」两侧判定不会漂移。
 *
 * ⚠️ 公开面字段口径（刻意收窄，别顺手加）：只放展柜卡片本来就对外可见的内容——
 * 封面 / 名称 / 品牌 / 盒数 / 状态 / 入柜时间。`note`（备注）、`buildLog`（制作日志）、
 * `price`（入手价）不上公开页：三者此前只在**本人模式**的详情抽屉里出现过，分享页加上
 * 它们等于悄悄扩大隐私面。数据行本身公开读（owned_models 的 list/view 规则 = ""，
 * 迁移 1792343522 头注原话），要放开只是这一页加几行的事，不需要动权限。
 */
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import TopBar from "@/components/ui/TopBar";
import AvatarLink from "@/components/ui/AvatarLink";
import Cover from "@/components/ui/Cover";
import { StatusBadge } from "@/components/ui/Badges";
import { getPublicOwnedModel, getUserByHandle } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface Props {
  params: Promise<{ handle: string; id: string }>;
}

/**
 * generateMetadata 与页面体各要取一次，直调会打两遍库（2×user + 2×row）。
 * React cache() 按参数在单次请求内去重——两个消费方共用同一份结果。
 */
const loadItem = cache(async (handle: string, id: string) => {
  const user = await getUserByHandle(handle);
  if (!user) return { user: null as null, model: undefined };
  return { user, model: await getPublicOwnedModel(user.id, id) };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) return { title: "展品" };
  return {
    title: `${model.modelName} · ${user.name} 的展品`,
    description: `${user.name} 在乐模 LEMO 展出的实体藏品${model.brand ? `（${model.brand}）` : ""}`,
  };
}

export default async function CollectiblePage({ params }: Props) {
  const { handle, id } = await params;
  const { user, model } = await loadItem(handle, id);
  if (!user || !model) notFound();

  return (
    <>
      <TopBar title="展品详情" showBack backHref={`/u/${handle}/cabinet`} />
      <div className="lm-page lm-page--collectible lm-col lm-col--loose">
        {/* 封面：1-1 与展柜卡片同比例（图片真相源=photo 文件字段，url 已在 RSC 侧按
            消费面公网地址派生，见红线9 双地址语义） */}
        <Cover cover={model.cover} ratio="1-1" artSize={56} rounded />

        <header className="lm-col">
          <h1 className="lm-title">{model.modelName}</h1>
          <div className="lm-row">
            <StatusBadge status={model.status} />
            {model.brand ? <span className="lm-badge lm-badge--neutral">{model.brand}</span> : null}
            {model.boxes > 1 ? <span className="lm-badge lm-badge--neutral">×{model.boxes} 盒</span> : null}
          </div>
        </header>

        {/* 归属条：头像成链进 TA 的主页，右侧文字链回展柜——展品页是展柜的一扇门，
            访客看完一件要能顺势接着逛 */}
        <div className="lm-row lm-row--between">
          <div className="lm-row">
            <AvatarLink handle={user.handle} name={user.name} cover={user.avatar} size={36} artSize={20} />
            <div className="lm-col">
              <Link href={`/u/${user.handle}`} className="lm-muted">
                {user.name}
              </Link>
              <span className="lm-meta">入柜 {formatDate(model.addedAt)}</span>
            </div>
          </div>
          <Link href={`/u/${handle}/cabinet`} className="lm-muted">
            看 TA 的展柜 ›
          </Link>
        </div>
      </div>
    </>
  );
}
