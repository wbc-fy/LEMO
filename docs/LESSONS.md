# LEMO 项目经验教训（坑记录）

> 目的：让每次迭代越来越快——同一个坑只踩一次。
>
> 维护规则（对人和对 Claude 会话同样生效）：
> 1. **动手前读相关小节**：环境操作 / 浏览器验证 / 表单契约改动前，先扫对应章节
> 2. **踩到新坑当场追加条目**，格式 = 症状 → 根因 → 对策，每条控制在 10 行内
> 3. 高频或致命的坑，同步一条一句话摘要到根目录 `CLAUDE.md`（每次会话自动加载）
> 4. 条目过时（工具升级、约定变更）就改写或删除，不留僵尸经验

---

## 一、开发服务器与构建（最致命的坑）

### 1.1 `next dev` 运行中执行 `npm run build` → 页面"假死"
- **症状**：SSR HTML 完全正常（curl 检查全过），但页面上**一切点击无响应**、抽屉/弹窗打不开，像产品 bug
- **根因**：dev server 与生产构建共用 `.next` 目录，build 覆写后旧 dev server 引用的 chunk 全部 404 → 页面从未水合（只有 SSR 骨架，无 React）
- **诊断特征**：`window.next` 为 undefined；DOM 节点无 `__reactProps$` 键；`/_next/static/chunks/*` 返回 404；`.next/server/webpack-runtime.js` 引用不存在的 `vendor-chunks/*.js`
- **对策**：
  - 预防：构建/验证前查端口占用者身份：`netstat -ano | grep :3000` → `powershell "(Get-CimInstance Win32_Process -Filter 'ProcessId=<pid>').CommandLine"`
  - 恢复：杀进程 → `rm -rf .next` → `npm run build` → `npm run start`
  - **dev 与 build 互斥**，二选一

### 1.2 服务启动失败但以为起来了（EADDRINUSE）
- **症状**：`npm run start` 后台跑着，端口也有响应——其实是**别的旧进程**在服务
- **对策**：起服务后必做两步确认：① 日志出现 `✓ Ready`；② `curl` 页面 200 **且**从 HTML 里抽一个 chunk URL curl 也是 200

### 1.3 TaskStop 杀不干净子进程
- **症状**：后台任务已停，端口仍被占用
- **根因**：TaskStop 只杀 bash 包装进程，node/msedge 子进程存活
- **对策**：`netstat -ano` 找 LISTEN 的 PID → `taskkill //PID <pid> //F //T` → 再 netstat 确认端口释放

---

## 二、浏览器自动化验证（CDP / headless Edge）

### 2.1 验证脚本第一步是"体检"，不是业务断言
- 30 秒体检省一小时误诊，顺序固定：
  1. Network 层：有没有 ≥400 的请求（尤其 `/_next/static/*`）
  2. 水合：`window.next` 存在？DOM 节点有 `__react` 前缀键？
  3. `document.elementFromPoint` 命中测试（点击目标是否被盖）
  4. 挂捕获监听记录事件（`isTrusted` / target），确认可信点击真的到达元素
  5. **以上全过，才允许怀疑产品代码**
- 本项目已有前车之鉴：抽屉打不开 → 误诊为扩展干扰 / 非可信点击 / DismissableLayer，换了三轮方案，最后真凶是 1.1 的 chunk 404

### 2.2 浏览器 profile 缓存会掩盖服务端损坏
- **症状**：旧 profile 里验证通过，换干净 profile 后全挂
- **根因**：旧 profile 磁盘缓存里有好的 chunk，绕过了 404
- **对策**：验证一律用一次性干净 `--user-data-dir`（放 %TEMP%，用完删）；症状诡异先抓 Network

### 2.3 `position: fixed` 元素 `offsetParent` 恒为 null
- **症状**：可见性过滤 `offsetParent !== null` 把 `.lm-fab`（fixed 定位）误判为不可见
- **对策**：判可见用 `el.checkVisibility({ checkVisibilityCSS: true })` 或 `getBoundingClientRect()` 非零；fixed 容器**内部**的普通元素不受影响（offsetParent = 容器），仍可过滤

### 2.4 Radix Tabs forceMount：未水合时隐藏面板也可见
- **症状**：卡片数虚高（11 实体 + 2 虚拟 = 13），误以为 localStorage 有残留数据
- **根因**：常驻挂载的非激活面板，只有**水合后**才被 display:none 隐藏；SSR 骨架里全部可见
- **对策**：计数类断言前先确认 2.1 的水合体检通过

### 2.5 交互事件的正确姿势
- 点击：`Input.dispatchMouseEvent`（mouseMoved → mousePressed → mouseReleased，坐标 = 元素 rect 中心，先 `scrollIntoView({behavior:"instant"})` 再**重新取 rect**）；合成 `.click()` 对 Radix DismissableLayer 类组件可能有焦点副作用，仅作对照手段
- 输入（React 受控组件）：native setter + 冒泡 input 事件：`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, v)` → `el.dispatchEvent(new Event('input',{bubbles:true}))`
- 关抽屉：`Input.dispatchKeyEvent` 发 Escape（keyDown + keyUp，windowsVirtualKeyCode 27）
- 脚本末尾必带 `process.exit()`，否则 WebSocket 挂着进程不退出（会被误判为卡死）

### 2.6 临时验证脚本放 %TEMP%，用完即删；正式闸门脚本进 `scripts/`（先例：verify-3d.mjs / shot-routes.mjs）

---

## 三、TypeScript / zod / 表单契约

