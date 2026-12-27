# 安卓原生第一阶段 · 工程与旧数据检查

## 试用入口

安装调试包「乐模国际版」（0.5.2 及以前为「乐模 · 原生预览」），确认原有协议后进入原生首页。断网仍可切换首页、探索、发布、展柜和我。在首页点「查看迁移检查」或直接进入展柜，点「开始检查」。只显示数量与复核提示，重复点击可重做检查。新装无本包账号时会提示登录。

调试包 `com.lemo67.app.debug` 和正式包 `com.lemo67.app` 数据独立。**保留正式版，不要卸载、清数据或用调试包替换正式包。** 本次只用虚构数据验证同包名、同调试签名的覆盖安装。正式包继续进入原有容器，消息通知仍走原入口。在线业务使用已有受控网页和该包内的网页会话，未接管登录、云端写入或上传调度。

## 工程边界

| 部分 | 本次组合及入口 |
| --- | --- |
| 构建 | JDK 21、Gradle 8.11.1、AGP 8.7.2、Kotlin 1.9.25、Capacitor Android 7.6.11 |
| 界面 | Compose Foundation 1.7.6、编译器 1.5.15、Activity Compose 1.9.2。复用现有 app 模块，依赖和原生 Activity 只进 debug |
| 兼容 | minSdk 23、编译及目标 API 35。实测 Android 15 API 35，最低系统启动仍待测 |
| 入口 | [ConsentActivity](../../mobile/android/app/src/main/java/com/lemo67/app/ConsentActivity.java) → [NativeActivity](../../mobile/android/app/src/debug/java/com/lemo67/app/NativeActivity.kt) → 原有 MainActivity。只接受固定栏目，断网时保留原生页面 |
| 检查 | [LegacyProbe](../../mobile/android/app/src/debug/java/com/lemo67/app/LegacyProbe.kt) 调用[本地脚本](../../mobile/android/app/src/debug/assets/legacy-cabinet.js)，[CabinetArchive](../../mobile/android/app/src/debug/java/com/lemo67/app/CabinetArchive.kt) 生成按账号隔离的缓存 |

### 读取规则

1. 用户手动触发。独立 WebView 阻断网络和文件访问，只运行 APK 内的页面与脚本。配置必须是 `https://lemo67.com/`，并验证文档有效来源。只取本机 `lemo.pb.auth` 中的账号 ID 作为筛选条件，不把令牌写入清单。没有本包账号时停止，不能将本机 ID 用作服务端授权。
2. 读取当前账号的 `lemo.cabinet.added`、入柜及套装草稿、布局和排序。读取 IndexedDB 的 `lemo.cabinet.offline` 快照及队列，保留标签、备注、封面顺序；读取 `lemo.cabinet.journal` 的当前同步记录及旧账号键，保留版本和未同步状态。忽略未归属的草稿。
3. 只读打开 `cabinet-outbox.db`，按账号和旧藏品 ID 合并待办计数。对照型号名、封面索引、图片数量、类型、顺序及文件内容。仅原生存在、文件缺失、两侧不符或标记完成但仍需确认回执的任务列入复核。网页独有的待办仍计入待确认。比对通过的数量仅代表两侧一致的任务数。
4. 网页数据按 128 KiB 分块，照片按 SHA-256 复用，逐份写回校验，最后原子写入 `cache/cabinet-preview/<账号>/inventory.json`。中断后重新检查会复用已校验的文件。**缓存可能被系统回收，不能用于备份或作为删除旧数据的依据。** 检查不启动新上传器，旧队列和旧版同步逻辑继续保留。
5. 试验范围为支持 `indexedDB.databases()` 的 WebView、版本 1 的旧库、网页待办至多 500 条、每条最多 9 张且每张不超过 5 MiB、网页清单不超过 16 MiB。超时、未知版本、空间不足等情况保留原件，检查失败不能视为空库。

## 复测覆盖升级

只使用一次性、无账号、无共享数据的独立模拟器和独立 adb 服务。后台运行模拟器（`-no-window -no-audio -no-snapshot`），核实序列号和 AVD 名称，打开飞行模式并关闭 Wi-Fi。禁止对日用机或生产数据执行样本测试。

