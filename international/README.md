# 乐模国际版部署

`https://lemo67.net` 独立部署完整 Next.js 网站和同源社区服务。网页复用原站所有路由、导航和控件，使用国内账号、资料库、展柜和投稿服务。社区服务独立保存新论坛、评论、私信及其治理记录。开关、存量数据和回退见[双版站点说明](../docs/WEB-EDITIONS.md)。

## 构建与运行

- 从仓库根目录按[独立编排](compose.yml)构建两个镜像。网页使用根 Dockerfile，构建时设 `NEXT_PUBLIC_LEMO_EDITION=international`。复用国内公开的 `NEXT_PUBLIC_ASSETS_BASE`、`NEXT_PUBLIC_PHOTO_CDN`、`NEXT_PUBLIC_PHOTO_UPLOAD` 和运营方展示配置。核验部署域名的 CORS、图片防盗链和模型直传。不要复制国内环境文件、签名密钥、账号库和业务卷。
- [社区服务镜像](Dockerfile)使用 Node.js 24，仅打包服务和建表脚本。单实例使用独立持久卷，容器内由 node 用户运行。单独调试服务可在注入配置后执行 `node international/start.mjs`，根路径不提供页面。
- 在独立环境注入密钥后执行 `docker compose -f international/compose.yml config --quiet`，不输出解析后的完整配置。按发版流程发布两个镜像，预构建时将两处 build 替换为对应的 image。不要把密钥传入前端或构建参数。

| 配置 | 值 |
| --- | --- |
| WEB_ORIGIN | 国内网页源固定为 `https://lemo67.com` |
| LEMO_COMMUNITY_ORIGIN | 独立国际站源固定为 `https://lemo67.net` |
| LEMO_PB_ORIGIN | 国内签发源固定为 `https://api.lemo67.com` |
| LEMO_BRIDGE_SECRET | 服务端共享的 32 至 256 个字符的随机密钥，由密钥管理注入，禁止进入浏览器、镜像及日志 |
| DB_PATH | 容器默认 `/data/community.sqlite`，挂载整个 `/data` 目录。直接运行需指定独立持久路径 |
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

- `GET /v1/feed` 返回最多 30 帖、每帖 30 条评论、本人最近 80 条私信、最多 200 个已拉黑编号及管理员最早 50 件未处理举报。首版提供有限的近期列表，不提供全量历史导出。
- `POST /v1/posts`、`/v1/comments` 先审后发。作者可用 `/v1/remove` 撤下自己的帖子或评论。管理员在 `/v1/moderate` 发布或隐藏，已隐藏的记录无法再次放行。
- 审核放行时，先确认管理员身份，再取待审记录的作者社区号回国内核对。作者已撤回授权、账号不再符合条件、状态不明或核对期间内容被撤下时均拒绝放行。审核原文不会随核对请求传回。
- `/v1/discussion`、`/v1/reply`、`/v1/engagement`、`/v1/reactions` 处理原站公开对象上的新讨论及互动。国内核验原对象、留言开关和旧楼可见性。撤回授权或下架后会影响后续展示和放行。
- `/v1/mail` 按对话和游标返回私信，`/v1/mail/read` 和 `/v1/mail/hide` 处理已读和本人隐藏。历史私信单独从国内读取，不导入社区库。
- `POST /v1/messages` 仅限已开通账号之间。发送前在验票请求中附加收件人社区号，签发端必须明确允许。正文不发送给签发端。`/v1/block` 双向停发并保留历史消息。仅收件人可在 `/v1/report` 举报收到的消息，管理员只可查看该举报涉及的一条原文，可将其隐藏并结案。
- 签发端返回 `paused: true` 时禁止发帖、评论、发送私信和审核放行。只读、举报、拉黑、作者撤回、处置下架和举报办结仍可用。
- 单实例内存按社区号每自然分钟限 20 次普通写、120 次读和 100 次审核。陌生人单向私信每小时最多 3 条。切勿用多个实例并发共享同一数据库。

## 验证与上线边界

在仓库根目录执行 `node --test tests/international/server.test.mjs`。测试使用独立内存库、临时回环端口和模拟签发端，不读取线上配置。

社区新内容仅支持文字。私信使用轮询，新讨论需刷新查看，暂不提供社区附件、系统推送和批量导入。原站照片和改件上传仍走国内业务流程。公开内容依靠人工审核。撤下仅停止展示，上线前需明确留存、保全、查阅、注销与数据清理流程，并按部署地区完成相应配置和运营核对。
