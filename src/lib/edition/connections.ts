import { sharedAccount } from "../api/core/site-routing";
import { apiConfig } from "../config";

export function preconnectDataSources(preconnect: (url: string, options?: { crossOrigin: "anonymous" }) => void) {
  if (sharedAccount) {
    preconnect(apiConfig.pbUrl, { crossOrigin: "anonymous" });
    const tools = process.env.NEXT_PUBLIC_LEMO_TOOL_PB_URL;
    if (tools) preconnect(tools, { crossOrigin: "anonymous" });
  } else preconnect(apiConfig.pbUrl);
}
