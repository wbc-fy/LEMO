"use client";

/**
 * 全局错误边界（规范 §04.2 错误状态）
 * 要求：说明发生什么、是否保存了操作、如何重试 —— 不只显示"失败"。
 */
import { ErrorBox } from "@/components/ui/States";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="lm-page">
      <ErrorBox
        title="页面加载出现问题"
        desc={
          <>
            内容未能完成加载。你已填写/已保存的内容不会丢失，可放心重试。
            {error?.digest ? <span className="lm-meta">（错误代码：{error.digest}）</span> : null}
          </>
        }
        onRetry={reset}
      />
    </div>
  );
}
