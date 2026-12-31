# 历史独立社区兼容与恢复

当前完整国际站使用[双站原站部署](../docs/WEB-EDITIONS.md)及[配对编排](../services/backend-global/compose.yml)，复用原站 Next、PocketBase 和业务钩子。下文只适用于独立社区的旧库恢复、兼容测试和隔离演练。不得将旧目录或数据库挂到正式配对站。直接调用旧命令时须明确设置 LEMO_EDITION=international，且两端共享账号开关均关闭。

## 构建与运行

- 从仓库根目录按[独立编排](compose.yml)构建两个镜像。网页使用根 Dockerfile，构建时设 `NEXT_PUBLIC_LEMO_EDITION=international`。复用国内公开的 `NEXT_PUBLIC_ASSETS_BASE`、`NEXT_PUBLIC_PHOTO_CDN`、`NEXT_PUBLIC_PHOTO_UPLOAD` 和运营方展示配置。核验部署域名的 CORS、图片防盗链和模型直传。不要复制国内环境文件、签名密钥、账号库和业务卷。
- [社区服务镜像](Dockerfile)使用 Node.js 24，按根锁文件装入 sharp 和所需依赖，构建时验证 JPEG 编码。单实例使用独立持久卷，容器内由 node 用户运行。单独调试先在仓库根目录安装依赖，注入配置后执行 `node international/archive/start.mjs`，根路径不提供页面。
- 在独立环境注入密钥后执行 `docker compose -f international/compose.yml config --quiet`，不输出解析后的完整配置。按发版流程发布两个镜像，预构建时将两处 build 替换为对应的 image。不要把密钥传入前端或构建参数。

