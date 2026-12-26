"use client";

import { useRouter } from "next/navigation";
import { ErrorBox } from "@/components/ui/States";

export default function RetryShelf() {
  const router = useRouter();
  return <ErrorBox desc="展柜加载失败，请重试" onRetry={() => router.refresh()} />;
}
