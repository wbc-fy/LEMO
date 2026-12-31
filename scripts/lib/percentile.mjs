/** 线性插值百分位。命中原始样本时保留原精度，插值结果取一位小数。 */
export function percentile(values, p) {
  const nums = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  const pos = (nums.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return nums[lo];
  return Math.round((nums[lo] + (nums[hi] - nums[lo]) * (pos - lo)) * 10) / 10;
}
