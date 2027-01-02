import { capabilities } from "@/lib/edition/capabilities";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/States";
import { IconMail } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "私信对话" };

interface Props {
  params: Promise<{ userId: string }>;
}

export default async function MessageChatPage({ params }: Props) {
  if (!capabilities.privateMessages) redirect("/messages?tab=messages");
  if (featureFlags.privateMessages) {
    const { userId } = await params;
    const { default: ChatPane } = await import("@/features/messages/ChatPane");
    return <ChatPane userId={userId} />;
  }
  return (
    <>
      <TopBar title="私信" showBack backHref="/messages" />
      <div className="lm-page lm-msg-page">
        <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="私信功能暂未开放" />
      </div>
    </>
  );
}
