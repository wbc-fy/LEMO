"use client";

import { Turnstile as CfTurnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { useRef } from "react";

interface TurnstileProps {
  onToken: (token: string) => void;
  siteKey?: string;
}

export default function Turnstile({ onToken, siteKey }: TurnstileProps) {
  const ref = useRef<TurnstileInstance | undefined>(undefined);
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY ?? siteKey ?? "";

  // 占位符（.env.production.example 的 <…> 原样构建进来）当未配置：拿假 key 渲染
  // 只会让 CF 报错 → 永远拿不到 token → 服务端硬闸门把用户全锁在门外
  if (!key || key.startsWith("<")) return null;

  return (
    <div style={{ minHeight: 65 }}>
      <CfTurnstile
        ref={ref}
        siteKey={key}
        options={{ theme: "light", size: "flexible", execution: "render" }}
        onSuccess={(token) => onToken(token)}
        onExpire={() => onToken("")}
        onError={() => onToken("")}
      />
    </div>
  );
}
