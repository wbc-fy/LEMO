# 乐模国际版

`https://lemo67.net` 独立提供社区网页、同源 API 和 SQLite 文字存储。国内站管理身份、绑定、授权、年龄和封禁。国际站没有登录密码、国内用户表或展柜的访问接口。两站开关与回退步骤见[双版站点说明](../docs/WEB-EDITIONS.md)。

## 构建与运行

在受信任的构建机从仓库根目录执行 `npm ci` 和 `node international/build.mjs`。产物位于 `international/public/`，仅供本站服务使用。构建时复用乐模控件、样式与标志，不载入国内环境文件。构建检查阻止 Next、PocketBase 和国内业务代码进入社区网页。直接运行可在注入配置后执行 `node international/start.mjs`。

生产使用 Node.js 24。容器从仓库根目录构建，采用 [Dockerfile 专用白名单](Dockerfile.dockerignore)。可在受信任的构建机执行 `docker build -f international/Dockerfile -t lemo-international:local .`，仅交付运行镜像。运行层仅保留服务代码、建表脚本和网页产物。单实例使用独立可写持久卷，容器内由 node 用户运行。

| 配置 | 值 |
| --- | --- |
| WEB_ORIGIN | 国内网页源固定为 `https://lemo67.com` |
| LEMO_COMMUNITY_ORIGIN | 独立国际站源固定为 `https://lemo67.net` |
| LEMO_PB_ORIGIN | 国内签发源固定为 `https://api.lemo67.com` |
| LEMO_BRIDGE_SECRET | 服务端共享的 32 至 256 个字符的随机密钥，由密钥管理注入，禁止进入浏览器、镜像及日志 |
| DB_PATH | 容器默认 `/data/community.sqlite`，挂载整个 `/data` 目录。直接运行需指定独立持久路径 |
| HOST、PORT | 容器监听 `0.0.0.0:8787`，直接运行默认仅监听回环 |

[独立编排文件](compose.yml)固定两站和签发源地址。注入随机密钥后，在仓库根目录执行 `docker compose -f international/compose.yml config --quiet` 核验。不要输出包含密钥的完整解析结果。该文件默认使用本地源码构建，使用预构建镜像时将 `build` 段替换为对应的 `image`。按发版流程更新服务，勿在社区主机保存国内站的账号资料、配置或数据库。

## 入口与登录

- 仅在确认域名归属和 HTTPS 后开启国内入口。反向代理只接受 `lemo67.net`，转发到宿主机 `127.0.0.1:8787`。开放首页、`/assets/`、`POST /sso` 和 `/v1/`。保留 Origin、Cookie 和 Set-Cookie，不启用跨域 API，不缓存登录及业务响应。配置请求体上限、按来源限频、超时及连接数上限。禁止记录凭据、请求体、Cookie、原始查询参数。限制数据库、备份与代理日志访问权限。
- 国内站向 `/sso` 进行顶层表单 POST。服务端核对国内来源与一次性码，成功时设置 `__Host-lemo_community`，仅本站可用，带 Secure、HttpOnly 和 SameSite=Lax，30 分钟后失效。有效来源换票失败会清除旧会话。页面经 303 返回干净的首页或失败提示。国内密码和登录令牌不参与换票。
- 网页通过同源 `POST /v1/session` 核验身份。所有后续业务请求携带当前社区编号 `X-Lemo-Subject` 防止跨标签换号错发。服务端每次向国内复核，无法核验时拒绝访问。服务端只对接国内 `/api/lemo/international/exchange` 与 `/api/lemo/international/check`。旧的浏览器跨站兑换接口不再提供。
- 下线时先禁用国内签发和验票。待在途请求结束，停止服务并备份完整数据卷（含 WAL）。

## 调用与处置

- `GET /v1/feed` 返回最多 30 帖、每帖 30 条评论、本人最近 80 条私信、最多 200 个已拉黑编号及管理员最早 50 件未处理举报。首版提供有限的近期列表，不提供全量历史导出。
- `POST /v1/posts`、`/v1/comments` 先审后发。作者可用 `/v1/remove` 撤下自己的帖子或评论。管理员在 `/v1/moderate` 发布或隐藏，已隐藏的记录无法再次放行。
- 审核放行时，先确认管理员身份，再取待审记录的作者社区号回国内核对。作者已撤回授权、账号不再符合条件、状态不明或核对期间内容被撤下时均拒绝放行。审核原文不会随核对请求传回。
- `POST /v1/messages` 仅限已开通账号之间。发送前在验票请求中附加收件人社区号，签发端必须明确允许。正文不发送给签发端。`/v1/block` 双向停发并保留历史消息。仅收件人可在 `/v1/report` 举报收到的消息，管理员只可查看该举报涉及的一条原文，可将其隐藏并结案。
- 签发端返回 `paused: true` 时禁止发帖、评论、发送私信和审核放行。只读、举报、拉黑、作者撤回、处置下架和举报办结仍可用。
- 单实例内存按社区号每自然分钟限 20 次普通写、120 次读和 100 次审核。陌生人单向私信每小时最多 3 条。切勿用多个实例并发共享同一数据库。

## 验证与上线边界

在仓库根目录执行 `node --test tests/international/server.test.mjs`。测试使用独立内存库、临时回环端口和模拟签发端，不读取线上配置。

本版没有附件上传、跨站作品关联、推送和批量导入。公开内容依靠人工审核。撤下仅停止展示，上线前需明确留存、保全、查阅、注销与数据清理流程，并按部署地区完成相应配置和运营核对。
