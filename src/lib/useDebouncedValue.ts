"use client";

/**
 * 输入防抖（默认 250ms）：击键收敛后才把值交给查询。
 *
 * 为什么抽成 hook：展柜公开展柜的搜索词要下推服务端（R-10 后续），
 * 每敲一个字就发一轮 getList 会把后端打成筛子。项目里 ForumFeedLoader /
 * PlazaFeedLoader 已有 300ms 内联写法（同构），这里抽成通用 hook 复用，
 * 避免再复制第三份 setTimeout。默认 250ms 对齐 R-10 后续口径。
 *
 * 语义：返回值在 value 停止变化 delayMs 后才更新；组件卸载/连续输入会清掉
 * 上一次定时器（不会出现"迟到的旧词把新词顶掉"）。
 */
import { useEffect, useState } from "react";

export default function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
