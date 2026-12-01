import Link from "next/link";
import { featureFlags } from "@/lib/config";

export default function MessageNavigation({ current }: { current: "messages" | "notifications" }) {
  if (!featureFlags.privateMessages) return null;
  const sections = [
    { key: "notifications", label: "互动通知" },
    { key: "messages", label: "私信" },
  ];
  return (
    <nav className="lm-browse__tabs" aria-label="消息分区">
      {sections.map(({ key, label }) => (
        <Link key={key} href={`/${key}`} className={`lm-tab ${current === key ? "lm-tab--active" : ""}`}
          aria-current={current === key ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}