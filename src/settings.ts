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

/** 主题纯色色板：柔和色调在白色毛玻璃面板下仍保持文字高对比度 */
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
];

/** 背景图片以 base64 Data URL 形式随设置保存，限制大小避免设置文件膨胀 */
export const MAX_THEME_IMAGE_LENGTH = 4_000_000;
const THEME_IMAGE_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

export function getThemeColor(id: string): ThemeColorOption {
  return THEME_COLORS.find((item) => item.id === id) ?? DEFAULT_THEME_COLOR;
}

export function sanitizeThemeImage(value: unknown): string {
  if (typeof value !== "string") return "";
  if (value.length > MAX_THEME_IMAGE_LENGTH) return "";
  return THEME_IMAGE_PATTERN.test(value) ? value : "";
}

export interface AppSettings extends ProfileSettings {
  gitRemoteUrl: string;
  gitBranch: string;
  autoSync: boolean;
  /** 任务数据本地目录；空字符串表示使用应用默认数据目录 */
  dataDir: string;
  /** 主题模式：纯色背景或背景图片 */
  themeMode: ThemeMode;
  /** 纯色主题的色板 id */
  themeColor: string;
  /** 背景图片 Data URL；空字符串表示未设置 */
  themeImage: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  gitRemoteUrl: "",
  gitBranch: "main",
  autoSync: true,
  displayName: "我的待办",
  subtitle: "To Do 风格任务清单",
  avatarText: "我",
  avatarColor: "blue",
  dataDir: "",
  themeMode: "solid",
  themeColor: DEFAULT_THEME_COLOR.id,
  themeImage: "",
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
  return {
    gitRemoteUrl: typeof raw.gitRemoteUrl === "string" ? raw.gitRemoteUrl.trim() : "",
    gitBranch: branch || "main",
    autoSync: raw.autoSync !== false,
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
    themeImage: sanitizeThemeImage(raw.themeImage),
  };
}

function normalizeThemeColorId(value: unknown): string {
  return typeof value === "string" && THEME_COLORS.some((item) => item.id === value)
    ? value
    : DEFAULT_THEME_COLOR.id;
}

export function normalizeSettings(input: AppSettings): AppSettings {
  const displayName = clampText(input.displayName, 24) || DEFAULT_SETTINGS.displayName;
  return {
    gitRemoteUrl: input.gitRemoteUrl.trim(),
    gitBranch: input.gitBranch.trim() || "main",
    autoSync: input.autoSync,
    displayName,
    subtitle: clampText(input.subtitle, 40),
    avatarText: normalizeAvatarText(input.avatarText, displayName),
    avatarColor: normalizeColorId(input.avatarColor),
    dataDir: input.dataDir.trim(),
    themeMode: input.themeMode === "image" ? "image" : "solid",
    themeColor: normalizeThemeColorId(input.themeColor),
    themeImage: sanitizeThemeImage(input.themeImage),
  };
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
