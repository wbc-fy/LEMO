# 乐模短信核验 · 本地审阅与上线前核对

默认关闭。仅影响开启后的普通新用户注册，已有账号可在「我 → 账号与隐私」自愿绑定。登录方式、发布、编辑、展柜和邮箱验证保持原有规则。手机号只用于核验，不能用来登录、找回密码或证明实名身份。

## 配置边界

以仓库的 [生产模板](../.env.production.example)、[Compose](../docker-compose.yml) 和 [部署说明](DEPLOY.md) 为准。部署脚本接受 --host 或 DEPLOY_HOST，默认目录 /opt/lemo。以下是目标设计，实际主机和运行中配置需运维另行确认。

- lemo67.com → Caddy → web:3000。api.lemo67.com → Caddy → pocketbase:8090。外部禁止访问 /api/internal/sms。PB 经内部网络调用 Web，Web 调用阿里云号码认证。
- 目标目录的 .env 由运维私下维护，Compose 按服务白名单注入。只把 NEXT_PUBLIC_TURNSTILE_SITEKEY 作为公开构建参数。不要把短信参数放进客户端、镜像构建参数、仓库或日志。
- 两端的 LEMO_SMS_ENABLED 默认均为 0，仅 1 启用。共享 LEMO_INTERNAL_SECRET（至少 32 字节随机值）和 TURNSTILE_SECRET。确认 PB 的 LEMO_VERIFY_URL 指向内部 Web 服务。
- 仅 Web 使用 LEMO_SMS_ID、LEMO_SMS_SECRET、LEMO_SMS_SIGN、LEMO_SMS_TEMPLATE、LEMO_SMS_BIND_TEMPLATE 和 LEMO_SMS_KEY。最后一项为独立的 32 字节随机密钥，以 64 位十六进制表示。与数据库分开备份，轮换前先安排既有记录的迁移。
- 签名默认使用「恒创联众科技」。注册使用 LEMO_SMS_TEMPLATE=100001，绑定使用 LEMO_SMS_BIND_TEMPLATE=100004。两者均使用 code 和 min，5 分钟有效。发送成功后只向客户端返回成功标志和实际签名。启用前检查外部覆盖配置，Web 与 PB 需配套更新。
- 找回密码仍通过账号邮箱进行。100003 为密码重置模板，本版本不提供该用途。手机号没有唯一性约束，不能用绑定回执直接重置密码。若单独开发短信找回，应先解决账号归属、共享或回收号码风险、独立挑战与限流、防枚举、一次性重置授权和旧会话失效。
- LEMO_SMS_SCHEME 可选。未设置、空串和纯空白时发送及校验都不传 SchemeName。指定时两端使用去掉首尾空白后的同一名称，最多 20 字符。切换方案前等现有验证码失效，确认默认方案没有与别的业务共用验证码场景。无需创建一键登录方案。
- PB 的 LEMO_SMS_DAILY_LIMIT 默认为全站每日 100 次。单号每分钟 1 次、每日 5 次，单 IP 每小时 15 次，人机验证前每 IP 每分钟 10 次。按 UTC 固定窗口计数，供应商发送失败也占额度。每次挑战限 5 次核验、5 分钟内有效、成功后消费。确认可信代理和真实 IP，生产禁用测试窗口缩放。

## AccessKey 首次注入（待单独批准，CI 不执行生产入口）

审核 [注入脚本](../scripts/inject_sms.py) 后，由运维在可信、无录屏和输入记录的 Linux 终端操作。暂停其他配置写入，确认 /opt/lemo/.env 为 root:root 的 0600 普通文件，目录仅 root 可写。先排除 Compose 外部环境和覆盖文件对开关的覆盖。脚本仅支持简单单行赋值，不支持 export、多行、转义或引用待写字段。已有非空凭证、重复目标字段、开关非 0 均拒绝。不要清空已有凭证来绕过保护。

