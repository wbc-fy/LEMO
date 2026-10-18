# LEMO（乐模）— Claude 工作守则

Next.js 15 App Router + React 19 + TypeScript + Radix UI + react-hook-form/zod + PocketBase（本地 `backend/`）。
注释、文档、CHANGELOG 均用中文。项目追求：**同一个坑只踩一次，每次迭代越来越快。**

## 核心机制：经验文档（必读必写）

- **`docs/LESSONS.md`（坑记录）是唯一活文档**：
  - 动手前读相关小节（环境/构建 → §一，浏览器验证 → §二，表单/zod → §三，加字段 → §四 checklist）
  - **踩到新坑，解决后当场追加条目**（症状 → 根因 → 对策，≤10 行）；高频致命坑同步一句摘要到本文件
- 迭代成果记 `CHANGELOG.md` 顶部小节；`package.json` 版本号不动

## 高频红线（详见 LESSONS.md 对应章节）

1. **`next dev` 运行中禁止 `npm run build`**（共用 .next 互污 → chunk 404 → 页面未水合"假死"，一切点击无响应却像产品 bug）；构建/验证前先查 :3000 端口占用者身份（§1.1）
2. **浏览器自动化验证先体检再断言**：chunk 200 + `window.next` 存在 + 干净 profile；症状诡异先抓 Network，误诊两轮就换诊断层级（§2.1/§2.2/§七）
3. **formSchemas.ts 禁用 `z.preprocess`**（resolver 输入变 unknown，炸 useForm 泛型）；宽容输入用 union + submit 侧归一化 NaN（§3.1/§3.2）
4. **新增字段必走 §四 12 站 checklist**（types → config → schemas → formSchemas → hook → UI → mock → api 序列化 → api 直读容错 → setup.mjs → pb_migration → CHANGELOG）；枚举迁移映射只写 schemas.ts 一处
5. `backend/*` 仅 setup.mjs 入库（.gitignore 约定）；PB 迁移 JSVM API 以 `backend/pb_data/types.d.ts` 为准，别凭记忆写
6. 可见性判断：`position: fixed` 元素（.lm-fab）offsetParent 恒 null → 用 `checkVisibility()`（§2.3）
7. 杀进程前先确认身份（CommandLine），只杀验证用实例；TaskStop 后 netstat 复查端口，子进程可能存活（§1.3/§五）

## 验证闸门（顺序固定）

```
npx tsc --noEmit  →  npm run build  →  浏览器 CDP 验证（先体检！）
```

收尾清单：杀 headless 浏览器与临时服务器 → 删 %TEMP% 临时脚本/profile → 清 localStorage 测试数据 → `git status --short` 向用户汇报改动（**不主动 commit**）。