| 配置 | 值 |
| --- | --- |
| WEB_ORIGIN | 国内网页源固定为 `https://lemo67.com` |
| LEMO_COMMUNITY_ORIGIN | 独立国际站源固定为 `https://lemo67.net` |
| LEMO_PB_ORIGIN | 国内签发源固定为 `https://api.lemo67.com` |
| LEMO_BRIDGE_SECRET | 服务端共享的 32 至 256 个字符的随机密钥，由密钥管理注入，禁止进入浏览器、镜像及日志 |
| DB_PATH | 容器默认 `/data/community.sqlite`，挂载整个 `/data` 目录。直接运行需指定独立持久路径 |
| LEMO_PUBLICATION_CONFIG | 可选。服务端外部 JSON 文件的绝对路径，未设置时关闭公开图文读取及讨论。见[运行配置与离线验收](#运行配置与离线验收) |
| HOST、PORT | 容器监听 `0.0.0.0:8787`，直接运行默认仅监听回环 |

## 双站媒体和网关核验

现有模型、照片和改件留在国内。以下操作只检查本地配置，无需启动容器。使用 Node.js 22 或更高版本，配置文件放在仓库及 Docker 构建上下文之外。在国内部署配置所在目录生成三项公开媒体参数，检查成功后才可带到国际站。不要把完整 Compose 输出写入文件或日志。

```sh
docker compose config --format json | node scripts/check-edition-compat.mjs --media > ../cn-media.env
```

国际站仅导入上述公开文件。另一个文件由国际站单独管理，存放运营方信息及运行时凭据。用将要构建的同一组参数核对配置，包括所有覆盖文件。预演时保留临时解析，检查应阻止把它当正式配置。预构建镜像须在构建阶段检查，并记录对应镜像摘要。

```sh
docker compose --env-file ../international.env --env-file ../cn-media.env -f international/compose.yml config --format json |
  node scripts/check-edition-compat.mjs --check ../cn-media.env
```

核对实际镜像中的媒体路径和开关。国际站不设置国内 `NEXT_PUBLIC_ASSET_PREFIX`，两份网页的 `/_next/static` 内容可能不同。清点以下访问路径，任何必需项未通过时保持原有入口。

| 路径 | 切换前核验 |
| --- | --- |
| 国内网页和账号 | 两站的站点源分别是 `https://lemo67.com`、`https://lemo67.net`。核验国内网页的业务接口预检、原站账号换票和撤回，国际站禁止本地代理带凭据的业务请求。 |
| 照片 | 两站均可向私有照片桶 POST。照片桶无需浏览器 GET。检查旧 PB 图、公开云图跳转、本人待审图、缩略图、高清确认与删除。照片 CDN 须兼容签发端跳转后的空 Referer，保留签名验证。 |
| 拼装和改件 | 两站均可 POST 到改件桶，保留签名 GET 回退。分别检查拼装、改件 CDN 的 GET、分段响应、Origin 和防盗链。交替使用两站来源检查缓存命中，不能把一站的跨域响应头返回给另一站。 |
| 预演与回退 | 核对两个容器的国内域名解析及回环端口。正式配置不能保留预演的 hosts 覆盖。核对旧站未同步数据、备份与回退镜像。先验证测试账号，最后开放设置入口。异常时关入口、停签发、保全增量，按双版说明回退。 |

### 离线准备 OSS 规则

使用已有的两个桶的完整 CORS XML 导出文件。下面的命令只输出候选 XML，不访问云端。保持原文件独立，逐条比较新增项，避免覆盖其他来源。若原规则含通配来源、额外国际站权限或缺少对应国内方法，生成会终止，需逐项复核。

```sh
python3 -B scripts/edition-oss-cors.py photos < ../photos.original.xml > ../photos.candidate.xml
python3 -B scripts/edition-oss-cors.py mods < ../mods.original.xml > ../mods.candidate.xml
```

只给精确来源 `https://lemo67.net` 补照片 POST、改件 POST 和 GET，沿用对应规则的请求头与暴露头。不要修改桶 ACL、RAM 或签名有效期。经授权后再应用和验证，回退时仅移除本次增量。预检成功仍须用测试作品验证签发、直传、浏览器能读到响应、入库、播放及清理。真实计费调用须先按项目规则取得授权。

## 入口与登录

- 核验域名归属并启用 HTTPS。按 [Caddyfile](Caddyfile) 把 `/sso`、`/v1/*` 送至 `127.0.0.1:8787`，网页送至 `127.0.0.1:8788`。旧相对图片地址回国内读取，浏览器的业务 API 直接请求国内站，境外主机不开放国内 Next API。保留 Origin、Cookie 和 Set-Cookie，不缓存会话、授权和用户数据。按来源限频并限制请求体、超时和连接数。禁止记录凭据、请求体、Cookie、原始查询参数。限制数据库、备份与代理日志访问权限。
- 国内站向 `/sso` 进行顶层表单 POST。服务端核对国内来源与一次性码，成功时设置 `__Host-lemo_community`，仅本站可用，带 Secure、HttpOnly 和 SameSite=Lax，30 分钟后失效。有效来源换票失败会清除旧会话。页面经 303 返回干净的首页或失败提示。国内密码和登录令牌不参与换票。
- 网页通过同源 `POST /v1/session` 核验身份。后续社区请求携带当前社区编号 `X-Lemo-Subject` 防止跨标签换号错发。服务端每次向国内复核，无法核验时拒绝访问。服务端只对接国内 `/api/lemo/international/exchange` 与 `/api/lemo/international/check`。网页通过 `/v1/web` 取得一次性码，直接向国内 `/api/lemo/international/web` 换取与本站会话同寿命的短期凭证。国内业务服务通过 `/identity` 验明身份。社区会话版本变化时重新换票。
- 下线时先禁用国内签发和验票。待在途请求结束，停止服务并备份完整数据卷（含 WAL）。

## 调用与处置

### 国际站图文收稿（隔离验收，未上线）

- 网页通过 `src/lib/edition/publications.ts` 对接同源 `POST /v1/publications`。只传浏览器自动编码的 FormData。单一 `metadata` 字段放 JSON（≤16 KiB），按顺序追加 `photo`（最多 9 张，每张 ≤5 MiB）。只有本路径的网关上限为 46 MiB，其他社区接口维持原限制。带图请求的客户端时限及图文服务接收上限均为 120 秒，纯文字客户端仍限 15 秒。每进程最多同时处理两单图文，直到二次验票和写库结束。禁止缓存或记录表单。原展柜和官方模型走既有路径。
- `draft` 保存文字草稿。`submit` 同时提交来源声明、内容、原图和从零起算的封面序号；无照片时序号为空。作者由原有社区会话核验，文件上传完成后再次核验。只将会话凭据交回原站核验。`list`、`inspect` 仅返回本人的稿件元数据。`dropDraft` 只清草稿，`delete` 仅清本人的稿件及附图。旧站稿件只读，不能按同名编号修改。
- 复用原页面、封面选择、单图压缩和提交编号。图文一次事务提交，失败保留表单；相同重试返回原回执，不重复存图。稿件不进入本机公开缓存或国内补传队列。每账号暂存上限 100 份、图片 256 MiB。数据库中 `publication_inbox` 与 `publication_files` 是独立私有暂存表，首次打开社区库时在事务中补齐，不接入公开列表或旧论坛审核接口。
- 作者在「我的笔记」或「草稿箱」按需读取待审预览。列表不带图片，`preview` 要求本人会话、稿号、更新时间及图片序号一致。原件在服务端限量解码，每进程最多同时处理两张，每图不超过 1200 万像素、边长不超过 8192。只返回最长边 640 的静态 JPEG，去除元数据，禁止缓存。读取失败不返回原件。
- 此版本仅供收稿和本人预览。开放前应接通内容审核、公开图转码、公开查询、历史稿件处置和独立文件备份。现有数据库快照容量可能小于单次投稿，必须先核对容量与恢复演练。回退保留完整数据库及 WAL，禁止回填到国内帖子集合。

- `GET /v1/feed` 返回最多 30 帖、每帖 30 条评论、本人最近 80 条私信、最多 200 个已拉黑编号及管理员最早 50 件未处理举报。首版提供有限的近期列表，不提供全量历史导出。
- `POST /v1/posts`、`/v1/comments` 先审后发。作者可用 `/v1/remove` 撤下自己的帖子或评论。管理员在 `/v1/moderate` 发布或隐藏，已隐藏的记录无法再次放行。
- 审核放行时，先确认管理员身份，再取待审记录的作者社区号回国内核对。作者已撤回授权、账号不再符合条件、状态不明或核对期间内容被撤下时均拒绝放行。审核原文不会随核对请求传回。
- `/v1/discussion`、`/v1/reply`、`/v1/engagement`、`/v1/reactions` 处理原站公开对象上的新讨论及互动。国内核验原对象、留言开关和旧楼可见性。撤回授权或下架后会影响后续展示和放行。
- `/v1/mail` 按对话和游标返回私信，`/v1/mail/read` 和 `/v1/mail/hide` 处理已读和本人隐藏。历史私信单独从国内读取，不导入社区库。
- `POST /v1/messages` 仅限已开通账号之间。发送前在验票请求中附加收件人社区号，签发端必须明确允许。正文不发送给签发端。`/v1/block` 双向停发并保留历史消息。仅收件人可在 `/v1/report` 举报收到的消息，管理员只可查看该举报涉及的一条原文，可将其隐藏并结案。
- 签发端返回 `paused: true` 时禁止发帖、评论、发送私信和审核放行。只读、举报、拉黑、作者撤回、处置下架和举报办结仍可用。
- 单实例内存按社区号每自然分钟限 20 次普通写、120 次读和 100 次审核。陌生人单向私信每小时最多 3 条。切勿用多个实例并发共享同一数据库。

### 图文私有原件副本（可选，默认关闭）

- SQLite 是主存储。审核、授权指纹和恢复核对仍使用本地完整原件。R2 保存新稿的私有副本，不能单独恢复数据库，也不替代独立快照。旧图沿用本地读取，不自动上传。此配置不会打开图文展示或改变国内业务。
- 仅在独立国际服务及其本地审核进程显式设置 `LEMO_PUBLICATION_R2_CONFIG`，值为只读挂载的绝对路径。文件为最多 4096 字节的 UTF-8 JSON 对象，含 `accountId`、`bucket`、`accessKeyId` 和 `secretAccessKey`，可选整数 `timeoutMs` 为 1–120000，默认 15000。仅给国际专用私有桶的对象读写和删除权限。不要使用公共域名、共享桶、国内凭据、数据库目录或仓库内文件。账户及桶首次启用后与库绑定，移除或换错配置拒绝启动。轮换同一桶的凭据不改变绑定。
- 只向固定的 R2 HTTPS 端点传输，使用镜像内 curl 的 SigV4 和子进程专用凭据。对象名仅含 `private/intl-photo/` 和随机值。先验票、校验投稿及配额，再条件写，超时等写入异常最多补一次条件写。逐张回读检查长度、SHA-256 和原始内容，重新验票后才在事务中收稿。失败时保留原稿，客户端可用原编号重试。上传总时限 120 秒，预览 15 秒，断线或超时中止对象请求。撤稿同步作废同一账号同一编号的在途上传。单实例从首次验票前跟踪请求，表单尚未读完时只保留撤回稿号的摘要，每请求至多 64 个，溢出拒绝旧写入，请求结束即释放。进入对象传输后由库内登记继续拦截。
- 作者和获准读者只能经原预览或图文接口取去除元数据的缩略图。已登记副本读取异常或与主库不符时拒绝出图。撤稿时立即断开读取并登记删除，未完成收稿的临时对象保留一小时。服务每分钟最多清理 20 个到期对象，失败延后五分钟重试，重启继续。运维需检查 `publication_cleanup` 到期积压。只允许一份活动库运行清理，禁止用旧快照连接在用桶演练。
- 可运行 `node international/archive/publication-runtime.mjs check` 离线检查配置和既有库的桶绑定，不发起网络请求。只配置 R2 时，输出 `bound` 表示已匹配，`unbound` 表示尚未绑定。此检查不能验证桶权限或远程对象可用性。
- 启用前离线备份并验证恢复。回退须保留社区库、授权库、对象副本及删除队列，先停止写入和清理，核对副本完整性与撤权记录。不要直接切回不识别副本的旧服务。合成测试用 `node --test tests/international/object-storage.test.mjs tests/international/publication-storage.test.mjs tests/international/publications.test.mjs`，不会连接真实桶。

### 图文私有审核队列（仅限离线契约测试）

- 社区库打开时增加 `publication_reviews` 表。未领取的私有待审稿按作者、提交时间和稿件编号排序。草稿不参与。撤稿会级联清除任务，旧审核票据不可用于同号重投。
- 仅限进程内调用 `store.publicationReview(actor, request)`。调用方须在每一步单独核验作者及开关，提供已核验的 `subject`、`eligible: true` 和 `paused: false`。不能直接使用浏览器提供的身份或从请求体提取授权。当前未连接实际签发端或定时器。
- 测试用原 `once(call, ai, report)` 与模拟审核器。每次 `claim` 只领取一稿，票据 90 秒有效。库内仅保存随机校验码的摘要。`image` 按提交顺序逐张读取私有原件，只交给进程内模拟函数。`finish` 消耗票据，只有正文和全部图片都明确返回 `none`，且复核稿件及原件指纹一致时，才记录 `clear`。
- `clear` 仅为私有检查记录，不发布稿件。风险、异常和超时留待人工核对，不自动重审。超时票据立即失效，下次同账号领取时清理。没有新增网页审核入口或外部调用。验证命令为 `node --test tests/international/publication-review.test.mjs`，禁止改为执行正式审核脚本。
- 只在没有待领取稿件时返回空值。领取时如遇损坏稿件，先提交该稿的 `error` 记录，再抛出带 `code: "REVIEW_NEXT"` 的错误。调用方应在下一次事务继续领取，不能将其视为 `idle`。每次最多检查一份原稿。
- 回退时保留社区库和 WAL，旧版本可忽略新增表。现有离线图文恢复工具只比较稿件与原件，尚未核对审核记录。启用真实处理前仍需单独验证审核记录恢复、授权核验、停用流程和费用控制。

### 图文展示授权与文字查询

- 只允许受信调用方注入已核验的 `actor = { subject, eligible: true, paused: false }` 和三个同步权限函数。展示授权和撤回仅限进程内调用。合成测试见 `tests/international/publication-visibility.test.mjs`。
- 作者调用 `store.authorizePublication(actor, { id, ticket }, authority)`。先核对本次私稿的审核票据、版本、取图记录和 `clear` 状态，再复算文字与原件指纹。仅在两份独立授权都有效时生成随机展示编号，原稿仍为私有待审。作者可用 `store.revokePublication(actor, { id, ticket })` 撤回，原票据不能重放。
- 每次授权和读取都核验 `authority.author(owner)` 返回的作者资格、`authority.review(binding)` 的可信审核结论和 `authority.publication(binding)` 的明确发布授权。两份证据分别包含 `trusted: true` 和 `allowed: true`，均须来自独立可信记录，逐项匹配 `{ owner, id, ticket, fingerprint }`。不能用查询入参、模拟返回值或单个审核状态生成正式授权。回调仅用于查询已核验的本地记录，不得执行网络请求或写库。
- `store.queryPublications(actor, query, authority)` 先排除无权查看和双向屏蔽的作者，再计算总数和分页。页码从 1 到 1000000，每页 1 到 50 条。返回 `{ items, totalItems, page, perPage }`，每条只含 `id, status, title, excerpt, tags, kitId, publishedAt`。展示编号格式为 `pub_` 加 32 位小写十六进制。时间为毫秒。查询不读取原图。
- `kind: "search"` 接受 `keyword` 和 `groups`，由上游准备最多 16 组、合计 64 个词，关键词和单词各限 128 个 UTF-16 单位。组内任选、组间全部匹配。按标题全等、标题前缀、全部组命中标题、其余结果依次排列。`kind: "kit"` 取 `kitIds` 并集，最多 100 项，每项最长 180，`tutorial` 为布尔值或 null。两种查询都带 `page, perPage`，同层按展示时间降序和编号升序排列。
- 新增 `publication_grants` 表及失效触发器。改稿、变更原件或审核记录会使授权失效，撤稿级联清理。回退保留完整库及 WAL，旧版忽略展示授权。现有恢复工具未比较该表，正式启用前需复核独立授权来源、恢复与撤回流程、查询容量及隐私边界。

### 运行配置与离线验收

默认编排不传 `LEMO_PUBLICATION_CONFIG`。只有受信操作方显式注入配置，`start.mjs` 才会装配本地证据查询。不会自动领取任务、调用审核服务、对外签发或新增 HTTP 写入口。下列步骤限隔离环境，不能替代真实授权、发版审批或恢复核验。

配置放在仓库和构建上下文之外，使用只读、最多 16 KiB 的 UTF-8 JSON 文件。文件和数据库路径都按服务进程所在环境填写。下列占位符不能通过校验。

```json
{
  "mode": "read",
  "evidencePath": "/data/proof/evidence.sqlite",
  "keys": {
    "author": "<作者资格公钥>",
    "review": "<审核证据公钥>",
    "publication": "<展示许可公钥>",
    "receipt": "<审核服务回执公钥>"
  }
}
```

- `mode` 仅接受 `read` 或 `discussion`。前者只装配图文读取，后者同时开启既有讨论及关联互动能力。两者均要求四把独立 Ed25519 公钥，格式为 44 字节 SPKI DER 的标准 Base64。禁止填入私钥、证书、密钥路径或签发凭据。显式空配置、字段缺失、多余字段、角色复用公钥、数据库不可用或混库时拒绝启动。
- `DB_PATH` 指向已由当前版本初始化、包含审核来源表的独立社区库。授权库使用另一文件。仅首次为全新隔离环境执行 `node international/archive/publication-runtime.mjs init`，独占创建新文件，不覆盖已有库。普通启动和 `check` 都要求授权库已存在。遗失授权库时必须恢复并核对撤权历史，禁止用空库顶替。
- 运行 `node international/archive/publication-runtime.mjs check` 检查装配，不监听端口。成功仅输出模式，不能证明已有有效许可。每次展示仍须重新检查签名、时限、绑定和双向屏蔽，审核票据还必须由配置的服务公钥对应的可信流程领取并完成。普通模拟任务即使另有单签记录也不可展示。
- `node international/archive/publication-runtime.mjs receive` 从标准输入一次读取一个最多 16 KiB 的 UTF-8 JSON 对象，不把凭据放在命令行。普通证据使用 `{record,signature}`，只允许作者资格、展示许可及三类撤权。签名均为 64 字节的标准 Base64。有效重放返回 `accepted: false`。审核通过只能使用 `{nonce,envelope}`，其中 `envelope` 是下节双签回执，两个签名字段同样使用标准 Base64。错误以非零状态退出，命令不输出原文、凭据、签名或异常详情。
- 受信本地适配器通过 `openPublicationIntake(process.env)` 打开，结束时在 `finally` 调用 `close()`。收到作者资格后，`claim(owner)` 返回下一份任务及绑定信息或空值，`image(owner,ticket,nonce,index)` 按序读取图片。原件、文字及领取凭据只允许在受信环境处理，禁止写入日志。用 `receive(input)` 或上述命令提交已经落地的回执。审核成功后仍须独立展示许可，受信方确认作者发布请求后才调用 `authorize(owner,id,ticket)`。上述进程内方法不面向浏览器。
- 离线验收执行 `node --test tests/international/publication-runtime.test.mjs`，只用合成稿件、临时库和内存测试密钥。停用时移除配置变量并重启，保留社区库、授权库及其日志文件。公钥轮换、备份恢复和撤权时效仍须独立核验。

### 自动审核回执与独立证据

- 仅供内部离线适配。通过 `communityStore(path, { reviewEvidence: { receiptKey, lookup, evidence } })` 注入服务公钥、已落地回执的同步查询和独立的 `openPublicationAuthority` 实例。查询在社区写事务中执行，只接收票号，不联网。运行配置只向网站提供查询函数，回执由独立离线进程接收。
- 领取时记录 Ed25519 服务公钥指纹。普通队列与可信队列不能互相接管，换钥后旧任务须核查。原有模拟 `once` 的全量 none 或历史 clear 均不能单独生成证据。
- 外部服务提供 `{ report, record, receiptSignature, evidenceSignature }`。第一份签名覆盖 `receiptPayload(report, record)`，第二份由审核角色独立签署 `evidencePayload(record)`。运行模块不持有私钥。report 必须明确 service、pass、无错误，绑定本次 nonce 的 SHA-256 和领取时限，并按正文、原图顺序逐项给出 SHA-256 和 none。record 必须是本次领取期间签发的有效 review/clear，绑定作者、私稿编号、票号和稿件指纹。
- 只有完整取图、逐项通过、复核当前稿件、验签和证据库回读均成功，队列才能记为 clear。社区与证据分库提交，意外中断可能留下孤立证据，需核查两库。展示仍须当前有效的审核记录、独立作者资格及发布许可。撤回重投不可沿用旧票。
- 用 `node --test tests/international/publication-review-evidence.test.mjs` 做合成联验。真实服务接入、签发方和密钥管理尚未启用。

### 独立授权证据

在独立授权库中用 `openPublicationAuthority(path, trustedKeys)` 创建适配器。三个来源分别提供 `author`、`review`、`publication` 的 Ed25519 公钥对象，禁止角色共用密钥。服务只接收返回值中的 `authority` 作为 `publicationAuthority`。后台导入方保留 `accept(record, signature)` 和 `close()`，无 HTTP 写入口。服务不持有签发私钥，也不会根据私稿或模拟审核记录签发授权。

- 外部签发方对 `evidencePayload(record)` 生成的版本化字节签名。导入时传入 64 字节的分离签名。记录仅含 `kind, owner, sequence, issuedAt, expiresAt, decision`。审核和展示授权还须包含同一次收稿的 `id, ticket, fingerprint`。时间按毫秒，序号为正整数。不能附加原文、照片或账号资料。
- 三类肯定决定依次为 `eligible`、`clear`、`allow`，到期即不可读。撤权使用 `revoke` 和空值 `expiresAt: null`。作者资格按作者排序，审核和展示授权分别按票据排序。拒绝旧序号、同序号冲突、时间倒退和绑定变更。完全相同的有效重试不重复写入。作者资格可由更高序号恢复，审核或展示撤权后必须重新投稿换票。
- 查询只读取本地证据并再次验签，不沿用旧的肯定结果。授权库读取失败、缺少证据或签名不符均不展示。回退时停止注入适配器并保留独立授权库。不能用社区库或仅恢复原件替代授权记录。
- 本阶段只有临时密钥和合成数据。启用前仍需确认真实签发方、公钥分发和轮换、可信时钟、撤权事件交付时限、授权库备份与恢复。签名不能证明整个数据库未被回滚，恢复后核对三方最新序号及撤权记录之前应保持关闭。验证命令为 `node --test tests/international/publication-authority.test.mjs`。

### 图文只读接口（默认关闭）

未配置时 `start.mjs` 不传权限源，三个接口均返回 404，`/v1/session` 不增加字段。配置有效时向 `createCommunityServer` 注入 `publicationAuthority`，提供上节三项独立核验函数。此时会话响应带 `publicationRead: true`。浏览器不能通过环境参数、请求字段或账号角色启用读取。

仅接受同源 JSON POST，请求体不超过 16384 字节。三个接口共用现有每账号每分钟 120 次的读取额度，响应禁止缓存。请求必须附带社区 Cookie、`X-Lemo-Subject` 和 `X-Lemo-Revision`，后两项取自当前标签页同一次会话响应。旧版本配新 Cookie 返回 401。客户端须在请求期间保留原会话版本并在换号或换票后丢弃旧响应。

新图文接口要求签发端在每次验票时明确返回 `paused: false`，暂停时拒绝，缺少状态时返回 503。此要求不改变旧会话接口的兼容规则。

| 路径 | 请求 | 返回 |
| --- | --- | --- |
| `/v1/publication-query` | `{ query }` | 上节标准文字分页 |
| `/v1/publication-detail` | `{ id }` | `{ item, images, coverIndex }`，仅七字段文字卡片、图片数和封面下标，无图时下标为 null |
| `/v1/publication-image` | `{ id, slot }` | `{ id, slot, jpeg }`，从零计数，仅静态 JPEG 的 Base64 数据 |

详情与读图只接受展示编号。复用本人预览的输入、并发和尺寸限制，解码失败不返回原件。转码后再次验票，并核对可见性和当次授权。单进程内同账号重新换票时，保守中止该账号正在进行的读取，其他设备的在途请求也可能需要重试。该措施不能替代签发端的会话撤销。验证命令为 `node --test tests/international/publication-read.test.mjs`，使用本地模拟签发端与合成图片。未接入正式授权源或线上页面。

### 国际图文评论（默认关闭）

创建服务时须同时注入独立 `publicationAuthority` 并显式传 `publicationDiscussion: true`，会话才返回同名能力。默认编排未设置，运行配置仅在 `discussion` 模式传入此选项。请求沿用图文同源 POST、16 KiB 上限、账号与会话版本头，每次只向原站验票。图文授权、屏蔽和评论在国际库事务中检查。

- `/v1/publication-discussion` 收 `{id,page,perPage}`，只接受公开号，每页 1–50 条。双向屏蔽过滤后倒序分页，返回 `{items,totalItems}`。待审仅本人或管理可见。
- `/v1/publication-reply` 收 `{id,body,parent,replyTo}`，返回 `{id}` 数字评论编号。主楼后两项传空串，楼中楼用已公开主楼的十进制编号字符串，点名回复限同楼已公开账号。最多 500 字，共用每分钟 20 次内容写入额度。
- 内部用 `@` 前缀区分本地目标，复用国际库评论编号和待审记录。仅进程内 `moderatePublicationComment` 接收已核验的管理员、`{id,target,action}` 及独立权限源，发布时另验评论作者资格。旧待审、举报、互动和治理入口不得处理这些评论。
- 会话同时声明 `publicationInteractions: true`。以下互动复用图文讨论开关、暂停和授权检查。图文编号为 id，评论编号 comment 必须是正整数，只有批量统计可传 null。
- `/v1/publication-engagement` 收 `{id,comment}`，返回以评论编号为键的 items。null 取最近 1000 条可见公开评论，屏蔽先于截取。只返回点赞、表情计数与本人选择，不返回参与者名单。单查不可见评论返回 404。
- `/v1/publication-reaction` 收 `{id,comment,emoji}`，空串切换点赞，表情沿用原列表，返回 active。`/v1/publication-remove` 收 `{id,comment}`，仅本人可撤下待审或公开评论，主楼连同回复一起隐藏。`/v1/publication-report` 收 `{id,comment,body}`，仅可举报他人公开评论，理由 1–300 字，重复举报保留首份。三项共用内容写入限额。
- 举报仅留国际库。进程内 `publicationReports(admin,{id},authority)` 按图文读取最早 50 件未结举报，隐藏举报人。管理员可用 `moderatePublicationComment` 传 hide 下架评论，传 resolve 时 target 为举报编号。评论下架后仍可结案，整篇图文撤权后拒绝访问该队列，不能借同号重投恢复旧权限。未开放管理页面。
- 合成验证命令为 `node --test tests/international/publication-discussion.test.mjs`。

## 验证与上线边界

在仓库根目录执行 `node --test tests/international/server.test.mjs`。测试使用独立内存库、临时回环端口和模拟签发端，不读取线上配置。

论坛与私信仍仅支持文字。私信使用轮询，新讨论需刷新查看，暂不提供公开社区附件、系统推送和批量导入。展柜照片和改件上传仍走国内业务流程。公开内容依靠人工审核。撤下仅停止展示，上线前需明确留存、保全、查阅、注销与数据清理流程，并按部署地区完成相应配置和运营核对。
