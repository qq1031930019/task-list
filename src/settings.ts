export interface ProfileSettings {
  displayName: string;
  subtitle: string;
  avatarText: string;
  avatarColor: string;
}

export interface AvatarColorOption {
  id: string;
  label: string;
  from: string;
  to: string;
}

const DEFAULT_AVATAR_COLOR: AvatarColorOption = {
  id: "blue",
  label: "蓝色",
  from: "#4b8bf4",
  to: "#2564cf",
};

export const AVATAR_COLORS: AvatarColorOption[] = [
  DEFAULT_AVATAR_COLOR,
  { id: "purple", label: "紫色", from: "#a78bfa", to: "#7c3aed" },
  { id: "green", label: "绿色", from: "#4ade80", to: "#16a34a" },
  { id: "orange", label: "橙色", from: "#fbbf24", to: "#d97706" },
  { id: "rose", label: "红色", from: "#fb7185", to: "#e11d48" },
  { id: "teal", label: "青色", from: "#2dd4bf", to: "#0d9488" },
  { id: "slate", label: "灰色", from: "#94a3b8", to: "#475569" },
];

export function getAvatarColor(id: string): AvatarColorOption {
  return AVATAR_COLORS.find((item) => item.id === id) ?? DEFAULT_AVATAR_COLOR;
}

export type ThemeMode = "solid" | "image";

export interface ThemeColorOption {
  id: string;
  label: string;
  /** 纯色背景值（十六进制） */
  value: string;
}

const DEFAULT_THEME_COLOR: ThemeColorOption = { id: "default", label: "默认云灰", value: "#f4f6f9" };
export const DARK_THEME_COLOR_ID = "dark";

/** 主题纯色色板：柔和色调在白色毛玻璃面板下仍保持文字高对比度；dark 会启用深色面板与深色文字令牌 */
export const THEME_COLORS: ThemeColorOption[] = [
  DEFAULT_THEME_COLOR,
  { id: "sky", label: "晴空蓝", value: "#dbeafe" },
  { id: "mint", label: "薄荷绿", value: "#dcf5ea" },
  { id: "lavender", label: "薰衣草", value: "#e9e4fb" },
  { id: "peach", label: "蜜桃橙", value: "#fde8dc" },
  { id: "rose", label: "玫瑰粉", value: "#fbe3ea" },
  { id: "lemon", label: "柠檬黄", value: "#fdf3d1" },
  { id: "mist", label: "雾霾蓝", value: "#dde6f2" },
  { id: "navy", label: "墨海蓝", value: "#1d3557" },
  { id: DARK_THEME_COLOR_ID, label: "暗夜黑（Dark）", value: "#0b1220" },
];

/** 旧版本背景图片以 base64 Data URL 形式保存，仅供迁移读取与压缩结果限制使用 */
export const MAX_THEME_IMAGE_LENGTH = 4_000_000;
const THEME_IMAGE_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
/** 背景图片文件引用：相对于应用数据目录（与 settings.json 同级），如 theme-images/img-xxx.jpg */
export const THEME_IMAGES_DIR = "theme-images";
const THEME_IMAGE_REF_PATTERN =
  /^theme-images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/;

export function isThemeImageRef(value: string): boolean {
  return !value.includes("..") && THEME_IMAGE_REF_PATTERN.test(value);
}

export function isThemeImageDataUrl(value: string): boolean {
  return value.length <= MAX_THEME_IMAGE_LENGTH && THEME_IMAGE_PATTERN.test(value);
}

/** 定时检查远端 Git 变更的间隔范围（分钟） */
export const DEFAULT_SYNC_INTERVAL_MINUTES = 5;
export const MIN_SYNC_INTERVAL_MINUTES = 1;
export const MAX_SYNC_INTERVAL_MINUTES = 1440;

export function normalizeSyncIntervalMinutes(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_SYNC_INTERVAL_MINUTES;
  }
  return Math.min(
    MAX_SYNC_INTERVAL_MINUTES,
    Math.max(MIN_SYNC_INTERVAL_MINUTES, Math.round(value)),
  );
}

