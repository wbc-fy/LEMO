# backend-lab 契约（实施前先读；改动必须同步本文件）

本目录是 LEMO「Java + MySQL (+Redis)」技术验证实验，不是生产代码。两组对照：

| 组 | 栈 | 入口 |
| --- | --- | --- |
| 对照组 | 现有 PocketBase（`../../backend` 镜像，独立数据卷） | `http://127.0.0.1:18190` |
| 实验组 | Spring Boot 3 + MySQL 8.4 (+Redis 7) | `http://127.0.0.1:18185` |

固定口径：Compose 项目名 `lemo-backend-lab-r2`；数据种子 `20261124`；所有服务只绑 `127.0.0.1`；实验库与生产/本地开发库完全隔离。

## 0. 目录与所有权

```text
experiments/backend-lab/
  compose.yaml            编排（本项目负责人写）
  CONTRACT.md             本文件
  api/                    Java API（子任务 A 写）
  fixtures/               种子生成与装载（子任务 B 写）
  bench/                  k6 场景、并发正确性、快照对账（本项目负责人写）
  tools/                  PB SQLite 结构探查（已有）
  results/                原始结果（运行时生成，不入库）
  README.md               启停/装载/复跑/清理/报告索引
```

## 1. 数据集（唯一真相源 = `fixtures/out/*.jsonl`）

生成器：`fixtures/generate.mjs`，`--seed 20261124` 默认，纯确定性（禁用 `Math.random`）。产出：

### `users.jsonl`（10,000 行）

```json
{"id":1,"pbId":"u00000000000001","handle":"lab00001","name":"实验用户00001"}
```

- `id`：1..10000；`pbId`：`u` + 14 位十进制补零（PB 合法 15 位 ID）；`handle`：`lab` + 5 位补零。
- 额外 `load*` 账号不在此文件：由 `fixtures/pb-load-users.mjs` 通过 PB API 创建（20 个，`labload01..20`，密码固定 `labpass12345`，`verified=true`）。
- PB 直插时 `email=lab<id>@lab.local`、`password=""`、`tokenKey=`随机 40 位、`verified=1`、`isAdmin/isBanned=0`、`official=0`、`bannedUntil=""`。这些账号只作帖子作者，不登录。

### `posts.jsonl`（100,000 行，按 `id` 升序）

```json
{"id":1,"legacyId":"p00000000000001","authorId":1,"authorName":"实验用户00001","board":"作品展示","category":"机甲","title":"实验帖 000001","excerpt":"……","status":"published","isAd":false,"pinned":false,"essence":false,"likes":12,"repliesCount":3,"views":45,"time":"2026-01-01T00:00:00.000Z","lastReplyTime":"2026-02-01T00:00:00.000Z","tags":["机甲"]}
```

- `legacyId`：`p` + 14 位补零；`authorId` 指向 users.id；`category ∈ {"机娘","机甲","其他"}`；`tags` 数组首元素 = category（PB 分类过滤 `tags~'"category"'` 依赖它）。
- `status`：published 97% / removed 2% / draft 0.5% / pending 0.5%；`isAd` 恒 false。
- 分布：category 机娘 35% / 机甲 45% / 其他 20%；board 取 `作品展示/制作交流/模型讨论/堆积收藏/求助问答`；pinned 恰好 20 条（id 最小的一批里也放几条）；2% 为热帖（repliesCount 50..500）。
- 时间：`2025-05-01T00:00:00.000Z` 到 `2026-11-24T00:00:00.000Z`，**毫秒唯一**（决定性排序）；`lastReplyTime ≥ time`；`likes = likes.jsonl` 中该帖行数（生成后回填，保证一致）。
- 额外固定夹具（写入 `fixtures/out/tie-posts.jsonl`，10 行）：同一 `lastReplyTime` 且同一 `repliesCount/likes`，用于游标并列测试。

### `likes.jsonl`（300,000 行）

```json
{"userId":3,"postId":17,"time":"2026-03-01T00:00:00.000Z"}
```

- `(userId,postId)` 唯一；只落在 published 帖上；`time ≥ post.time`。
- 每帖 likes 计数是派生量，不单独维护：MySQL 装载直接写 `lab_posts.likes`（来自 posts.jsonl），PB 装载写 `posts.likes`；`lab_likes`/`user_interactions` 行数必须与计数一致。

### `mysql.sql`

生成器同时输出 `fixtures/out/mysql.sql`（`USE lemo_lab;` 开头，含 `DELETE FROM` 清表和批量 `INSERT`；UTF-8；单语句不超过 1MB）。装载在容器内执行，避免 Windows 管道编码损坏中文。

## 2. MySQL schema（Flyway `api/src/main/resources/db/migration/V1__init.sql` 必须逐字一致）

