import { it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { journal, replay, partition } from "../scripts/lib/photo-journal.mjs";

const dir = () => {
  const path = mkdtempSync(join(tmpdir(), "lemo-photo-events-"));
  paths.push(path);
  return path;
};
const paths: string[] = [];
afterEach(() => { for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true }); });
const config = { mode: "offline", run: "test", epoch: 123456789, total: 2, nodes: 2, node: 0 };

it("进程未关闭文件便退出，半条尾行不覆盖已落盘的展示图，也不能补算为成功", () => {
  const root = dir();
  const url = pathToFileURL(join(process.cwd(), "scripts/lib/photo-journal.mjs")).href;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e",
    "import {journal} from " + JSON.stringify(url) + ";const log=journal(" + JSON.stringify(root) + "," +
    JSON.stringify(config) + ");log.record(0,'saved',300);log.record(0,'decoded',400,0);process.exit(19)"],
    { windowsHide: true });
  expect(result.status).toBe(19);
  const file = join(root, "offline-test-0.jsonl");
  appendFileSync(file, '[0,"decoded",41');
  expect(replay([file])).toMatchObject({
    incompleteLines: 1, receivedNodes: 1, allAvailableMs: null, allHdMs: null,
    images: { count: 1, max: 400 }, timing: { saved: { count: 1, max: 300 } },
  });
  expect(() => journal(root, config)).toThrow();
});

it("跨节点按统一时刻取最慢一张，缺高清不影响展示图计时，重复图片不多计", () => {
  const root = dir();
  const logs = [0,1].map(node => journal(root, { ...config, node }));
  try {
    for (const log of logs) {
      log.record(0, "start", 1);
      log.record(0, "first", 50);
      log.record(0, "saved", 500);
      for (let i = 0; i < 8; i++) log.record(0, "decoded", 501+i, i);
      log.record(0, "decoded", 501, 0);
    }
    const files = logs.map(l => l.file);
    expect(replay(files).allAvailableMs).toBeNull();
    logs[0].record(0, "decoded", 700, 8);
    logs[1].record(0, "decoded", 4001, 8);
    expect(replay(files.reverse())).toMatchObject({
      images: { count: 18 }, allAvailableMs: 4001, firstToAllSavedMs: 450, allHdMs: null,
    });
    expect(() => replay([files[0],files[0]])).toThrow();
    expect(() => logs[0].record(0, "auth_key=secret", 1)).toThrow();
    expect(() => logs[0].record(0, "decoded", 1, 9)).toThrow();
    const other = journal(root, { ...config, mode: "oss" });
    other.close();
    expect(() => replay([...files, other.file])).toThrow();
    expect(partition(100, 3, 2)).toEqual({ offset: 66, count: 34 });
  } finally { logs.forEach(l => l.close()); }
});
