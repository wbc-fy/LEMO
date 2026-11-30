# backend-lab fixtures（种子唯一真相源 = CONTRACT.md §1）
- 生成：`node fixtures/generate.mjs`（默认 seed=20261124 / users=10000 / posts=100000 / likes=300000；支持 `--seed --users --posts --likes --out`），输出 `fixtures/out/`；同参数逐字节可复现（`meta.json` 存各文件 sha256）。
- 产物：`users/posts/likes/tie-posts.jsonl` + `meta.json` + `mysql.sql`（`USE lemo_lab;` 开头、DELETE 清表、批量 INSERT，单语句 ≤1MB、UTF-8 中文原样）。
- MySQL 装载（在 `experiments/backend-lab-r2` 下执行）：`docker compose run --rm mysql-load`。等待 Java 健康检查通过后再装载，Flyway 会先创建表。装载器随后添加四个 Java 专用压测账号（100001–100004），这些账号独立于合成用户和历史种子统计。
- PB 装载（**先停 PocketBase**；直写 SQLite、不触发 hooks，点赞计数已由 posts.likes 承担）：`docker compose --profile tools run --rm pb-load`（数据在 Linux 命名卷 `pb_data`，不要用 Windows bind mount——实测 I/O 会失真 40 倍）。
- PB 压测账号（PB 在线后，幂等）：`node fixtures/pb-load-users.mjs http://127.0.0.1:18190 lab@lemo.local labadmin12345`，创建 labload01..20 并逐个实测登录（只打印 token 长度）。
- 小规模自检：`node fixtures/generate.mjs --users 50 --posts 500 --likes 1000 --out %TEMP%\lab-out`，再对 **data.db 副本** 跑 load-pocketbase；退出码 0 且计数一致即通过。
- 顺序：generate → load-pocketbase（停服）→ 启 PB → pb-load-users；重跑 load-pocketbase 会清掉 labload* 账号，需再跑一次 pb-load-users。
- tie-posts.jsonl 是 posts.jsonl 的 10 行子集（同 lastReplyTime/repliesCount/likes），装载不额外加行，避免对照组/实验组计数差。
