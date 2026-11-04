/**
 * /mod-parts 列表页退役（M0-c，王睿令：改件分在预拼装「全部」分类里）。
 * 308 永久重定向到 /build——外部已分发的旧链接（sitemap/收藏）自动改道；
 * 条目页 /mod-parts/[id] 保留（详情页信息结构独立，不塞进型号工作台）。
 */
import { permanentRedirect } from "next/navigation";

export default function ModPartsIndexRedirect() {
  permanentRedirect("/build");
}
