"use client";

import Button from "@/components/ui/Button";
import type { useCatalogState } from "./useSiteCatalog";

export function CatalogStatus({state}: {state: Pick<ReturnType<typeof useCatalogState>, "status" | "loading" | "failed" | "retry">}) {
  if (state.loading) return <p className="lm-meta" role="status">正在读取本站型号…</p>;
  if (state.status === "denied") return <p role="status">当前账号暂时无法查看本站型号</p>;
  if (state.failed) return <div role="alert">本站型号暂时无法加载 <Button variant="soft" onClick={state.retry}>重试</Button></div>;
  return null;
}