### 3.1 formSchemas.ts 禁用 `z.preprocess`（会炸 useForm 泛型）
- **症状**：TS2322，resolver 类型与 `useForm<FormValues>` 泛型不兼容
- **根因**：preprocess 使 resolver **输入类型**变 `unknown`
- **对策**：需要宽容输入时用 union 放宽类型，把归一化挪到 submit：
  ```ts
  price: z.union([z.number().min(0).max(9999999), z.nan()]).optional()
  // submit 侧： typeof v === "number" && !Number.isNaN(v) ? v : undefined
  ```
- **注意**：数据入口 `schemas.ts` 里 preprocess 是**允许且正确**的（如 `z.preprocess(normalizeCabinetStatus, z.enum([...]))`，用于存量行容错），两个文件职责不同
- 写新 schema 前先读文件内既有注释（collectionSetFormSchema 处早有此约定说明——本次还是踩了，说明"先读注释"要成为肌肉记忆）

### 3.2 `register(..., { valueAsNumber: true })` 的空输入是 NaN
- zod 契约与 submit 归一化两处都要处理 NaN，不能只靠 `?? undefined`（NaN 不是 nullish）

### 3.3 质量闸门顺序：`npx tsc --noEmit` → `npm run build` → 浏览器验证（先体检）

---

## 四、数据链路 checklist（新增/修改字段必走全程）

改一个藏品字段（先例：v0.3.0 的 `price`），以下每一站都要落：

1. `src/lib/types.ts` —— 类型契约（唯一真相源）
2. `src/lib/config.ts` —— meta / filters / storageKeys（存储键契约也在这）
3. `src/lib/schemas.ts` —— 远程/本地行 → 前端的 zod 入口；**兼容映射的唯一来源**（如 normalizeCabinetStatus）
4. `src/lib/formSchemas.ts` —— 表单出口 schema + DEFAULT 常量
5. `src/features/**/useXxxData.ts` —— 派生管线（筛选/搜索/排序只在 hook 一处）
6. UI 组件 —— 消费 meta，不硬编码枚举
7. `src/lib/mock/*.ts` —— mock 数据补齐（新字段给梯度值，便于演示排序/筛选）
8. `src/lib/api/core.ts` —— serialize 序列化（可选字段 PB null/"" 兜底；legacyId 约定）
9. `src/lib/api/*.ts` —— **localStorage 直读行不经 zod**，需手动过归一化函数
10. `backend/setup.mjs` —— 全新环境集合定义
11. `backend/pb_migrations/<ts>_xxx.js` —— 存量环境迁移（serve 启动自动执行）
12. `CHANGELOG.md` —— 顶部加版本小节

配套细节坑：
- **时间格式混排**：mock 用 `+08:00`、运行时新增用 `Z` 后缀 → 排序比较必须 `new Date(x).getTime()`，字符串直比会错
- **枚举值迁移**：旧值映射规则只写一处（schemas.ts），所有消费点（zod 入口 / api 直读 / hook 合并回落 / 表单草稿恢复）统一调用，漏一处就是脏数据入口
- PocketBase JSVM API **以 `backend/pb_data/types.d.ts` 为准**（NumberField/SelectField 构造器、findRecordsByFilter、app.save 都在），别凭记忆写迁移

---

## 五、Windows / Git Bash 细节

1. 双引号内路径**不要以反斜杠结尾**：`"...\pb_migrations\"` 中 `\"` 被转义 → bash 语法错误；统一用正斜杠 `E:/LEMO/...`
2. `taskkill //PID <pid> //F //T`（双斜杠，MSYS 会吞单斜杠参数）；其乱码中文输出无害
3. 内联 `node -e "..."` 多层转义极易翻车 → **写临时 .mjs 文件跑**（放 %TEMP%）
4. curl `-w` 输出里的 `$var` 可能被 MSYS 路径转换显示成 `E:/Git/...`——显示问题，以 HTTP 状态码为准
5. `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=<pid>').CommandLine"` 是确认进程身份的标准手段（杀进程前必查，防误杀用户自己的浏览器/服务）

---

## 六、仓库约定（别破坏）

1. `.gitignore`：`backend/*` 全忽略、仅白名单 `!backend/setup.mjs`、`backend/pb_data/` 忽略 → **新增迁移/后端文件不出现在 git status 是约定，不是遗漏**
2. 版本号：`package.json` version 不动，版本记录只写 `CHANGELOG.md` 顶部小节
3. `docs/` 是归档设计文档（docx），不回改历史内容；本文档（LESSONS.md）是唯一活文档
4. 浏览器 profile / 截图等临时敏感数据严禁入库（v0.1.0 曾清理过 2,393 个文件的 edge-profile，教训在前）
5. 提交需用户明确要求才做；改动清单以 `git status --short` 为准向用户汇报

---

## 七、流程与协作

1. ExitPlanMode 在本客户端弹不出权限框时 → 计划改为文本摘要请用户文字确认
2. 长验证脚本运行前，把前置依赖（服务器状态 / 浏览器实例 / 端口 / localStorage 清洁度）写成 checklist 逐项确认，任何一项存疑先体检
3. 排查心法：**先问"环境坏了还是代码坏了"**——判据：SSR 正常 + 全部交互死 = 环境层；单一交互死 + 其余正常 = 代码层
4. 误诊超过两轮就停下来换诊断层级（本次教训：产品层 → 事件层 → 网络层，早两层就是答案）

---

*创建于 2026-10-19（v0.3.0 展柜增强迭代的完整踩坑复盘）。首版条目来源：状态四值化 + 搜索 + 排序 + 入手价格全链路开发实录。*
