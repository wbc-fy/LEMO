# 安卓原生第二阶段 · 登录与离线展柜

## 手机试用

1. 安装「乐模 · 原生预览」。本次使用 `com.lemo67.app.debug`，版本 `0.3.0-preview-dev`（3）。同一密钥生成的第一阶段预览包可直接覆盖。保留正式版和原有数据，两包的数据目录互不相通。
2. 首次联网点「登录乐模」，使用用户名或邮箱和密码，也可以选择手机验证码。手机方式从在线登录页完成人机验证并获取短信，返回原生表单输入验证码。新注册账号必须先按提示确认年龄。也可点「使用本机在线版账号」验证当前调试包已登录的网页账号。
3. 进入「展柜」。看到「已保存到本机」说明目录已保存。若显示照片待下载，保持联网等待同步结束，或联网后再点「刷新」。需要离线查看全部照片时先确认待下载提示已经消失。
4. 关闭网络、结束应用进程，再次打开应用。从首页或底栏进入「展柜」，切换实体收藏、虚拟收藏和收藏集。点藏品查看照片、数量、入柜日期和备注，有多图时可翻页。详情返回保留原来的浏览位置。
5. 从「我」点「退出并切换账号」。退出后不能直接访问旧账号的离线记录，重新登录需要联网。另一个账号不会看到原账号的本地副本。

原生展柜提供已同步数据的只读浏览。其他在线业务继续使用原容器。用户手动打开在线页时会访问配置的在线服务，真实短信只应由用户自行申请。首次安装、退出登录或清除应用数据后，本机没有可直接使用的离线会话。

## 实现与兼容

| 部分 | 实现 |
| --- | --- |
| 认证 | [NativeAccount](../../mobile/android/app/src/debug/java/com/lemo67/app/NativeAccount.kt) 对接 PocketBase 密码、短信、刷新、本人状态和年龄声明接口。凭据不写日志，密码和验证码不落盘。原生会话使用 Android Keystore 和 AES-GCM，放在应用私有的免备份目录 |
| 账号边界 | [ShelfModel](../../mobile/android/app/src/debug/java/com/lemo67/app/ShelfModel.kt) 仅为服务端核验通过的账号保存会话。未完成年龄确认时不开放原生展柜，未成年人模式沿用在线端。明确拒绝或退出时停止旧任务并撤下个人数据。断网时继续读取上次确认的本机快照，撤权需在下次联网核验后生效 |
| 网页往返 | [LegacyProbe](../../mobile/android/app/src/debug/java/com/lemo67/app/LegacyProbe.kt) 仅在固定来源、阻断网络的本地文档中读写本包网页会话。在线页沿用原站点的会话存储方式。回到原生页复核账号，退出或切号后不沿用原账号。未注入远端脚本或开放原生凭据接口 |
| 本地数据库 | [ShelfDatabase](../../mobile/android/app/src/debug/java/com/lemo67/app/ShelfDatabase.java) 使用 Room 2.6.1，独立的 `native-cabinet.db` 版本 1。主键为账号、分区和业务 ID，优先使用 legacyId。分区按 24 件读取，所有查询均限定账号 |
| 更新 | [ShelfRepository](../../mobile/android/app/src/debug/java/com/lemo67/app/ShelfRepository.kt) 按账号每页请求 60 条记录，检查归属、总数、页码与 ID。三个分区全部返回后事务替换，重复 ID 或中途失败保留上次目录。后台下载展示尺寸的图片，原子写入私有目录。未完成时显示缺图数量，刷新复用已保存文件 |
| 界面 | [SignIn](../../mobile/android/app/src/debug/java/com/lemo67/app/SignIn.kt) 和 [ShelfScreen](../../mobile/android/app/src/debug/java/com/lemo67/app/ShelfScreen.kt) 使用 Compose。封面优先，缺图用本地封面样式，收藏集按账号在 Room 中查找关联藏品 |

### 迁移与回退

- 正式包启动入口、服务器、网站和旧上传队列无配套变更。原生登录不会把正式版的数据搬到调试包。
- 「核对旧版数据」检查同包网页存储及旧待办，按账号和业务 ID 比对已同步实体。网页独有待办、未同步制作记录、旧照片和草稿保留原件，不把尚未核实的内容合并进已确认目录。参见[第一阶段](NATIVE_PHASE1.md)。
- 退出会隐藏该账号的本地副本并清除原生凭据，保留私有文件以便本人再次登录。首次登录后要等至少一次完整目录同步。图片内容为离线展示副本，不能作为原图备份。
- 回退可停用预览入口，原版继续工作。上线前仍需正式签名覆盖升级、真实手机和最低系统验证，以及生产环境短信、人机验证、网页往返和云图片签名链路实测。未开通原生入柜、编辑或离线写入。

## 开发复测

沿用[第一阶段构建环境](NATIVE_PHASE1.md)。在独立工作树完成依赖安装和开发配置同步，进入 `mobile/android` 执行以下命令。

```powershell
$env:LEMO_APP_VERSION_CODE = '3'
$env:LEMO_APP_VERSION_NAME = '0.3.0-preview'
.\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest :app:lintDebug
```

仅使用本轮新建的后台独立 AVD，名称为 `phase2`，运行参数含 `-no-window -no-audio -no-snapshot`。使用独立的 ANDROID_AVD_HOME、ANDROID_EMULATOR_HOME 和非默认 adb 服务。核实模拟器身份，开启飞行模式，关掉 Wi-Fi，安装上述 APK 和测试 APK。设备应没有个人账号和待办。禁止对真实设备运行。回到仓库根目录，在同一临时环境中执行以下命令。变量指向该专用服务、模拟器及锁定版本的本地 PocketBase。

```powershell
$env:ANDROID_ADB_SERVER_PORT = $port
$env:LEMO_TEST_SERIAL = $serial
$env:PB_BINARY = $pocketBase
node --experimental-eventsource --test mobile/scripts/check-native-shelf.mjs
```

[测试脚本](../../mobile/scripts/check-native-shelf.mjs) 使用项目的 PocketBase 隔离测试库、随机凭据和本机短信替身。仅在测试进程内注入本机 API，临时建立 adb 反向转发，断网重启用例执行前移除转发并强停应用。结束后清理本轮模拟器、adb 服务及临时资料。PR 编译设备测试，真机或模拟器运行仍单独进行。

| API 35 隔离验收 | 观察结果 |
| --- | --- |
| 密码、手机与年龄 | 双账号密码登录、刷新、封禁拒绝、验证码登录与首次年龄声明通过，未发送真实短信 |
| 数据隔离 | 甲有 62 件实体藏品，乙有 1 件。两账号均含虚拟收藏及收藏集。退出后原生和本包网页会话清除，切换后未混入其他账号数据 |
| 弱网与恢复 | 模拟目录提交后中断，62 件可读且 5 张待补。重试后缺图数归零，重复主键写入失败时旧快照回滚 |
| 断网重启 | 移除本地转发、飞行模式下强停再冷启动，能打开详情并切到第二张照片，刷新失败后仍可查看上次记录。切换分区再返回保持浏览位置 |