1. 在单独的基线工作树检出 `25857ef2`。在该工作树根目录执行 `npm ci --prefix mobile`、`npm --prefix mobile run sync`。进入 `mobile/android`，用默认版本执行 `.\gradlew.bat :app:assembleDebug`，单独保留 `app/build/outputs/apk/debug/app-debug.apk`。本次基线为 `0.1.0-dev`（1），由源码构建。
2. 在本分支独立工作树根目录构建预览包。使用同一调试密钥，保持默认站点配置。以下变量只在临时 PowerShell 中设置。

```powershell
npm ci --prefix mobile
npm --prefix mobile run sync
Set-Location mobile/android
$env:LEMO_APP_VERSION_CODE = '2'
$env:LEMO_APP_VERSION_NAME = '0.2.0-preview'
.\gradlew.bat --max-workers=1 :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
$newApk = 'app/build/outputs/apk/debug/app-debug.apk'
$tests = 'app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'
```

3. 先用 `apksigner verify --print-certs` 核对基线包、预览包与测试 APK 的签名摘要相同。设置 `$oldApk` 为保留的基线 APK 路径，`$port` 和 `$serial` 必须指向本次临时 adb 服务和模拟器。每步确认成功再继续。种子测试只在空的 SDK 模拟器上显式执行。

```powershell
$runner = 'com.lemo67.app.debug.test/androidx.test.runner.AndroidJUnitRunner'
adb -P $port -s $serial install $oldApk
adb -P $port -s $serial install $tests
adb -P $port -s $serial shell am instrument -w -e phase1 seed -e class com.lemo67.app.LegacySeedTest $runner

# 对照数据库和九个原文件。中间不得卸载、清数据或重置模拟器。
function Get-LegacyFileHashes {
    adb -P $port -s $serial shell "run-as com.lemo67.app.debug sh -c 'sha256sum databases/cabinet-outbox.db files/cabinet-*'"
}
$before = Get-LegacyFileHashes
if ($before.Count -ne 10) { throw '旧版样本不完整' }
adb -P $port -s $serial install -r $newApk
adb -P $port -s $serial shell am instrument -w -e phase1 verify $runner
$after = Get-LegacyFileHashes
if (Compare-Object $before $after) { throw '旧文件发生变化' }
```

4. 打开预览包离线检查，再点「重新检查」。确认无新增副本、无上传和跨账号条目。结束后关闭本次模拟器与独立 adb 服务，清理临时 AVD 和样本。PR 自动执行单元测试、Lint 和打包并编译设备测试 APK，覆盖安装步骤单独执行。

## 本次验收记录

| 项目 | 结果 |
| --- | --- |
| 旧包写入 → 覆盖安装 | API 35 断网，从版本码 1 升至 2。三个 APK 调试签名摘要相同。旧包进程通过测试代码写入两账号同 ID 的样本，未使用真实用户数据 |
| 当前账号 | 缓存藏品 1 件、待确认 2 件（含无图待办 1 件）、照片 9 张、跨存储比对通过 1 件、草稿 1 份、制作记录版本 7 且仍待同步。另一账号、无归属草稿与登录令牌未进入清单 |
| 照片与原件 | 9 张不同的 256 × 192 PNG 均跨分块，逐张解码、逐字节核对，顺序和封面索引 3 保留。连续检查两次仅 9 个文件副本。旧 SQLite 文件与 9 个原文件检查前后散列值相同 |
| 异常和交互 | 模拟中断重试、内容错位、缺图、空库、仅原生任务和完成待确认。离线五栏切换、滑出取消点按、离线链接提示通过 |
| 构建隔离 | 调试包和测试 APK 构建通过。另用生产配置构建未签名 release，检查包内无 NativeActivity 类和迁移脚本。未签名发布、未部署 |

## 后续验收条件

- 在最低系统、不同 WebView 版本和真机上复测。正式升级前用受控测试数据、原包名和正式签名另行覆盖验证，覆盖空间不足与大队列。未通过前继续保留旧入口和原件。
- 原生登录接入后复核手机登录、年龄与权限状态、会话过期和账号切换。核对[认证](../../src/lib/pocketbase.ts)、`/api/search/kits`、[展柜接口](../../src/lib/api/cabinet.ts)的身份及冲突契约，补齐登录后网页往返、入柜耗时和权限错误的端到端验证。
- 持久化迁移另行实现。按账号与旧 ID 幂等落库，核对云端已有记录、更新时间、制作记录版本及照片、封面、标签回执。单个任务只能由一个上传器处理。正式切换前先演练回退，当前可直接停用调试入口，无服务端迁移或回滚操作。