/** 背景图片透明度（百分比 0-80）：白色半透明蒙层，越高图片越透明、文字越清晰 */
export const DEFAULT_THEME_IMAGE_SCRIM = 40;
export const MAX_THEME_IMAGE_SCRIM = 80;

function normalizeThemeImageScrim(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_THEME_IMAGE_SCRIM;
  return Math.min(MAX_THEME_IMAGE_SCRIM, Math.max(0, Math.round(value)));
}

export function getThemeColor(id: string): ThemeColorOption {
  return THEME_COLORS.find((item) => item.id === id) ?? DEFAULT_THEME_COLOR;
}

export function sanitizeThemeImage(value: unknown): string {
  if (typeof value !== "string") return "";
  if (isThemeImageRef(value)) return value;
  // 兼容历史版本 settings.json 中的 base64 Data URL，启动时由迁移逻辑转为文件引用
  return isThemeImageDataUrl(value) ? value : "";
}

/** 历史背景图片最多保留张数与总字符上限，避免设置文件膨胀 */
export const MAX_THEME_IMAGE_HISTORY = 6;
const MAX_THEME_IMAGE_HISTORY_TOTAL = 10_000_000;

export function sanitizeThemeImageHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  let totalLength = 0;
  for (const item of value) {
    const image = sanitizeThemeImage(item);
    if (!image || result.includes(image)) continue;
    if (totalLength + image.length > MAX_THEME_IMAGE_HISTORY_TOTAL) continue;
    result.push(image);
    totalLength += image.length;
    if (result.length >= MAX_THEME_IMAGE_HISTORY) break;
  }
  return result;
}

/** 应用默认字体栈（系统默认 / 跨平台回退） */
export const SYSTEM_FONT_STACK =
  '"Segoe UI", "Segoe UI Variable", "SF Pro Text", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

/** 常用字体回退列表：本地字体读取失败时展示（浏览器预览也使用该列表） */
export const COMMON_FONT_FAMILIES: string[] = [
  "PingFang SC",
  "Hiragino Sans GB",
  "Heiti SC",
  "Songti SC",
  "STKaiti",
  "Microsoft YaHei",
  "SimSun",
  "SimHei",
  "Noto Sans CJK SC",
  "Noto Serif CJK SC",
  "Segoe UI",
  "Arial",
  "Times New Roman",
  "Georgia",
  "Menlo",
  "Consolas",
  "Courier New",
];

/** 界面字号范围（px），默认值与 :root 基础字号保持一致 */
export const DEFAULT_FONT_SIZE = 14;
export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 18;

/** 字体名称白名单：仅允许字母、数字（含中文）、空格与常见符号，避免注入 CSS */
export function sanitizeFontFamily(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/[^\p{L}\p{N}\s._+-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return clampText(cleaned, 80);
}

export function normalizeFontSize(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_FONT_SIZE;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value)));
}

/** 根据已保存的字体名生成 CSS font-family 值，空值时使用默认字体栈 */
export function buildFontStack(fontFamily: string): string {
  const family = sanitizeFontFamily(fontFamily);
  if (!family) return SYSTEM_FONT_STACK;
  return `"${family}", ${SYSTEM_FONT_STACK}`;
}

/** 将一张图片压入历史头部并去重，用于“更换/还原/移除”时保留旧图 */
export function pushThemeImageHistory(history: string[], image: string): string[] {
  const validImage = sanitizeThemeImage(image);
  const rest = sanitizeThemeImageHistory(history).filter((item) => item !== validImage);
  if (!validImage) return rest;
  return sanitizeThemeImageHistory([validImage, ...rest]);
}

