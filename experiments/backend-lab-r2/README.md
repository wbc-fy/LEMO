# LEMO 备选后端（Java + MySQL + Redis）

可独立启动的本地实验框架。Java 21 / Spring Boot 3 提供论坛列表、游标分页、幂等点赞与健康检查，MySQL 8.4 使用 Flyway 管理实验表，Redis 7 提供可选列表缓存。现有主站由 Next.js 和 PocketBase 提供服务。

实验账号与写入凭据仅用于回环环境。若将来接入真实流量，需要另行完成鉴权与权限对账、生产数据同步、灰度回滚和目标机器容量验证。

| 目录 | 用途 |
| --- | --- |
| [compose.yaml](compose.yaml) | 独立实验项目、数据库和按需启动的测试组件 |
| [api/](api/) | Spring Boot API、Flyway 迁移和 Java 单测 |
| [fixtures/](fixtures/) | 生成和装载可重复的合成数据 |
| [bench/](bench/) | 接口、并发、缓存、快照和 k6 压测 |
| [CONTRACT.md](CONTRACT.md) | 接口、数据和缓存契约 |

## 从干净检出启动

使用 Docker Desktop 的 Linux 引擎及 Node.js 24。Java 和 Maven 由 Docker 构建镜像提供。实验项目名为 lemo-backend-lab-r2，API 绑定 127.0.0.1:18185，MySQL 绑定 13406，可选 Redis 绑定 16479。PocketBase 对照组使用 18190，带宽整形服务使用 18186/18187。以上宿主端口均绑定回环地址。

~~~powershell
cd experiments/backend-lab-r2
$env:LAB_CACHE_ENABLED = "false"
docker compose up -d --build mysql api
curl.exe --fail http://127.0.0.1:18185/lab/v1/health
~~~

等健康检查返回 status=ok 后再执行以下命令。Flyway 已建表，装载器会重新写入实验数据。默认生成 10 万帖、1 万用户和 30 万点赞。

~~~powershell
node fixtures/generate.mjs
docker compose run --rm mysql-load
curl.exe --fail "http://127.0.0.1:18185/lab/v1/forum/posts?limit=2"
node bench/api-contract.mjs
node bench/like-concurrency.mjs --backend java
~~~

## Redis 对照

~~~powershell
docker compose --profile redis up -d redis
$env:LAB_CACHE_ENABLED = "true"
docker compose up -d api
curl.exe --fail http://127.0.0.1:18185/lab/v1/health
~~~

健康检查返回 cache=on 后可运行 `node bench/redis-experiment.mjs`。该脚本会清空实验 Redis、操作实验帖子并暂时停止实验 Redis。恢复无缓存模式时，将 LAB_CACHE_ENABLED 设回 false 后执行 `docker compose up -d api`。

## PocketBase 对照与复跑

沿用上面生成的种子。在实验 PocketBase 健康检查就绪后停止该实例，再写入其专用命名卷。

~~~powershell
docker compose up -d --build pocketbase
curl.exe --fail http://127.0.0.1:18190/api/health
docker compose stop pocketbase
docker compose run --rm pb-load
docker compose start pocketbase
~~~

实验 PocketBase 重启后，创建本地压测账号、跑快照对账。给每种负载指定独立的结果目录。PB 容量测试显式传独立账号模式，压测 VU 上限与账号数对应。

~~~powershell
node fixtures/pb-load-users.mjs http://127.0.0.1:18190 lab@lemo.local labadmin12345
node bench/verify-snapshots.mjs
node bench/like-concurrency.mjs --backend pb
node --test tests/r2/*.test.mjs
node bench/run-matrix.mjs --backend java --rates 5,10,20,40 --round-dir results/java-direct
node bench/run-matrix.mjs --backend pb --identity-mode unique --rates 5,10 --round-dir results/pb-direct
docker compose --profile edge up -d edge
node bench/run-matrix.mjs --backend java --edge --rates 5,10 --round-dir results/java-edge
node bench/run-matrix.mjs --backend pb --identity-mode unique --edge --rates 5,10 --round-dir results/pb-edge
~~~

关键档位使用 --repeats 3。3 Mbps 实验由 edge 提供，默认 netem，也可对照 tbf。容器资源上限、数据库负载和整机预算是不同口径。在实验 PocketBase 停服后可用 tools/pb-add-indexes.mjs 给专用卷补索引，再用 --pb-ad-eq 验证等值广告过滤。

## 结果与收尾

[后端对照和失败归因](docs/report.md)包含原始归档文件名及校验值。[论坛字段投影](docs/projection-report.md)记录字段缩减和页面验收。新结果输出到 results/。

~~~powershell
docker compose --profile edge --profile redis down
Remove-Item Env:LAB_CACHE_ENABLED -ErrorAction SilentlyContinue
~~~

停止后保留实验数据卷，结果文件和生成的数据留在本地。