获准后使用 root 运行 `python3 -I -B /opt/lemo/scripts/inject_sms.py --apply`。按隐藏提示分别输入两遍 ID、两遍 Secret，最后输入 INSTALL。不要通过命令行参数、管道、聊天或工单传值。仅在服务器上以同目录 0600 临时文件原子替换，保留其他配置，写入开关 0，不重启服务。若中断或报告未确认，先检查文件元数据和字段是否存在，勿打印内容或直接重试。写入后运行中的容器不会自动更新。脚本不创建 AccessKey、不生成 LEMO_SMS_KEY，也不负责轮换、签名模板配置或激活。

离线运行 `python3 -B -m unittest scripts.test_inject_sms`，文件保护用例在 Linux CI 执行。不要用生产入口测试。

## 最小验收顺序

1. 审核单个短信迁移、注册守卫、绑定路由和隐私告知。备份数据库，先在隔离环境以关闭状态检查原有账号操作、新注册及旧客户端兼容性。回退优先同步关闭开关，反向迁移仅在没有已绑定账号时放行。若出现 SMS_RECEIPTS_PRESENT，应保留迁移和写入保护，不要强行删列。
2. 核对号码认证开通状态、配套赠送签名与支持 code、min 的模板。仅需 dypns:SendSmsVerifyCode、dypns:CheckSmsVerifyCode 两项操作。核实消费预警与云端限额。不要在审阅记录中粘贴密钥。
3. 离线运行 npm test -- tests/sms-provider.test.ts tests/hooks/sms.test.ts tests/hooks/guard.test.ts。供应商测试拦截 SDK 的 callApi，钩子使用内存 SQLite 和模拟人机验证，真实 PB 运行时另用下述脚本演练，运营商链路未调用。
4. 获得单独授权后才在预发布验证迁移、内部鉴权、反代拒绝、日志脱敏、Turnstile、测试号码收发、错误与过期、重发、注册、自愿绑定和注销。核对前后端开关一致、老用户原有功能不受限后再单独审批生产启用。

[阿里云发送接口](https://help.aliyun.com/zh/pnvs/developer-reference/api-dypnsapi-2017-05-25-sendsmsverifycode) · [校验接口](https://help.aliyun.com/zh/pnvs/developer-reference/api-dypnsapi-2017-05-25-checksmsverifycode)

## 临时 PocketBase 演练

运行 `node scripts/drill-sms.mjs <PocketBase可执行文件> [旧版pb_hooks目录]`。使用 Node 24 和 PocketBase 0.40.5，工作区 test-results 下创建独立临时库。可选的旧版钩子目录只用于升级前和无绑定回退后的启动，省略时使用当前钩子。脚本不加载项目 .env，不需要超级用户。短信和人机验证均由本机模拟，收据为合成数据。

- 首轮确认直接撤销迁移后重新升级会丢失绑定。现已在删表前检查核验记录，存在记录时拒绝撤销。无绑定时完成 down、旧账号登录、重新 up。
- 核对开关未设置、开启和关闭三种状态。验证旧会话、老用户资料、帖子与藏品创建及编辑、自愿绑定、防伪造、防重放、用途隔离。将停库副本恢复到独立目录，核对四个账号、两条绑定和未绑定账号操作。
- 此处仅验证停库复制的演练副本，不代表生产备份或真实短信验收。反向迁移会清除未完成的验证码挑战，先停止新请求并等待有效期结束。

## 回退与验收记录

- 如验证码异常，先暂停短信请求，确认是否允许恢复原有无短信注册。若不允许，先暂停新注册。两端同时将 LEMO_SMS_ENABLED 恢复为 0，并重建受影响的服务容器，核对状态、原有登录、资料更新和发布。保护已加密字段，保留原解密密钥。
- 代码回滚依照 [发布清单](RELEASE-CHECKLIST.md) 选择已验证版本。旧版若不保护新增字段，应保留字段写入守卫或先隔离相关写入，确认兼容后再回退。仅在确有数据损坏时评估从已演练过的备份恢复，避免覆盖部署后的有效数据。
- 本地复核使用 Node 24.16.0 和根目录、worker 各自的锁文件。首次全量单测缺少 worker 独立依赖，七个套件未能加载。离线安装后同一命令 npm test -- --maxWorkers=4 通过 1924 项、跳过 49 项。期间调整过表单和内部校验，未更改 Vitest 配置或排除套件。类型检查、生产构建及 360、1280 两档浏览器模拟通过。未执行真实短信和生产验收。