export interface AppSettings extends ProfileSettings {
  gitRemoteUrl: string;
  gitBranch: string;
  autoSync: boolean;
  /** 定时检查远端 Git 变更的间隔（分钟） */
  syncIntervalMinutes: number;
  /** 任务数据本地目录；空字符串表示使用应用默认数据目录 */
  dataDir: string;
  /** 主题模式：纯色背景或背景图片 */
  themeMode: ThemeMode;
  /** 纯色主题的色板 id */
  themeColor: string;
  /** 背景图片相对引用（theme-images/xxx.jpg）；空字符串表示未设置 */
  themeImage: string;
  /** 历史背景图片相对引用列表（最新在前，不包含当前图片） */
  themeImageHistory: string[];
  /** 背景图片透明度（百分比 0-80） */
  themeImageScrim: number;
  /** 界面字体名；空字符串表示系统默认字体 */
  fontFamily: string;
  /** 界面字号（px，12-18） */
  fontSize: number;
  /** 界面文字是否全局加粗 */
  fontBold: boolean;
  /** 界面文字是否全局倾斜 */
  fontItalic: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  gitRemoteUrl: "",
  gitBranch: "main",
  autoSync: true,
  syncIntervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
  displayName: "我的待办",
  subtitle: "To Do 风格任务清单",
  avatarText: "我",
  avatarColor: "blue",
  dataDir: "",
  themeMode: "solid",
  themeColor: DEFAULT_THEME_COLOR.id,
  themeImage: "",
  themeImageHistory: [],
  themeImageScrim: DEFAULT_THEME_IMAGE_SCRIM,
  fontFamily: "",
  fontSize: DEFAULT_FONT_SIZE,
  fontBold: false,
  fontItalic: false,
};

export interface SettingsActionResult {
  error: string | null;
  message: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function clampText(value: string, maxLength: number): string {
  return Array.from(value.trim()).slice(0, maxLength).join("");
}

function normalizeAvatarText(value: string, displayName: string): string {
  const avatar = clampText(value, 2);
  if (avatar) return avatar;
  return Array.from(displayName)[0] ?? DEFAULT_SETTINGS.avatarText;
}

function normalizeColorId(value: string): string {
  return AVATAR_COLORS.some((item) => item.id === value) ? value : DEFAULT_AVATAR_COLOR.id;
}

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const branch = typeof raw.gitBranch === "string" ? raw.gitBranch.trim() : "";
  const displayName =
    typeof raw.displayName === "string"
      ? clampText(raw.displayName, 24) || DEFAULT_SETTINGS.displayName
      : DEFAULT_SETTINGS.displayName;
  const themeImage = sanitizeThemeImage(raw.themeImage);
  return {
    gitRemoteUrl: typeof raw.gitRemoteUrl === "string" ? raw.gitRemoteUrl.trim() : "",
    gitBranch: branch || "main",
    autoSync: raw.autoSync !== false,
    syncIntervalMinutes: normalizeSyncIntervalMinutes(raw.syncIntervalMinutes),
    displayName,
    subtitle:
      typeof raw.subtitle === "string"
        ? clampText(raw.subtitle, 40)
        : DEFAULT_SETTINGS.subtitle,
    avatarText:
      typeof raw.avatarText === "string"
        ? normalizeAvatarText(raw.avatarText, displayName)
        : DEFAULT_SETTINGS.avatarText,
    avatarColor:
      typeof raw.avatarColor === "string"
        ? normalizeColorId(raw.avatarColor)
        : DEFAULT_AVATAR_COLOR.id,
    dataDir: typeof raw.dataDir === "string" ? raw.dataDir.trim() : "",
    themeMode: raw.themeMode === "image" ? "image" : "solid",
    themeColor: normalizeThemeColorId(raw.themeColor),
    themeImage,
    themeImageHistory: sanitizeThemeImageHistory(raw.themeImageHistory).filter(
      (item) => item !== themeImage,
    ),
    themeImageScrim: normalizeThemeImageScrim(raw.themeImageScrim),
    fontFamily: sanitizeFontFamily(raw.fontFamily),
    fontSize: normalizeFontSize(raw.fontSize),
    fontBold: raw.fontBold === true,
    fontItalic: raw.fontItalic === true,
  };
}

function normalizeThemeColorId(value: unknown): string {
  return typeof value === "string" && THEME_COLORS.some((item) => item.id === value)
    ? value
    : DEFAULT_THEME_COLOR.id;
}

