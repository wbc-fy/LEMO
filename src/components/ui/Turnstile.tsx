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

  if (!key) return null;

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
