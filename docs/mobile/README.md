# LEMO Mobile 文档

| 文档 | 内容 |
| --- | --- |
| [安卓原生第四阶段](NATIVE_PHASE4.md) | 真机后台同步、弱网注入、应用进程回收、上传计数和已知限制 |
| [安卓原生第三阶段](NATIVE_PHASE3.md) | 实体藏品入柜、相机、草稿、离线编辑、联网续传和冲突处理 |
| [安卓原生第二阶段](NATIVE_PHASE2.md) | 账号登录、Room 快照、离线展柜、照片补齐与断网重启测试 |
| [安卓原生第一阶段](NATIVE_PHASE1.md) | 原生调试包、离线入口、存量数据核对与跨版本测试 |
| [Android 构建与架构](ANDROID_BUILD.md) | 技术选型、原生适配、白名单、开发/正式配置、构建与 CI |
| [V0.1 测试报告](TEST_REPORT.md) | 审查结论、构建/安装/功能验证记录、已知问题 |
| [Android Alpha 与生产验收](ALPHA_ACCEPTANCE.md) | 签名 APK、真机 A1–A12、版本检测/反馈、生产验收顺序 |
| [iOS 适配计划](IOS_PLAN.md) | WKWebView 差异、下载/上传/3D/键盘验证项、TestFlight 路径 |
| [mobile/README](../../mobile/README.md) | 快速开始与目录说明 |

## 一句话

正式包仍使用受控 WebView，调试包在协议确认后进入 Compose。网站、后端、OSS、CDN、Worker 无需配套上线。
