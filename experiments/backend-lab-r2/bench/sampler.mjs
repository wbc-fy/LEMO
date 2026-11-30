/**
 * 采样器（B6）：独立进程轮询 docker stats，写 JSONL；绝不与压测客户端同进程。
 * 用法：node bench/sampler.mjs --containers a,b --interval 2000 --out file.jsonl
 * 由 run-matrix.mjs 以子进程启动/终止。
 */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const args = parseArgs(process.argv.slice(2));
const containers = (args.containers ?? "").split(",").filter(Boolean);
const interval = Number(args.interval ?? 2000);
const out = args.out;
if (!out) throw new Error("缺少 --out");
mkdirSync(dirname(out), { recursive: true });

let stopped = false;
process.on("SIGTERM", () => { stopped = true; });
process.on("SIGINT", () => { stopped = true; });

while (!stopped) {
  try {
    const line = await dockerStats();
    appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), ...line }) + "\n");
  } catch (e) {
    appendFileSync(out, JSON.stringify({ t: new Date().toISOString(), error: String(e) }) + "\n");
  }
  await sleep(interval);
}

function dockerStats() {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", [
      "stats", "--no-stream", "--format",
      "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}|{{.NetIO}}",
    ]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(err.trim()));
      const containers = {};
      for (const l of out.trim().split("\n").filter(Boolean)) {
        const [name, cpu, mem, memPct, net] = l.split("|");
        if (!name.startsWith("lemo-backend-lab-r2-")) continue;
        const used = mem.split("/")[0].trim();
        containers[name] = {
          cpuPct: Number(cpu.replace("%", "")),
          memUsedMiB: toMiB(used),
          memPct: Number(memPct.replace("%", "")),
          net,
        };
      }
      resolve({ containers });
    });
  });
}

function toMiB(text) {
  const n = parseFloat(text);
  if (text.includes("GiB")) return n * 1024;
  if (text.includes("KiB")) return n / 1024;
  return n;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseArgs(argv) {
  const res = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) res[argv[i].slice(2)] = argv[i + 1] ?? true;
  }
  return res;
}
