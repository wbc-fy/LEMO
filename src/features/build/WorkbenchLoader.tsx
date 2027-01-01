"use client";

/**
 * 3D 工作台懒加载外壳（规范 §01.1 轻量化 / §05.2）
 * - 工作台代码与资源仅在进入路由后按需加载（ssr:false 动态导入），
 *   普通页面不背负 3D 相关体积；
 * - 加载期间展示进度提示与"取消/返回"选项（规范 §04.2 加载状态）。
 */
import { useBuildOwner } from "./favorites";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import type { BuildModelDetail } from "@/lib/types";

/* 动态导入工作台主体：只有进入本路由才会下载对应 chunk */
const Workbench = dynamic(() => import("./Workbench"), {
  ssr: false,
  loading: () => <WorkbenchLoading />,
});

/** 加载态：全屏占位 + 返回选项（3D 下载使用进度与取消/返回） */
export function WorkbenchLoading() {
  const router = useRouter();
  return (
    <div
      style={{
        height: "100dvh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 16,
        background: "var(--lemo-bg)",
        padding: 24,
        textAlign: "center",
      }}
      role="status"
      aria-label="工作台加载中"
    >
      <div className="lm-btn__spinner" style={{ width: 32, height: 32, color: "var(--lemo-primary)" }} aria-hidden />
      <p className="lm-muted">正在加载 3D 工作台资源…</p>
      <p className="lm-meta">首次加载需下载模块</p>
      <Button variant="secondary" size="sm" onClick={() => router.push("/build")}>
        取消并返回型号列表
      </Button>
    </div>
  );
}

export default function WorkbenchLoader({ model }: { model: BuildModelDetail }) {
  const owner = useBuildOwner();
  return <Workbench key={JSON.stringify([owner, model.id])} model={model} />;
}
