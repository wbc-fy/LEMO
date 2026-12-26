import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * 浏览器 E2E（P2 最后一项）：
 * - 串行 1 worker、0 retry：通过结果必须可重复，禁止用重试掩盖不稳定；
 * - 失败必留证据：trace + 截图进 test-results/，由 CI 失败时上传；
 * - 超时够宽以覆盖真实 PB 写穿，但规格内部一律等条件（响应/元素/帧），不用固定 sleep。
 */
// 直接调用 Playwright CLI 时同样禁止交互界面和自动打开失败报告。
if (process.argv.some(arg => /^--(?:headed|debug|ui(?:-host|-port)?)(?:=|$)/.test(arg)) ||
    process.env.PWDEBUG || process.env.PW_TEST_CONNECT_WS_ENDPOINT)
  throw Error("请使用独立的无头浏览器执行后台测试");
process.env.PLAYWRIGHT_HTML_OPEN = "never";
process.env.PW_TEST_HTML_REPORT_OPEN = "never";
const repoRoot = process.env.E2E_REPO_ROOT || process.cwd();

export default defineConfig({
  testDir: path.join(__dirname, "specs"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(repoRoot, "playwright-report"), open: "never" }],
  ],
  outputDir: path.join(repoRoot, "test-results"),
  use: {
    headless: true,
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:13100",
    // Service Worker 会绕过 page/context.route，统一禁用（E2E 不需要 SW）
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    viewport: { width: 1280, height: 900 },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
  ],
});
