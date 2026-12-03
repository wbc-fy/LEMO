import { EmptyState } from "@/components/ui/States";
import { IconMail } from "@/components/ui/Icons";
import TopBar from "@/components/ui/TopBar";
import ChatPane from "@/features/messages/ChatPane";
import { featureFlags } from "@/lib/config";

export const metadata = { title: "私信对话" };

interface Props {
  params: Promise<{ userId: string }>;
}

export default async function MessageChatPage({ params }: Props) {
  const { userId } = await params;
  if (featureFlags.privateMessages) return <ChatPane userId={userId} />;
  return (
    <>
      <TopBar title="私信" showBack backHref="/messages" />
      <div className="lm-page lm-msg-page">
        <EmptyState icon={<IconMail size={40} strokeWidth={1.5} />} text="私信功能暂未开放" />
      </div>
    </>
  );
}