```sql
CREATE TABLE lab_users (
  id BIGINT NOT NULL PRIMARY KEY,
  handle VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  UNIQUE KEY uk_lab_users_handle (handle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE lab_posts (
  id BIGINT NOT NULL PRIMARY KEY,
  legacy_id CHAR(15) NOT NULL,
  author_id BIGINT NOT NULL,
  author_name VARCHAR(80) NOT NULL,
  board VARCHAR(20) NOT NULL,
  category VARCHAR(16) NOT NULL,
  title VARCHAR(120) NOT NULL,
  excerpt VARCHAR(200) NOT NULL,
  status VARCHAR(16) NOT NULL,
  is_ad TINYINT(1) NOT NULL DEFAULT 0,
  pinned TINYINT(1) NOT NULL DEFAULT 0,
  essence TINYINT(1) NOT NULL DEFAULT 0,
  likes INT NOT NULL DEFAULT 0,
  replies_count INT NOT NULL DEFAULT 0,
  views INT NOT NULL DEFAULT 0,
  time DATETIME(3) NOT NULL,
  last_reply_time DATETIME(3) NOT NULL,
  created DATETIME(3) NOT NULL,
  UNIQUE KEY uk_lab_posts_legacy (legacy_id),
  KEY idx_feed_lastreply_cat (status,is_ad,category,pinned,last_reply_time,id),
  KEY idx_feed_lastreply_all (status,is_ad,pinned,last_reply_time,id),
  KEY idx_feed_newest_cat (status,is_ad,category,pinned,time,id),
  KEY idx_feed_newest_all (status,is_ad,pinned,time,id),
  KEY idx_feed_hot_cat (status,is_ad,category,pinned,replies_count,likes,id),
  KEY idx_feed_hot_all (status,is_ad,pinned,replies_count,likes,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE lab_likes (
  user_id BIGINT NOT NULL,
  post_id BIGINT NOT NULL,
  created DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, post_id),
  KEY idx_lab_likes_post (post_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
```

Flyway 只建表；种子由 `fixtures` 装载，不在迁移里 INSERT 大数据。
`lab_posts.created` 取 `time` 派生（生成器写 `created = time`），仅供排查。

## 3. Java API 契约

基址 `http://127.0.0.1:18185`；所有响应 `Content-Type: application/json; charset=utf-8`。
错误统一 `{"error":{"code":"bad_request|not_found|unauthorized|internal","message":"中文或英文短句"}}`。

### `GET /lab/v1/health`

200 `{"status":"ok","db":"up","cache":"off"}`；DB 不可用 → 503 `{"status":"degraded","db":"down","cache":"off"}`。

### `GET /lab/v1/forum/posts`

Query：

| 参数 | 取值 | 默认 |
| --- | --- | --- |
| `category` | `""` / `机娘` / `机甲` / `其他` | `""`（不过滤） |
| `sort` | `lastReply` / `newest` / `hot` | `lastReply` |
| `limit` | 1..50 整数 | 20 |
| `cursor` | 上游返回的 `nextCursor`，空=第一页 | 空 |

非法（limit 越界/非数字、未知 sort、未知 category、坏 cursor、cursor 与 sort/category 不匹配）→ 400。

可见性（与 PB 匿名口径一致）：`status='published' AND is_ad=0`。

排序：`pinned DESC, <sortKey1> DESC, <sortKey2> DESC, id DESC`，其中
`lastReply → last_reply_time, id`；`newest → time, id`；`hot → replies_count, likes`。

响应：

```json
{"items":[{"id":"p00000000000001","title":"实验帖 000001","excerpt":"……","authorId":1,"authorName":"实验用户00001","board":"作品展示","category":"机甲","likes":12,"repliesCount":3,"views":45,"time":"2026-01-01T00:00:00.000Z","lastReplyTime":"2026-02-01T00:00:00.000Z","pinned":false,"essence":false,"tags":["机甲"]}],"nextCursor":null}
```

- 首页 `limit=20`，`nextCursor` = base64url(JSON `{"v":1,"s":"lastReply","c":"","p":0,"k1":"2026-..","k2":0,"id":123}`)，仅在还有下一页时返回。
- 游标必须绑定 sort/category；跨条件复用 → 400。
- 末页 `nextCursor:null`；空结果 `items:[]`。
- 时间统一输出 UTC ISO（`2026-01-01T00:00:00.000Z`）。

### `PUT /lab/v1/forum/posts/{legacyId}/like`

Header：`X-Lab-User: <users.id 数字>`（缺失 → 401）。
Body：`{"liked":true|false}`（缺失/非布尔 → 400）。
帖不存在或不可见 → 404。

语义（同一事务）：

- `liked=true`：`INSERT IGNORE lab_likes(user_id,post_id,created)`；仅当影响行数=1 时 `UPDATE lab_posts SET likes=likes+1 WHERE id=?`。
- `liked=false`：`DELETE FROM lab_likes WHERE user_id=? AND post_id=?`；仅当删除行数=1 时 `UPDATE lab_posts SET likes=GREATEST(likes-1,0) WHERE id=?`。
- 返回 `{"liked":true,"likeCount":13}`（`likeCount` 为提交后的权威值，事务内读）。
- 幂等：重复 liked=true 不再加；重复 false 不再减。并发 40 次 true → 关系 1 条、计数 +1；40 次 false → 0 条、计数归位。

