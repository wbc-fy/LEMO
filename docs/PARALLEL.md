# 多 Agent 并行分发协议（主编排模式）

> 缘起（2026-10-21）：用户提出「给大方案 → 主对话解析分发给多个子对话并行做 → 冲突交主对话裁决」的工作模式。本文是该模式在 LEMO 的落地协议。
> 核心结论：**成败不在"分"，在切分边界——按"文件所有权"切，不按"任务"切。**

通常的 Fork、独立工作树和 PR 提交步骤见[协作流程](CONTRIBUTING.md)。代码归属见[模块地图](MODULES.md)。本文用于多智能体的集成分工。

## §一 适用判定（先过门槛再动手）

**值得并行**，需同时满足：
- ≥2 个任务，且各自**可写文件集不相交**（见 §二 安全边界）
- 每个任务有半天以上工作量（分发 prompt 编写 + 合并复核有固定成本，小任务会被吃掉收益）
- 接口形状能在分发前定死（字段名/函数签名/返回结构），或任务间根本无接口

**不要并行**：
- 任务间强耦合（前端 schema 等后端钩子定形状）→ 先串行定契约再说
- 探索性调试（还不知道问题在哪）→ 单对话做
- 单页/单 hook 级小改动（如批次10 /me/edit 体量）→ 主对话直接做更快

## §二 LEMO 四大反并行结构（切分前必读）

1. **§四 11 站 checklist 是纵贯线**：加一个字段串 types → config → schemas → formSchemas → hook → UI → mock → api → 迁移 → CHANGELOG，全是共享文件。两个 agent 各加一个字段 = 每个文件都撞。→ **加字段类任务永远归主干（阶段1）串行做，不拆给分支 agent。**
2. **pb_hooks 铁律「同(事件,集合tag)全局仅一个注册」**：两个 agent 都往 `moderation.pb.js`/`guard.pb.js` 塞逻辑，文本能合并、语义上静默丢一个，git 不报错，最难查。→ **backend/pb_hooks 同一文件只允许一个 agent 持有；钩子扩职归主干。**
3. **红线1 `.next` 互污 + 端口独占**：并行 `npm run build`、或一个 dev 一个 build → chunk 404 假死。:3000/:8090/:9334 均独占资源；backend agent 不能并行 serve 同一个 `pb_data`。→ **build/CDP/serve 全部归主对话收口阶段，agent 只许跑 `npx tsc --noEmit` 与 `npm test`（均无副作用）。**
4. **LESSONS.md / CHANGELOG.md 是单活文档**：并行追加必冲突。→ **两文档只由主对话写**；agent 把踩坑写进汇报，主对话统一落笔。

**安全切分边界（实证天然不相交）**：
- `backend/`（迁移、pb_hooks、探针脚本） ↔ 前端（`src/app/`、`src/components/`、`src/lib/`、`src/hooks/`）
- 前端内部：不同页面/组件目录可切，但**共享的 lib/api/hook/schemas/config 归主干**
- 纯调研类（Explore agent 只读）与写代码类可自由并行，只读永远安全

## §三 三段式协议

### 阶段0 · 主对话解析（收到大方案后，不急着分发）

产出一份**分工契约**，每个 agent 一条，五要素缺一不可：

| 要素 | 内容 |
|---|---|
| 可写文件白名单 | 明确到路径；**白名单外一律只读** |
| 接口约定 | 依赖/提供的函数签名、字段名、返回形状（防"局部合理、全局不一致"） |
| 红线摘要 | 禁 z.preprocess（红线3）· 迁移唯一真相源（红线4/5）· hooks 四铁律（红线5）· 中文注释 · 不 commit |
| 验证边界 | 只许 `npx tsc --noEmit` 与 `npm test`；禁 build/dev/serve/CDP（§二.3） |
| 汇报格式 | 改了哪些文件 + 做了哪些决策 + 踩了什么坑 + 需要别人配合什么 |

同时主对话完成**主干识别**：哪些文件是多个分支共同依赖的"根"（types/schemas/config/迁移/pb_hooks），列出来归阶段1。

### 阶段1 · 主干先行（串行，主对话或单个 agent）

迁移、types.ts、schemas.ts、formSchemas.ts、config、pb_hooks 扩职——全部先做完定稿。分支 agent 只**消费**主干，不改主干。主干完成后把最终的字段名/签名回填进各分支契约（契约里先写草案也行，但阶段2 分发前必须以主干定稿为准）。

