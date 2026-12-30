import ToolOnlyNotice from "@/features/mascot/ToolOnlyNotice";
import { toolsOnly } from "@/lib/api/core/site-routing";
import AgentChat from "@/features/agent/AgentChat";

export const metadata = { title: "小乐 · 模型制作助手" };

export default function AgentPage() {
  return toolsOnly ? <ToolOnlyNotice /> : <AgentChat />;
}