### `POST /lab/v1/admin/posts/{legacyId}/unpublish`（实验专用）

Header `X-Lab-Admin: lab`（缺失 401）。将 `status` 置 `removed` 并 `INCR lab:forum:version`；返回 `{"ok":true}`。仅用于 Redis 失效演练。

## 4. Redis 缓存契约

- 默认关闭：`LAB_CACHE_ENABLED=false`，API 不连接 Redis 也能启动。
- 开启：`LAB_CACHE_ENABLED=true`，`LAB_REDIS_HOST=redis`、`LAB_REDIS_PORT=6379`。
- 只缓存**第一页**（无 cursor），键 `lab:forum:v{version}:{category|all}:{sort}:{limit}`；TTL 15–25s（15 + 0..10 随机），值 = 完整响应 JSON。
- `version` 读 `lab:forum:version`（缺失=0）；下架接口 `INCR` 后在下一个请求立即换键（旧键自然过期）。
- 故障：连接/命令超时 200ms，异常记日志并回源 DB，不得 5xx。
- 约定最大陈旧窗口：**有版本递增时 ≤ 1 个请求**；无版本递增（仅 TTL）≤ 25s。报告必须写明实测。

## 5. Compose 服务与端口

| 服务 | 镜像/构建 | 宿主机 | 资源上限 | 说明 |
| --- | --- | --- | --- | --- |
| `mysql` | mysql:8.4 | 127.0.0.1:13406 | 1 CPU / 1024m | 库 `lemo_lab`，用户 `lab`/`lab` |
| `redis` | redis:7-alpine | 127.0.0.1:16479 | 0.25 CPU / 128m | profile `redis` |
| `api` | `./api` | 127.0.0.1:18185 | 1 CPU / 704m | 约 2C2G 实验组总预算 |
| `pocketbase` | `../../backend` | 127.0.0.1:18190 | 2 CPU / 1536m | 数据 bind mount `./.data/pb_data` |
| `fixtures` | node:24-alpine | — | — | profile `tools`，只跑装载 |

## 6. 验收命令（本项目负责人执行，子任务只保证可编译/可生成）

```powershell
docker compose -f experiments/backend-lab/compose.yaml config -q
cd experiments/backend-lab
node fixtures/generate.mjs --seed 20261124
node bench/snapshot.mjs --backend pb --pages 20 --out results/pb-snapshot.json
node bench/snapshot.mjs --backend java --pages 20 --out results/java-snapshot.json
node bench/like-concurrency.mjs --backend java
node bench/like-concurrency.mjs --backend pb
```

## 7. 禁止事项

- 不碰生产/本地开发库、不写 `.env`、不使用真实 OSS/SMTP 凭据。
- 不提交 `results/`、`.data/`、`fixtures/out/`（由 `.gitignore` 局部规则排除）。
- 不修改仓库现有 `backend/`、`src/`、`docker-compose.yml`；实验只新增本目录。

## 8. 实施记录（2026-11-28，随实验追加）

1. **PB 数据卷**：最初用 `./.data/pb_data` bind mount，Windows/Docker Desktop 下 20 页快照耗时 114 秒；改 Linux 命名卷 `pb_data` 后 2.4 秒（差约 47×）。实验一律用命名卷，装载走 `pb-load` 容器。
2. **点赞死锁重试**：同用户「赞/取消」交错 40 并发时，InnoDB 在唯一键上死锁（1213），初版 6/40 返回 500。`LikeService` 改为显式 `TransactionTemplate` + 最多 3 次退避重试（10/20ms），复跑 0 错误。
3. **PB 调优对照（只定位，不改仓库迁移）**：`isAd != true` 不是等值约束，SQLite 无法按 `(status, isAd, pinned, lastReplyTime)` 索引顺序扫描，每请求全表排序 ≈140MB 匿名内存；10 并发即 1.37GiB/1.5GiB，rate=10 时 OOM。补 `(status, pinned DESC, lastReplyTime DESC, id DESC)` 并把 filter 换成等价的 `status='published'`（种子 `isAd` 全 false）后，10 并发内存降到 340MiB、p50 54ms；再关 `skipTotal` 后 p50 6ms。该调优需要改查询 + 新迁移，不是零成本。
4. **3 Mbps edge**：`bench/edge` 用 `tc tbf rate 3mbit` 给响应出口整形，`socat` 转发到 `api:8080` / `pocketbase:8090`；k6 经 `edge:8080|8090` 发压。
5. **口径**：PB 列表复刻现有 app 的「列表 + 作者批查」两请求；Java 单请求且不返回 `totalItems`（cursor 模型）——报告单列该契约差异。

