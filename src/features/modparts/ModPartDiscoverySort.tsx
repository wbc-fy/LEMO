"use client";

/**
 * 改件发现页排序栏（Batch 02A）
 *
 * 位置由容器决定：一级类型导航与品类筛选之间；`kind="designers"` 时不渲染
 * （设计师索引没有作品排序语义）。
 *
 * 只负责"显示 + 回调"：排序值进 useModPartDiscovery，由它下推服务端。
 * 触控：每个选项都是 ≥44px 高的实体按钮（沿用 Batch 01 整改口径，不用伪元素外扩）。
 * 选中态不只靠颜色：品牌色 + 加粗双信号（品牌色单信号在浅底上对比不足）。
 */
import type { ModPartSort } from "@/lib/api";

export const DISCOVERY_SORTS: { key: ModPartSort; label: string }[] = [
  { key: "comprehensive", label: "综合" },
  { key: "latest", label: "最新" },
  { key: "hot", label: "热门" },
];

export default function ModPartDiscoverySort({
  sort,
  onSort,
}: {
  sort: ModPartSort;
  onSort: (value: ModPartSort) => void;
}) {
  return (
    <div className="lm-discovery__sort" role="group" aria-label="作品排序">
      {DISCOVERY_SORTS.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={sort === item.key}
          className={sort === item.key ? "lm-discovery__sort-item lm-discovery__sort-item--active" : "lm-discovery__sort-item"}
          onClick={() => onSort(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
