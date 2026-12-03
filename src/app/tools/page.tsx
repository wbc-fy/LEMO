import { connection } from "next/server";
import ToolboxView from "@/features/toolbox/ToolboxView";

export const metadata = { title: "模型工具箱" };

export default async function ToolsPage() {
  // 密钥在容器启动时注入。页面只根据配置决定是否显示助手入口。
  await connection();
  return <ToolboxView assistantEnabled={Boolean(process.env.LEMO_AI_API_KEY?.trim())} />;
}
