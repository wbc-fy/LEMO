# 乐模随身 · 原生精简版

保留国际原生版的展柜和模型资料库。小乐作为两个页面内的本地桌宠，无对话、推理、推送、悬浮窗权限和独立导航。点按换表情，拖动保存相对位置。连续闲置五分钟有两成概率休息二十秒。登录和编辑时不显示。

在 mobile 完成 npm ci 和 npm run sync 后进入 android，执行以下命令。

    ./gradlew :pocketNative:testDebugUnitTest :pocketNative:lintDebug :pocketNative:assembleDebug

输出为 pocket/native/build/outputs/apk/debug/pocketNative-debug.apk。包名 com.lemo67.pocket.nativeapp。旧 :pocket 是无网络权限的独立离线试验，保留旧包和沙盒，不读取或导入其数据。两个包可以并装，卸载旧包会丢失旧包本机记录。

构建时从 app 的原生源码集原样取用 Shelf 系列、登录、账号和后台设置，型号选择器和目录取自 shared。ShelfIntegrations 隔离完整版专有的推送、旧网页凭据和社区。随身版没有上述入口，也不接管旧队列。原生展柜按原版使用工具站账号及本人数据，具有真实写入能力。离线精选使用公开目录，完整目录、完整展柜和短信验证沿用系统浏览器，独立登录，不传递应用令牌。

验收时用独立模拟器检查协议、拒绝退出、同意后两栏切换、条码搜索保留、入柜登录及返回、桌宠按压及拖拽、重启位置。真机账号与同步需另用测试账号验收。回退时移除本模块注册和对应源码，恢复完整版的集成调用，不清除设备数据。
