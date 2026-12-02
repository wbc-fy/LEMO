/**
 * ============================================================
 * 乐模 LEMO —— 通用工具函数
 * 全部做了防御性处理（SSR 安全 / 空值安全 / 异常兜底），
 * 保证任何一处数据异常都不会导致整页崩溃。
 * ============================================================
 */

/** 合并 className：过滤空值，避免拼接出 "undefined" */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** 数组安全包装：任何非数组输入都返回空数组 */
export function safeArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

/** 数值限制在 [min, max] 区间内 */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * localStorage 安全读取。
 * 兜底场景：SSR（无 window）、隐私模式、存储被禁用、数据被外部改坏。
 * 解析失败时返回 fallback，绝不抛异常。
 */
export function storageGet<T>(key: string, fallback: T): T {
  try {
    if (typeof window === "undefined") return fallback;
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * localStorage 安全写入：失败（配额满/隐私模式）时静默降级并返回 false，
 * 调用方可据此提示用户"内容未同步"（规范 §04.2 离线/弱网状态）。
 */
export function storageSet(key: string, value: unknown): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** localStorage 安全删除 */
export function storageRemove(key: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(key);
  } catch {
    /* 删除失败无需打断用户操作 */
  }
}

/**
 * 生成简单唯一 ID（mock 数据与本地新增记录使用）。
 * 优先用原生 randomUUID，不可用时降级为时间戳+随机数。
 */
export function uid(prefix = "id"): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
    }
  } catch {
    /* 忽略，走降级逻辑 */
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 生成 15 位小写字母数字 ID（PocketBase 自定义记录 ID 格式）。
 * 客户端预生成 ID 用于远程创建：发布/入库后 URL 与本地引用立即稳定，
 * 无需等服务器往返（弱网体验，规范 §04.2）。
 */
export function uid15(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  try {
    const arr = crypto.getRandomValues(new Uint8Array(15));
    let out = "";
    for (let i = 0; i < 15; i++) out += chars[arr[i] % chars.length];
    return out;
  } catch {
    let out = "";
    while (out.length < 15) out += Math.random().toString(36).slice(2, 8);
    return out.slice(0, 15);
  }
}

/** 日期格式化：ISO 字符串 → "YYYY-MM-DD"；非法输入返回占位符 */
export function formatDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * PB 日期串 → 毫秒。
 * PocketBase 返回形如 "2026-12-01 09:00:00.000Z"（空格分隔），Safari/JSC 直接
 * `new Date` 会得到 Invalid Date；先归一化成带 T 的 ISO 再解析（users.ts 同款约定）。
 * 解析失败返回 NaN。
 */
export function parsePBDate(value?: string): number {
  if (!value) return NaN;
  const iso = value.includes("T") ? value : value.replace(" ", "T");
  const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso);
  return Date.parse(hasZone ? iso : `${iso}Z`);
}

/** 相对时间："3小时前" 等；解析失败时退回绝对日期 */
export function timeAgo(iso?: string): string {
  if (!iso) return "—";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "—";
  const diff = Date.now() - time;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "刚刚";
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)}小时前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)}天前`;
  return formatDate(iso);
}

/** 大数字缩写：12300 → "1.2万"（列表元数据展示用） */
export function formatCount(n?: number): string {
  if (typeof n !== "number" || Number.isNaN(n)) return "0";
  if (n < 10_000) return String(n);
  return `${(n / 10_000).toFixed(1)}万`;
}

/**
 * 点赞/收藏计数（详情页底栏）：≥1 万折成 `1.1W` 这种拉丁 W 写法（站长指定样式），
 * 不做四舍五入到整数千——1.1W / 12.3W 都保留一位小数，末尾 .0 去掉。
 */
export function formatWan(n?: number): string {
  if (typeof n !== "number" || Number.isNaN(n) || n < 0) return "0";
  if (n < 10_000) return String(n);
  return `${(n / 10_000).toFixed(1).replace(/\.0$/, "")}W`;
}

/** 复制文本到剪贴板：兼容旧浏览器，失败返回 false（分享按钮用） */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 继续走降级方案 */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
