import type { CapacitorConfig } from "@capacitor/cli";
import { androidConfig } from "../apps/android-cn";

const config: CapacitorConfig = androidConfig(process.env.LEMO_APP_PROFILE, process.env.LEMO_APP_URL, process.env.LEMO_APP_TARGET);

export default config;
