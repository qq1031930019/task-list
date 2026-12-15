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

export interface AppSettings extends ProfileSettings {
  gitRemoteUrl: string;
  gitBranch: string;
  autoSync: boolean;
  /** 任务数据本地目录；空字符串表示使用应用默认数据目录 */
  dataDir: string;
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
  };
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
