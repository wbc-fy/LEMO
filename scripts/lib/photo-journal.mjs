import assert from "node:assert/strict";
import { openSync, closeSync, fsyncSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
function header([version, mode, run, epoch, total, nodes, node]) {
  assert.equal(version, 1);
  assert.ok(["offline", "oss"].includes(mode) && typeof run === "string" && /^[\w-]{1,64}$/.test(run));
  assert.ok(integer(epoch, 1, Number.MAX_SAFE_INTEGER) && integer(total, 1, 100));
  assert.ok(integer(nodes, 1, total) && integer(node, 0, nodes - 1));
  return [version, mode, run, epoch, total, nodes, node];
}

export function partition(total, nodes, node) {
  header([1, "offline", "check", 1, total, nodes, node]);
  const offset = Math.floor(total * node / nodes);
  return { offset, count: Math.floor(total * (node + 1) / nodes) - offset };
}

function event(count, user, stage, ms, index = -1) {
  assert.ok(integer(user, 0, count - 1) && integer(ms, 0, 86_400_000));
  assert.ok(["start", "first", "encoded", "saved", "decoded", "hd", "failed"].includes(stage));
  assert.ok(stage === "decoded" ? integer(index, 0, 8) : index === -1);
  return [user, stage, ms, index];
}

// 每个节点独占文件。只接受数字和固定阶段名，不记录登录凭据、对象路径或签名。
export function journal(dir, { mode, run, epoch, total, nodes, node }) {
  const meta = header([1, mode, run, epoch, total, nodes, node]);
  const { count } = partition(total, nodes, node);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, mode + "-" + run + "-" + node + ".jsonl");
  const fd = openSync(file, "wx", 0o600);
  let closed = false;
  function append(row) {
    assert.ok(!closed);
    writeFileSync(fd, JSON.stringify(row) + "\n");
    fsyncSync(fd);
  }
  try { append(meta); } catch (e) { closeSync(fd); throw e; }
  return {
    file,
    record(...args) { append(event(count, ...args)); },
    close() { if (!closed) { closed = true; closeSync(fd); } },
  };
}

function stats(values) {
  const a = values.filter(Number.isFinite).sort((a,b) => a-b);
  const p = n => a[Math.ceil(n * a.length) - 1] ?? null;
  return { count: a.length, p50: p(.5), p95: p(.95), p99: p(.99), max: p(1) };
}

// 只读回放，不重新发送请求。中断可能留下半行，只有换行符之前的完整事件可参与统计。
export function replay(files) {
  assert.ok(files.length);
  const shards = new Set(), rows = [];
  let batch, incompleteLines = 0;
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    if (lines.pop()) incompleteLines++;
    const meta = header(JSON.parse(lines.shift()));
    batch ??= meta.slice(0, 6);
    assert.deepEqual(meta.slice(0, 6), batch, "批次、环境、起跑时刻或分片配置不一致");
    const [, , , , total, nodes, node] = meta;
    assert.ok(!shards.has(node), "节点重复");
    shards.add(node);
    const { offset, count } = partition(total, nodes, node);
    for (const line of lines) {
      const [user, stage, ms, index] = event(count, ...JSON.parse(line));
      const row = rows[offset + user] ??= { images: [] };
      const target = index < 0 ? row : row.images;
      const key = index < 0 ? stage : index;
      assert.ok(target[key] === undefined || target[key] === ms, "同一事件出现冲突时间");
      target[key] = ms;
    }
  }
  const [, mode, run, epoch, total, nodes] = batch;
  const users = rows.filter(Boolean);
  for (const r of users) {
    if (r.saved >= r.first) r.transfer = r.saved - r.first;
    if (r.images.filter(Number.isFinite).length === 9 && Math.min(...r.images) >= r.saved)
      r.available = Math.max(...r.images);
  }
  const timing = Object.fromEntries(["start","first","encoded","saved","transfer","available","hd","failed"]
    .map(k => [k, stats(users.map(r => r[k]))]));
  const displayComplete = timing.available.count === total && timing.start.count === total &&
    timing.transfer.count === total && users.every(r => r.first >= r.start);
  return {
    mode, run, epoch, total, nodes, receivedNodes: shards.size, incompleteLines,
    timing, images: stats(users.flatMap(r => r.images)), displayComplete,
    allAvailableMs: displayComplete ? timing.available.max : null,
    firstToAllSavedMs: timing.transfer.count === total ? timing.saved.max - Math.min(...users.map(r => r.first)) : null,
    allHdMs: timing.hd.count === total ? timing.hd.max : null,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(replay(process.argv.slice(2)), null, 2));
