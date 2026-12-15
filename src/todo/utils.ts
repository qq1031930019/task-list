/** 任务清单通用工具：ID 生成、本地日期计算与展示格式化 */

const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

/** 以今天为基准偏移若干天，返回 YYYY-MM-DD */
export function addDaysISO(days: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function parseISODate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12, 0, 0, 0);
}

export function diffInDays(targetISO: string, fromISO: string = todayISO()): number {
  return Math.round((parseISODate(targetISO).getTime() - parseISODate(fromISO).getTime()) / DAY_MS);
}

function weekdayOf(date: Date): string {
  return WEEKDAY_LABELS[date.getDay()] ?? "";
}

export function formatMonthDay(iso: string): string {
  const date = parseISODate(iso);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export interface DueInfo {
  label: string;
  overdue: boolean;
  isToday: boolean;
}

/** 任务行/详情中展示用的到期文案：今天、明天、昨天、12月20日 周五… */
export function describeDue(iso: string): DueInfo {
  const diff = diffInDays(iso);
  const date = parseISODate(iso);
  const today = parseISODate(todayISO());
  const sameYear = date.getFullYear() === today.getFullYear();
  const base = sameYear ? formatMonthDay(iso) : `${date.getFullYear()}年${formatMonthDay(iso)}`;

  if (diff < 0) {
    return { label: diff === -1 ? "昨天" : base, overdue: true, isToday: false };
  }
  if (diff === 0) {
    return { label: "今天", overdue: false, isToday: true };
  }
  if (diff === 1) {
    return { label: "明天", overdue: false, isToday: false };
  }
  if (diff < 7) {
    return { label: `${base} ${weekdayOf(date)}`, overdue: false, isToday: false };
  }
  return { label: base, overdue: false, isToday: false };
}

/** “已计划”视图按日期分组的标题 */
export function formatDateHeading(iso: string): string {
  const diff = diffInDays(iso);
  const date = parseISODate(iso);
  const weekday = weekdayOf(date);

  if (diff < 0) return `已过期 · ${formatMonthDay(iso)} ${weekday}`;
  if (diff === 0) return `今天 · ${formatMonthDay(iso)} ${weekday}`;
  if (diff === 1) return `明天 · ${formatMonthDay(iso)} ${weekday}`;
  return `${formatMonthDay(iso)} ${weekday}`;
}

export function formatFullDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 下一个周一（今天就是周一时返回 7 天后的周一） */
export function nextMondayISO(): string {
  const day = parseISODate(todayISO()).getDay();
  const offset = day === 0 ? 1 : 8 - day;
  return addDaysISO(offset);
}
