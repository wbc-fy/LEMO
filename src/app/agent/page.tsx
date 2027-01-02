import { capabilities } from "@/lib/edition/capabilities";
import ToolOnlyNotice from "@/features/mascot/ToolOnlyNotice";
import AgentChat from "@/features/agent/AgentChat";

export const metadata = { title: "小乐 · 模型制作助手" };

export default function AgentPage() {
  return !capabilities.mascotInteraction ? <ToolOnlyNotice /> : <AgentChat />;
}