### 阶段2 · 并行分发（一条消息多个 Agent 调用 = 真并行）

铁规则（写进每个 agent 的 prompt）：
- **需要动白名单外文件 → 停工，用汇报说明诉求，不许自己动手。** 这样冲突从 merge 层面（事后难拆）前移到接口层面（主对话一句话裁决）。
- 不跑 build/dev/serve，不杀进程，不占端口。
- 中途发现契约本身错了（接口形状不成立）→ 同样停工上报，不擅自改契约。

### 阶段3 · 主对话收口（唯一集成点）

1. 读各 agent 汇报，核对实际改动 vs 白名单（`git status --short` / `git diff --stat`）
2. 裁决冲突：接口不一致、语义重叠（尤其 pb_hooks）、命名分歧
3. **验证闸门由主对话跑且只跑一遍**（顺序固定）：`npx tsc --noEmit` → `npm test` → `npm run build` → 浏览器 CDP（先体检！）；全程在**功能分支的独立工作树**里跑，不在主工作树 build（红线 12）
4. LESSONS.md / CHANGELOG.md 由主对话统一补记（agent 汇报里的坑逐条过筛）
5. **收口即开 PR**：把该需求的分支 push 上去开 PR（CI 绿），合并与发版等用户当轮明示；收尾清单照常：杀 headless/临时服务器 → 删 %TEMP% 临时件 → 清 localStorage → 汇报 PR 链接 + `git status --short`

## §四 Agent prompt 模板

```markdown
【任务】<一句话目标>
【可写文件白名单】<路径列表>；白名单外只读，需要改动 → 停工汇报，不许自己动手。
【接口契约】你消费的：<签名/字段，来自阶段1主干定稿>；你提供的：<签名/字段，谁消费>。
【项目红线】注释用中文；formSchemas.ts 禁 z.preprocess；schema 改动只写迁移不碰 setup.mjs；
pb_hooks handler 必须自包含内联 + finally{e.next()}；不 commit。
【验证边界】只许 npx tsc --noEmit 与 npm test（vitest run，无副作用）。禁 npm run build / next dev / pb serve / 浏览器自动化 / 杀进程。
【汇报格式】①改动文件清单 ②关键决策与理由 ③踩坑（供 LESSONS 过筛）④需要主对话或其他分支配合的事项。
```

## §五 资源互斥速查

| 资源 | 互斥范围 | 归属 |
|---|---|---|
| `.next`（build/dev 共用） | 全局唯一 | 主对话·阶段3 |
| :3000（next dev/web） | 全局唯一 | 主对话·阶段3 |
| :8090（pb serve） | 全局唯一 | 主对话或**单个** backend agent（串行段内） |
| `backend/pb_data` | serve 实例唯一 | 同上；改钩子必须重启 serve（红线5） |
| `npx tsc --noEmit` | 无副作用 | 任意 agent 随时 |
| `npm test`（vitest run，tests/ 只读源码不碰 .next/端口/pb_data） | 无副作用 | 任意 agent 随时 |
| LESSONS/CHANGELOG/git commit | 单写者 | 主对话 |

## §六 冲突处理原则

- **预防 > 裁决**：文件所有权契约把 90% 冲突消灭在分发前。
- agent 之间**互相不可见**（各自独立上下文），主对话是唯一信息汇合点——所以汇报格式里的"需要别人配合什么"必填。
- 续传用 SendMessage 打回原 agent（保留其上下文），不要新开 agent 重做。
- 语义冲突（两个改动都"对"但合起来错，典型=pb_hooks 双注册、乐观更新与守卫回滚打架）比文本冲突危险，收口时**逐文件读 diff**，不能只看 git 没报冲突就放行。

## §七 增强选项

- **worktree 隔离**（Agent 参数 `isolation: "worktree"`）：每 agent 独立工作树，文件层零互踩，代价是主对话 merge。适合前端多页面并行；backend agent 即便有 worktree 也不能并行 serve（端口/pb_data 仍是物理共享）。
- **Workflow 工具**：把三段式写成可复跑编排脚本（自动 fan-out/汇总/冲突上报）。需用户显式说「用 workflow 跑」才启用。
- **只读侦察先行**：大方案解析阶段可先并行发 Explore agent 摸清各任务的文件足迹，用实测足迹（而非猜测）画白名单。

## §八 试运行记录（活文档，每次试运行后追加）

- （待首次试运行）
