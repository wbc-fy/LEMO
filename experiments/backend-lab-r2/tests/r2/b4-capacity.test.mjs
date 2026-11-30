/**
 * B4 容量判定测试：单轮通过/丢弃/缺失/零操作都不可标“稳定通过”。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { evaluateCapacity, evaluateCapacityOld } from "../../bench/lib/capacity.mjs";

const row = (over = {}) => ({
  rate: 40,
  listP95: 10,
  likeP95: 10,
  failedRate: 0,
  opsTotal: 7200,
  planned: 7200,
  droppedIterations: 0,
  ...over,
});

test("B4 目标 1000、丢弃 900、其余很快：不可稳定通过", () => {
  const runs = [row({ opsTotal: 100, planned: 1000, droppedIterations: 900 })];
  const n = evaluateCapacity(runs, { planned: 1000 });
  const o = evaluateCapacityOld(runs);
  assert.equal(n.pass, false);
  assert.equal(o.pass, true, "旧判定把它当通过（修前缺陷）");
});

test("B4 三轮同配置：两轮通过一轮失败 → 不可稳定通过", () => {
  const runs = [row(), row(), row({ failedRate: 0.05 })];
  assert.equal(evaluateCapacity(runs).pass, false);
  assert.equal(evaluateCapacityOld(runs).pass, true, "旧判定任一轮通过即通过");
});

test("B4 不足三轮不可标稳定通过", () => {
  assert.equal(evaluateCapacity([row(), row()]).pass, false);
  assert.match(evaluateCapacity([row(), row()]).reasons.join(","), /rounds_2_lt_3/);
});

test("B4 缺失指标 → 无有效结果", () => {
  const runs = [row(), row(), row({ opsTotal: undefined })];
  const n = evaluateCapacity(runs);
  assert.equal(n.pass, false);
  assert.match(n.reasons.join(","), /missing_metrics/);
});

test("B4 零操作不可通过", () => {
  const runs = [row(), row(), row({ opsTotal: 0 })];
  assert.equal(evaluateCapacity(runs).pass, false);
  assert.match(evaluateCapacity(runs).reasons.join(","), /zero_ops/);
});

test("B4 完成数 < 计划 99% 不可通过", () => {
  const runs = [row({ opsTotal: 7000, planned: 7200 })];
  assert.equal(evaluateCapacity(runs).pass, false);
  assert.match(evaluateCapacity(runs).reasons.join(","), /completion_/);
});

test("B4 三轮全达标才通过", () => {
  assert.equal(evaluateCapacity([row(), row(), row()]).pass, true);
});
