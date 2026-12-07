# LEMO Mobile 文档

| 文档 | 内容 |
| --- | --- |
| [Android 构建与架构](ANDROID_BUILD.md) | 技术选型、原生适配、白名单、开发/正式配置、构建与 CI |
| [V0.1 测试报告](TEST_REPORT.md) | 审查结论、构建/安装/功能验证记录、已知问题 |
| [Android Alpha 与生产验收](ALPHA_ACCEPTANCE.md) | 签名 APK、真机 A1–A12、版本检测/反馈、生产验收顺序 |
| [iOS 适配计划](IOS_PLAN.md) | WKWebView 差异、下载/上传/3D/键盘验证项、TestFlight 路径 |
| [mobile/README](../../mobile/README.md) | 快速开始与目录说明 |

## 一句话

App 是受控 WebView 壳，加载 `https://lemo67.com`；前端、后端、OSS、CDN、Worker 均保持原样。
