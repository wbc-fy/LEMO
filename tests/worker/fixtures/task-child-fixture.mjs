/**
 * 测试用「加工子进程」替身（真实 fork 的子进程入口，不是测试文件本身）
 *
 * 由 tests/worker/task-subprocess.test.ts 通过 runTaskInChild 的 childPath 注入。
 * 按 payload.jobId 模拟三种命运：
 *   hang-*  —— 纯同步死循环（while(true)），证明 Promise.race / timer 救不了、只有 SIGKILL 能收场；
 *   crash-* —— 故意非零退出，验证「子进程崩溃 → 该任务失败，不影响后续任务」；
 *   其余    —— 校验父进程的临时文件通路后写产物 + IPC 回报成功。
 */
import { existsSync, writeFileSync } from "node:fs";

const raw = process.env.LEMO_TASK_PAYLOAD || "";
let payload = {};
try {
  payload = JSON.parse(raw);
} catch {
  process.stderr.write("fixture: LEMO_TASK_PAYLOAD 不是 JSON\n");
  process.exit(2);
}

const jobId = String(payload.jobId || "");

if (jobId.startsWith("hang")) {
  // 纯同步死循环：事件循环不转，父进程 setTimeout 到点只能 kill('SIGKILL')
  while (true) {
    /* 故意空转 */
  }
}

if (jobId.startsWith("crash")) {
  process.stderr.write("fixture: 故意非零退出\n");
  process.exit(3);
}

const inputPath = String(payload.inputPath || "");
const outputPath = String(payload.outputPath || "");
if (!existsSync(inputPath)) {
  process.stderr.write(`fixture: 输入临时文件不存在 ${inputPath}\n`);
  process.exit(4);
}
if (!outputPath) {
  process.stderr.write("fixture: 缺少 outputPath\n");
  process.exit(5);
}

writeFileSync(outputPath, Buffer.from([7, 7, 7]));
const result = {
  ok: true,
  stats: { inBytes: 1, outBytes: 3, meshes: 1, pieces: 1, nodes: 1, materials: 0 },
  complexity: { triangles: 1, meshes: 1, primitives: 1, nodes: 1, vertices: 3 },
  ms: 0,
};
if (typeof process.send === "function") {
  process.send(result, () => process.exit(0));
} else {
  process.exit(1);
}