export function normalizeSettings(input: AppSettings): AppSettings {
  const displayName = clampText(input.displayName, 24) || DEFAULT_SETTINGS.displayName;
  const themeImage = sanitizeThemeImage(input.themeImage);
  return {
    gitRemoteUrl: input.gitRemoteUrl.trim(),
    gitBranch: input.gitBranch.trim() || "main",
    autoSync: input.autoSync,
    syncIntervalMinutes: normalizeSyncIntervalMinutes(input.syncIntervalMinutes),
    displayName,
    subtitle: clampText(input.subtitle, 40),
    avatarText: normalizeAvatarText(input.avatarText, displayName),
    avatarColor: normalizeColorId(input.avatarColor),
    dataDir: input.dataDir.trim(),
    themeMode: input.themeMode === "image" ? "image" : "solid",
    themeColor: normalizeThemeColorId(input.themeColor),
    themeImage,
    themeImageHistory: sanitizeThemeImageHistory(input.themeImageHistory).filter(
      (item) => item !== themeImage,
    ),
    themeImageScrim: normalizeThemeImageScrim(input.themeImageScrim),
    fontFamily: sanitizeFontFamily(input.fontFamily),
    fontSize: normalizeFontSize(input.fontSize),
    fontBold: input.fontBold === true,
    fontItalic: input.fontItalic === true,
  };
}

/** 序列化需要同步到 Git 的本地配置（不含设备相关的仓库地址、分支、数据目录、自动同步开关与同步间隔） */
export function buildSyncSettingsJson(settings: AppSettings): string {
  const config = normalizeSettings(settings);
  return JSON.stringify({
    displayName: config.displayName,
    subtitle: config.subtitle,
    avatarText: config.avatarText,
    avatarColor: config.avatarColor,
    themeMode: config.themeMode,
    themeColor: config.themeColor,
    themeImage: config.themeImage,
    themeImageHistory: config.themeImageHistory,
    themeImageScrim: config.themeImageScrim,
    fontFamily: config.fontFamily,
    fontSize: config.fontSize,
    fontBold: config.fontBold,
    fontItalic: config.fontItalic,
  });
}

/** 合并远端配置与本机连接配置：保留本机仓库地址、分支、数据目录、自动同步开关与同步间隔 */
export function mergeRemoteSettingsJson(raw: string, local: AppSettings): AppSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("远端配置数据格式无法识别");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("远端配置数据格式无法识别");
  }
  const remote = sanitizeSettings(parsed);
  return normalizeSettings({
    ...remote,
    gitRemoteUrl: local.gitRemoteUrl,
    gitBranch: local.gitBranch,
    dataDir: local.dataDir,
    autoSync: local.autoSync,
    syncIntervalMinutes: local.syncIntervalMinutes,
  });
}

export function validateDataDir(dataDir: string): string | null {
  const dir = dataDir.trim();
  if (!dir) return null;
  if (dir.includes("\0")) return "数据目录包含无效字符";
  const absolute = dir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(dir);
  if (!absolute) {
    return "数据目录请填写绝对路径，例如 /Users/you/Documents/task-list-data";
  }
  return null;
}

/** 校验设置页输入的同步间隔（分钟），空值或越界返回提示文案 */
export function validateSyncIntervalInput(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return `同步时间间隔请填写 ${MIN_SYNC_INTERVAL_MINUTES}–${MAX_SYNC_INTERVAL_MINUTES} 之间的整数（分钟）`;
  }
  const minutes = Number(trimmed);
  if (
    !Number.isFinite(minutes) ||
    minutes < MIN_SYNC_INTERVAL_MINUTES ||
    minutes > MAX_SYNC_INTERVAL_MINUTES
  ) {
    return `同步时间间隔需在 ${MIN_SYNC_INTERVAL_MINUTES}–${MAX_SYNC_INTERVAL_MINUTES} 分钟之间`;
  }
  return null;
}

export function validateGitConfig(remoteUrl: string, branch: string): string | null {
  const url = remoteUrl.trim();
  if (!url) return "请填写 Git 仓库地址";
  if (url.startsWith("-") || /\s/.test(url)) return "Git 仓库地址格式无效";
  const allowed = ["https://", "http://", "ssh://", "git@", "file://"];
  if (!allowed.some((prefix) => url.startsWith(prefix))) {
    return "Git 仓库地址需以 https://、ssh://、git@ 或 file:// 开头";
  }
  const b = branch.trim();
  if (!b) return "分支名不能为空";
  if (b.startsWith("-") || b.startsWith("/") || b.includes("..") || /[\s~^:\\]/.test(b)) {
    return "分支名包含无效字符";
  }
  return null;
}
