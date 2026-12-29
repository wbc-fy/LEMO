# 原站审核和审核协议

完整原站的两套部署共用 [审核实现](green-review.mjs) 和 [判定协议](green-protocol.mjs)。原命令仍是 `node scripts/green-review.mjs --watch`。独立打包要保持相对目录，复制 `scripts/green-review.mjs`、`services/moderation/green-review.mjs` 和 `services/moderation/green-protocol.mjs`，并从根锁文件安装运行依赖。原有调用方若引用 `scripts/lib/green-protocol.mjs` 则同时保留此转发文件。

沿用各站已有 PB 内部审核接口、预算和启用条件。只在进程管理器注入当前站点的配置，凭据不进构建上下文。联验使用合成数据及模拟客户端，不启动在线审核。

## 既有独立社区审核任务

独立后台进程一次处理一个社区号的一份待审稿。默认关闭，不在网页、国际站启动流程或定时器中自动运行。一次任务最多审核一次正文和九张原图，不重试。只有平台确认了数据处理地域、服务额度和本批费用授权才可启用真实调用。

## 平台配置

- 沿用国际图文接收端的绝对路径。用 `DB_PATH` 指向已有社区库，`LEMO_PUBLICATION_CONFIG` 指向已有配置文件。文件中须指定独立且已初始化的证据库和四份互不相同的 Ed25519 公钥。作者资格、审核证据、展示授权和服务回执各自独立。私钥由各签发方持有，审核任务不读取私钥。
- 由平台提供国际审核端、访问凭据和适用的处理地域。服务需能按请求编号独立复核本次审核对象、顺序与结果。若已有供应商支持所需地域和协议，可使用原有账号。国内脚本的默认配置不能直接用于国际原图。
- 外部签发端必须独立核对审核服务记录和稿件绑定，并返回服务回执签名及审核角色签名。平台已有兼容签发服务时可以复用。单独开通内容审核或对象存储都不能代替该服务。
- 任务从接收器按序取图。已启用 R2 的社区库须为接收器保留原有 `LEMO_PUBLICATION_R2_CONFIG`，受信适配器与接收器在同一进程内运行，必须由平台审查并固定。审核逻辑不另建存储桶，不向外部服务传递存储凭据。审核端如需单独的临时传输，平台应在其适配层按已批准的地域与保留期限配置。

## 进程内接口

受信调用方传入社区号及下列接口。配置和函数不得来自浏览器请求。

- `service.text(text, context)` 和 `service.image(bytes, context)` 按原审核响应协议返回 `statusCode`、`body.code`、`body.requestId`、`body.data`。上下文包含 `nonceHash`、`expires`、`index`、`digest`。正文序号为 0，图片从 1 递增。适配器必须限制调用时长并禁用自动重试。
- `issueReceipt({ binding, nonceHash, expires, items })` 接收稿件绑定及逐项的 `{ digest, reference }`。引用来自服务请求编号。只允许依据独立核实的记录签发，不能根据任务进程的成功状态签发。返回 `{ record, report, receiptSignature, evidenceSignature }`，两份签名均为标准 Base64。签名输入沿用 `receiptPayload` 和 `evidencePayload`。
- `runReviewTask({ enabled, owner, openIntake, service, issueReceipt })` 仅在 `enabled === true` 时工作。接收器由 `openIntake()` 独占创建，调用完成后自动关闭。所需方法为 `claim(owner)`、`image(owner,ticket,nonce,index)`、`receive({nonce,envelope})`、`reject(owner,ticket,nonce,state)`、`close()`。负向收尾只允许 `risk` 或 `error`，不得传入逐项通过数组。

国际端只从 `scripts/lib/green-protocol.mjs` 导入 `once` 与 `verdict`，不加载国内审核脚本、阿里云 SDK 或 OSS 客户端。原站入口按上节清单打包。原脚本用主模块路径判断是否运行命令行循环，导入不会调用 `run`、创建收费客户端或提交审核。原 `detector` 对图片使用限定地域的国内临时桶，国际任务不调用它，也不调用原站内部接口。

## 单次命令

平台固定受信任适配器模块的绝对路径，模块必须由运维管理，不能从网页、投稿或任务输入中选择。它导出 `service` 和 `issueReceipt`，按需导出 `publicationPermit`。标准输入只接收一个 32 位社区号及可选换行。标准输出只返回状态。无参数时不读输入、不打开数据库、不加载适配器。以下仅说明经授权后的调用方式，不要在开发验证中连接真实服务。

```sh
node services/moderation/run.mjs --once /trusted/review-adapter.mjs < /trusted/subject
node services/moderation/run.mjs --once-with-permit /trusted/review-adapter.mjs < /trusted/subject
```

两条命令按任务意图择一，均只领取新稿。第一条只审核。第二条须事先取得独立展示许可来源，在审核通过后调用 `publicationPermit({ owner, id, ticket, fingerprint })`，只接收与当前绑定一致的 `publication/allow` 记录及其签名 `{ record, signature }`。接收器通过原 `receive` 验签，再用 `authorize` 重新核对资格、审核证据、展示许可和原件。不要在适配器中根据审核通过自动签发展示许可。返回 `authorized` 才表示本次已建立展示授权。若展示许可缺失或验签失败，已核实的审核记录仍保留，不能重领或重复计费。

## 返回与恢复

`off` 表示未启用，`idle` 表示没有待审稿，`next` 表示已隔离坏稿，下一次可继续领取。`risk` 留待人工核查，`error` 表示未能确认审核完成。撤权或过期时不绕过接收器补写，未完成的票据由原队列过期处理。不要盲目重发已经产生费用的请求。

`clear` 仅表示接收器通过了双签审核。原稿仍为私有待审，发布还需要有效作者资格和独立的展示授权。日志只记录返回状态，不记录任务对象、正文、原件、票据、凭据或签名。
