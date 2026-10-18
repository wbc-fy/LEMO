/**
 * scripts/ 目录说明——项目级验证与工具脚本（不参与 Next.js 构建）。
 */

# verify-3d.mjs —— 3D 预拼装真机验证脚本（12 项断言）

2026-10-18 自 `%TEMP%\verify-3d.mjs` **逐字节固化**（重构期唯一运行时验证闸门），断言逻辑零改动。

## 前置条件

1. **dev server 就绪**：`npm run dev`（http://localhost:3000；脚本自带 40×3s 探测，但建议先手动确认已起）
2. **Edge 以 CDP 调试模式启动**（必须用独立临时 profile；`.shots/edge-profile/` 含敏感数据**禁触**）：

   ```bash
   "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
     --headless=new --remote-debugging-port=9222 \
     --user-data-dir="$TEMP/lemo-verify-profile-v2" \
     --disable-extensions --use-gl=swiftshader
   ```

   **环境封闭两条实测教训（2026-10-18）**：
   - profile 必须干净且**加 `--disable-extensions`**：混入第三方扩展时其 content script 报错
     （实测 `getAllPromptList`）会污染 [H] "console 清洁"断言 → 11/12 误报；
   - **重跑前必须清拼装存档**：Workbench 挂载即断点恢复 + 自动写档，满进度存档会让
     "下一步"按钮 disabled → [B] 推进 0 步误报失败。清档工具见下。

3. 截图自动落 `E:/LEMO/.shots/*.png`（脚本 L84 硬编码此路径；**仓库迁移时需同步修改**）

# clear-verify-storage.mjs —— 清拼装存档（verify / 截图前的环境准备）

```bash
node scripts/clear-verify-storage.mjs   # 删除 lemo.build.* 键（导航 /me 执行，不挂载工作台）
```

# shot-routes.mjs —— 全路由基线截图（重构前后 UI 对照）

```bash
node scripts/shot-routes.mjs [输出目录]   # 默认 %TEMP%\lemo-refactor-backup\ui-baseline\
```

13 路由 × 390/768/1200/1600px = 52 张。协议：截图前先清档；`/build/lm01` 固定排尾（写档特性）；前后两轮用同一 profile。主要服务 B6（components.css 域拆分）的视觉零漂移对照。

## 运行

```bash
npm run verify:3d    # = node scripts/verify-3d.mjs
```

退出码 0 = 12/12 全过；非 0 = 有断言失败（输出逐项 [A]-[H] 结果）。

## 断言覆盖

| 组 | 内容 |
|---|---|
| A | 导航 /build/lm01 + Canvas 存在 + 无 dev error overlay |
| B | 步骤推进 ×5（aria-label「下一步」） |
| C | 扫描点击零件 → 标注可见（partLabel3d） |
| D | 取消选中 → 标注隐藏 |
| E | 快速交替点击 ×6 + console 无竞态报错 |
| F | 水口开关（文本 /水口标记/）+ 徽标可见 + 截图 |
| G | 点选与步骤推进并发 ×4 |
| H | 全程 console 清洁（IGNORE：THREE.Clock 上游弃用警告） |
