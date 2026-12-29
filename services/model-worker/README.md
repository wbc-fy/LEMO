# 改件加工服务

本目录保存原站改件加工实现。沿用 PocketBase 的 upload_jobs、租约、回填、孤件清理和 OSS 适配器。主进程只领取和结算任务，单件加工由原有隔离子进程执行。

- 在仓库根目录执行 `npm ci --prefix worker`。依赖和锁文件仍由 `worker/` 独立管理，`worker/codecs.mjs` 负责解析编解码依赖。
- 运行入口是 `node services/model-worker/index.mjs`。旧命令 `node worker/index.mjs`、`npm start --prefix worker` 及原有脚本均保留。两种入口都仅在直接执行时启动轮询。
- `worker/task-child.mjs` 保留原有 fork 路径，转入本目录的子进程实现。不要在 Web 请求进程中直接执行加工。
- 独立镜像从仓库根目录用 `docker build -f worker/Dockerfile .` 构建，构建上下文由相邻的专用忽略文件限定。镜像保留独立依赖、非 root 用户、临时目录和原有启动命令。
