# Android Alpha 内测与生产验收（V3.0 第一批）

> 本文件只记录**可公开的执行步骤与判据**。生产凭据、OSS 控制台、账号处置由项目所有者执行；
> 任何 secret、keystore、AK/SK、用户 token 不写入仓库、日志或聊天记录。

## 1. 基线

- 代码：`origin/main` 最新提交（本批从 `fa9a02a0` 起）。
- Android：Capacitor 7.6.11，compileSdk/targetSdk 35，minSdk 23。
- 发布渠道：Android Alpha（内测），不是正式商店版本。
- 版本清单：站点静态 `public/app-version.json`；App 启动后只读该文件，不携带用户数据。

## 2. 签名 APK 构建

### 2.1 所有者准备（只做一次）

1. 在本地生成 release keystore（不要放进仓库）：

   ```bash
   keytool -genkeypair -keystore lemo-release.jks -alias lemo \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

2. 将 keystore 做 base64 后写入 GitHub Actions secret：

   - `LEMO_ANDROID_KEYSTORE_BASE64`
   - `LEMO_ANDROID_KEYSTORE_PASSWORD`
   - `LEMO_ANDROID_KEY_ALIAS`
   - `LEMO_ANDROID_KEY_PASSWORD`

3. 记录证书 SHA-256 指纹，后续覆盖安装必须一致；不同指纹视为不同应用，不能覆盖升级。

### 2.2 CI 构建

1. 打开 Actions → `Android app` → `Run workflow`。
2. 勾选 `build_release`。
3. 下载 artifact `lemo-android-release`。
4. 验收：

   ```bash
   apksigner verify --print-certs app-release.apk
   aapt dump badging app-release.apk | head -n 3
   ```

   判据：`applicationId=com.lemo67.app`、`versionCode` 等于本次 workflow 注入值、
   `apksigner` 通过、证书指纹与所有者记录一致。

### 2.3 本地构建（无 secrets 时）

```bash
cd mobile
LEMO_APP_PROFILE=production npx cap sync android
cd android
./gradlew assembleRelease
```

无签名时产出 `app-release-unsigned.apk`，只能用于构建验证，不能安装验收。

## 3. 版本检测与问题反馈

- App 启动首屏完成后，后台 GET `https://lemo67.com/app-version.json`（5s 超时、64KB 上限、仅 HTTPS）。
- `latestVersionCode > BuildConfig.VERSION_CODE` 时弹原生对话框：
  - 去下载 → `updateUrl`（仅允许 `https://lemo67.com/`）；
  - 问题反馈 → `feedbackUrl`（默认 `/help`）；
  - 稍后 → 关闭，不阻塞使用。
- 网络失败、JSON 非法、URL 非 LEMO 域：静默忽略，不弹错误。
- 每次 Activity 只检查一次；不采集设备标识、不上报用户行为。
- **正式签名包未发布前，`latestVersionCode` 保持 `1`**，避免已装旧包被提示升级到不存在的版本；
  发布签名包时再同步为实际 `versionCode`；不强制升级时不要改 `minSupportedVersionCode`。

问题反馈入口：

1. App 内“我的 → 帮助与反馈”或 `/help`；
2. 版本更新对话框的“问题反馈”；
3. GitHub Issues（附 `versionName`、`versionCode`、Android 版本、WebView 版本、复现步骤）；
4. 弱网/崩溃请附 `adb logcat -d` 中 `com.lemo67.app` 相关片段（先自行脱敏 token/手机号）。

## 4. 真实设备验收矩阵

每台设备执行同一清单，记录 `设备型号 / Android 版本 / WebView 版本 / 结果 / 证据文件`。

| 编号 | 场景 | 操作 | 通过判据 |
| --- | --- | --- | --- |
| A1 | 安装/覆盖 | 安装签名 APK；再装同签名新 versionCode | 首次安装成功；覆盖安装不丢登录态 |
| A2 | 注册 | 新账号 + 真实 Turnstile | 注册成功或收到明确校验失败；无静默放行 |
| A3 | 登录持久化 | 登录 → 杀进程 → 重启 | 仍为同一账号；退出后不自动登录 |
| A4 | 图片上传 | 相册选图、拍照、压缩后发布/存草稿 | 图片上传成功；失败有中文提示 |
| A5 | GLB/STL 上传 | 文件管理器选 `.glb`/`.stl` | 可选、可上传；超限/类型错误被拒 |
| A6 | 模型下载 | 授权作品点下载；断网/过期链接 | 落 `Downloads/LEMO/`；Dedup 生效；失败提示 |
| A7 | 3D 工作台 | `/build/lm01` 旋转/缩放/播放/总览；开“移除动画” | 模型可见、可交互；无空白 |
| A8 | 展柜同步 | 展柜增删改 → 另一台设备登录同账号 | 数据一致；刷新后不丢 |
| A9 | 弱网 | 3G/高延迟/断网恢复 | 首屏可重试；离线页可回站；不白屏 |
| A10 | 崩溃恢复 | 3D 连续切换/后台杀进程 | 最多 2 次自动恢复；之后明确退出，不无限重启 |
| A11 | 外链 | 小店/备案/反馈链接 | 系统浏览器打开；返回 App 状态不丢 |
| A12 | 键盘/安全区 | 登录、评论、发布输入 | 输入框不被键盘/手势条遮挡 |

## 5. 生产验收顺序（所有者执行）

1. **迁移演练**：`npm run drill:all`；判据 `MIGRATION DRILL PASS`（全新库 + 存量升级）。
2. **备份恢复演练**：从对象存储拉最新备份到临时实例；判据：登录、帖子、图片可读；恢复后不接生产写流量。
3. **生产配置预检**：`npm run preflight -- --prod`；判据 PASS，`LEMO_BACKUP_ACL_VERIFIED=1`。
4. **安全镜像验收**：`npm run verify:security-docker`；判据 `SECURITY_DOCKER_PASS`。
5. **部署前回归**：`npm run typecheck && npm test && npm run build`；判据全绿。
6. **部署后复核**：按 `docs/SECURITY-MANUAL-ACCEPTANCE.md` 逐项勾选；未勾选不得标记“已关闭”。

## 6. 本批未验证 / 剩余风险

- 真实设备 A1–A12：需项目所有者提供设备与测试账号后执行；本仓库只提供清单和自动化门禁。
- 真实 OSS 签名下载/重定向：Alpha A6 抽验；预检层已做逐跳校验，但 DownloadManager 仍有 TOCTOU 理论窗口。
- Worker 容器 seccomp/user namespace：本批只做 read_only/cap_drop/no-new-privileges/pids/tmpfs；更细隔离需单独验证。
- 行数配额并发上界：create 前计数，极端并发可能略超；需真实库压测确认可接受。
- iOS：Windows 未构建，按 `docs/mobile/IOS_PLAN.md` 在 macOS 执行。
