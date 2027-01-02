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

## 原生入口与随身体验包

- 国际版以 `LEMO_APP_TARGET=global` 构建。保留原包名和签名配置。协议确认后进入 Compose，正式清单移除网页主活动。展柜沿用工具站的账号、Room 和后台同步，离线型号可带入原生表单。社区等尚未原生化的功能通过系统浏览器独立登录，不注入应用令牌。国际版关闭旧库核对，保留网页缓存、草稿和待传任务，无法核实身份时不得判空或导入。正式覆盖升级受阻。只读盘点按站点 ID 统计 IndexedDB 编辑稿，核对工具账号、共同主体、会话和有效期，配对路径只返回数量。独立 WebView 可能无法访问旧标签页的 sessionStorage，缺失时停止。模拟数据测试不证明真机可取得原会话。真机覆盖安装须验证异 ID、离线编辑九图及封面、重启切号隔离和重试防重后才能放行。
- 国内原正式入口、网页和 PWA 不变。此前文档中的调试包和网页壳说明为各阶段记录。

### 随身原生精简版

[构建与验收](../../mobile/android/pocket/native/README.md)使用独立模块 `:pocketNative`。包名 `com.lemo67.pocket.nativeapp`，使用原账号展柜、原生编辑与同步、原型号目录。小乐只在应用内按预设动作互动。与旧离线包可以并装，登录后操作的是本人真实展柜。开发包不做商店分发。

### 早期离线试验包

- 旧版乐模随身由 `mobile/android/pocket` 构建，包名 `com.lemo67.pocket`。无联网权限，独立应用沙盒。两个原生入口复用控件、照片解码和公开离线型号选择，随身版不读取国际号、私有目录或旧版缓存。

在 `mobile` 安装锁定依赖并执行 `npm run sync`，进入 `android` 后运行 `./gradlew :pocket:assembleDebug :pocket:testDebugUnitTest :pocket:lintDebug`。体验包位于 `pocket/build/outputs/apk/debug/pocket-debug.apk`，仅供本机体验，不用于商店分发。

随身版首屏为示例，选择「试用这组」才写入本地。可以搜索离线发行样本或从相册、手动入柜，单独记录同款多盒。照片与布局仅保存在应用内，清除应用数据或卸载会丢失，移出展柜不会立即清理原图。分享由用户确认后通过 Android 系统分享面板发出前十二件的合影，不等同于备份。
