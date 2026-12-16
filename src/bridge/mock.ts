/**
 * 浏览器模拟层：`npm run dev` 直接用浏览器打开时没有 Rust 进程，
 * 这里按同样的命令签名返回假数据，保证 UI 与类型契约仍可调试。
 */
import { COMMON_FONT_FAMILIES } from "../settings";
import type { NativeArgs, NativeCommandName, NativeResult, TickPayload } from "./types";

type TickListener = (payload: TickPayload) => void;

const tickListeners = new Set<TickListener>();

function emitTick(payload: TickPayload): void {
  for (const listener of tickListeners) {
    listener(payload);
  }
}

/** 与 `bridge.onTick` 相同的订阅语义，返回取消订阅函数 */
export function mockOnTick(listener: TickListener): () => void {
  tickListeners.add(listener);
  return () => {
    tickListeners.delete(listener);
  };
}

const TODO_STORAGE_KEY = "task-list.todo-state";
const SETTINGS_STORAGE_KEY = "task-list.settings";
const THEME_IMAGE_REF_PATTERN =
  /^theme-images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/;

function themeImageStorageKey(imageRef: string): string {
  return `task-list.theme-image:${imageRef}`;
}

function assertThemeImageRef(imageRef: string): void {
  if (imageRef.includes("..") || !THEME_IMAGE_REF_PATTERN.test(imageRef)) {
    throw "背景图片引用格式无效";
  }
}

/** 把旧项目名 dev-box.* 的浏览器本地存储迁移到 task-list.*，避免预览数据丢失 */
function migrateLegacyStorage(): void {
  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith("dev-box.")) legacyKeys.push(key);
    }
    for (const legacyKey of legacyKeys) {
      const nextKey = legacyKey.replace(/^dev-box\./, "task-list.");
      const value = window.localStorage.getItem(legacyKey);
      if (value !== null && window.localStorage.getItem(nextKey) === null) {
        window.localStorage.setItem(nextKey, value);
      }
    }
  } catch {
    // 存储不可用时忽略迁移
  }
}

migrateLegacyStorage();

function isAbsolutePath(dir: string): boolean {
  return dir.startsWith("/") || /^[A-Za-z]:[\\/]/.test(dir);
}

/** 根据已保存设置中的 dataDir 推导浏览器模拟存储 key */
function activeTodoStorageKey(): string {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { dataDir?: unknown };
      if (typeof parsed.dataDir === "string" && parsed.dataDir.trim()) {
        return `${TODO_STORAGE_KEY}:${parsed.dataDir.trim()}`;
      }
    }
  } catch {
    // 设置损坏时回退默认存储 key
  }
  return TODO_STORAGE_KEY;
}

function validateGitConfig(remoteUrl: string, branch: string): void {
  const url = remoteUrl.trim();
  if (!url) throw "Git 仓库地址不能为空";
  const allowed = ["https://", "http://", "ssh://", "git@", "file://"];
  if (url.startsWith("-") || /\s/.test(url) || !allowed.some((prefix) => url.startsWith(prefix))) {
    throw "Git 仓库地址格式无效";
  }
  const b = branch.trim();
  if (!b) throw "分支名不能为空";
  if (b.startsWith("-") || b.startsWith("/") || b.includes("..") || /[\s~^:\\]/.test(b)) {
    throw "分支名包含无效字符";
  }
}

function gitRemoteKey(remoteUrl: string, branch: string): string {
  return `task-list.git-remote:${remoteUrl.trim()}#${branch.trim()}`;
}

function gitRemoteSettingsKey(remoteUrl: string, branch: string): string {
  return `task-list.git-remote-settings:${remoteUrl.trim()}#${branch.trim()}`;
}

function gitTeamKey(remoteUrl: string, branch: string): string {
  return `task-list.team-remote:${remoteUrl.trim()}#${branch.trim()}`;
}

interface MockRemoteAuth {
  protocol: "https" | "http" | "ssh" | "file";
  host: string;
}

function parseRemoteAuth(remoteUrl: string): MockRemoteAuth {
  const url = remoteUrl.trim();
  if (url.startsWith("file://")) return { protocol: "file", host: "" };
  const schemeMatch = /^(https?|ssh):\/\/(?:[^@/]*@)?([^/]+)/i.exec(url);
  if (schemeMatch) {
    const protocol = (schemeMatch[1] ?? "https").toLowerCase() as MockRemoteAuth["protocol"];
    return { protocol, host: schemeMatch[2] ?? "" };
  }
  const scpMatch = /^[^@\s]+@([^:/\s]+):/.exec(url);
  if (scpMatch) return { protocol: "ssh", host: scpMatch[1] ?? "" };
  return { protocol: "https", host: url };
}

function gitCredentialKey(protocol: string, host: string): string {
  return `task-list.git-credential:${protocol}//${host}`;
}

/** 根据远端模拟数据内容生成稳定的短哈希，作为远端提交标识 */
function hashRevision(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function readMockCredential(
  protocol: string,
  host: string,
): { username: string; password: string } | null {
  try {
    const raw = window.localStorage.getItem(gitCredentialKey(protocol, host));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { username?: unknown; password?: unknown };
    if (typeof parsed.username !== "string" || typeof parsed.password !== "string") return null;
    if (!parsed.username || !parsed.password) return null;
    return { username: parsed.username, password: parsed.password };
  } catch {
    return null;
  }
}

type MockHandlers = {
  [K in NativeCommandName]: (args: NativeArgs<K>) => Promise<NativeResult<K>>;
};

const handlers: MockHandlers = {
  greet: async ({ name }) => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      // 故意和 Rust 一样 reject 一个字符串，用来验证错误归一逻辑
      throw "name 不能为空";
    }
    return `你好，${trimmed}！（浏览器模拟数据）`;
  },

  system_info: async () => ({
    appName: "任务清单（浏览器预览）",
    appVersion: "0.1.0",
    os: navigator.platform || "browser",
    arch: "unknown",
    family: "web",
    hostname: window.location.hostname || null,
    pid: 0,
  }),

  set_compact_window_mode: async () => null,

  start_main_window_drag: async () => null,

  sum_numbers: async ({ values }) => {
    if (values.length > 10_000) {
      throw "values 最多 10000 个";
    }
    return values.reduce((total, value) => total + value, 0);
  },

  start_ticker: async ({ intervalMs, times }) => {
    if (times <= 0 || times > 1_000) {
      throw "times 必须在 1..=1000 之间";
    }
    const interval = Math.min(Math.max(intervalMs, 50), 5_000);

    let seq = 0;
    const timer = window.setInterval(() => {
      seq += 1;
      emitTick({ seq, total: times, tsMs: Date.now() });
      if (seq >= times) {
        window.clearInterval(timer);
      }
    }, interval);

    return null;
  },

  load_todo_state: async () => {
    try {
      return window.localStorage.getItem(activeTodoStorageKey());
    } catch {
      return null;
    }
  },

  save_todo_state: async ({ stateJson }) => {
    try {
      window.localStorage.setItem(activeTodoStorageKey(), stateJson);
    } catch {
      throw "浏览器本地存储写入失败";
    }
    return null;
  },

  load_app_settings: async () => {
    try {
      return window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    } catch {
      return null;
    }
  },

  save_app_settings: async ({ settingsJson }) => {
    try {
      const parsed = JSON.parse(settingsJson) as { dataDir?: unknown };
      const dir = typeof parsed.dataDir === "string" ? parsed.dataDir.trim() : "";
      if (dir && !isAbsolutePath(dir)) {
        throw "数据目录必须是绝对路径";
      }
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, settingsJson);
    } catch (error) {
      if (typeof error === "string") throw error;
      throw "浏览器本地存储写入失败";
    }
    return null;
  },

  save_theme_image: async ({ dataUrl }) => {
    const match = /^data:image\/(jpeg|jpg|png|webp);base64,/.exec(dataUrl.trim());
    if (!match) throw "图片数据格式无效";
    const subtype = match[1];
    const ext = subtype === "png" ? "png" : subtype === "webp" ? "webp" : "jpg";
    const ref = `theme-images/img-${hashRevision(dataUrl)}-${dataUrl.length.toString(16)}.${ext}`;
    try {
      window.localStorage.setItem(themeImageStorageKey(ref), dataUrl);
    } catch {
      throw "浏览器模拟背景图片保存失败";
    }
    return ref;
  },

  load_theme_image: async ({ imageRef }) => {
    assertThemeImageRef(imageRef);
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(themeImageStorageKey(imageRef));
    } catch {
      throw "浏览器模拟背景图片读取失败";
    }
    if (!raw) throw "背景图片文件不存在，请重新上传";
    return raw;
  },

  delete_theme_image: async ({ imageRef }) => {
    assertThemeImageRef(imageRef);
    try {
      window.localStorage.removeItem(themeImageStorageKey(imageRef));
    } catch {
      // 存储不可用时忽略删除失败
    }
    return null;
  },

  list_system_fonts: async () => [...COMMON_FONT_FAMILIES],

  git_pull_todo_state: async ({ remoteUrl, branch }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      return window.localStorage.getItem(gitRemoteKey(remoteUrl, branch));
    } catch {
      throw "浏览器模拟远端读取失败";
    }
  },

  git_pull_app_settings: async ({ remoteUrl, branch }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      return window.localStorage.getItem(gitRemoteSettingsKey(remoteUrl, branch));
    } catch {
      throw "浏览器模拟远端读取失败";
    }
  },

  git_push_todo_state: async ({ remoteUrl, branch, stateJson, settingsJson }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      const key = gitRemoteKey(remoteUrl, branch);
      const settingsKey = gitRemoteSettingsKey(remoteUrl, branch);
      const previous = window.localStorage.getItem(key);
      const previousSettings = window.localStorage.getItem(settingsKey);
      const hasSettings = typeof settingsJson === "string";
      const settingsChanged = hasSettings && previousSettings !== settingsJson;
      if (previous === stateJson && !settingsChanged) {
        return { updated: false, commit: null };
      }
      if (previous !== stateJson) {
        window.localStorage.setItem(key, stateJson);
      }
      if (settingsChanged && typeof settingsJson === "string") {
        window.localStorage.setItem(settingsKey, settingsJson);
      }
      return { updated: true, commit: "mock" };
    } catch {
      throw "浏览器模拟远端写入失败";
    }
  },

  git_pull_team_state: async ({ remoteUrl, branch }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      return window.localStorage.getItem(gitTeamKey(remoteUrl, branch));
    } catch {
      throw "浏览器模拟团队仓库读取失败";
    }
  },

  git_push_team_state: async ({ remoteUrl, branch, stateJson }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      const key = gitTeamKey(remoteUrl, branch);
      const previous = window.localStorage.getItem(key);
      if (previous === stateJson) {
        return { updated: false, commit: null };
      }
      window.localStorage.setItem(key, stateJson);
      return { updated: true, commit: "mock" };
    } catch {
      throw "浏览器模拟团队仓库写入失败";
    }
  },

  git_check_credentials: async ({ remoteUrl }) => {
    validateGitConfig(remoteUrl, "main");
    const { protocol, host } = parseRemoteAuth(remoteUrl);
    if (protocol === "file") {
      return { authenticated: true, protocol, host, username: null, message: null };
    }
    if (protocol === "ssh") {
      return {
        authenticated: false,
        protocol,
        host,
        username: "git",
        message: "浏览器预览不支持 SSH 登录检测，请改用 HTTPS 地址",
      };
    }
    const saved = readMockCredential(protocol, host);
    if (saved) {
      return {
        authenticated: true,
        protocol,
        host,
        username: saved.username,
        message: null,
      };
    }
    return {
      authenticated: false,
      protocol,
      host,
      username: null,
      message: `本地未找到 ${host} 的 Git 登录凭证`,
    };
  },

  git_store_credentials: async ({ remoteUrl, username, password }) => {
    validateGitConfig(remoteUrl, "main");
    const { protocol, host } = parseRemoteAuth(remoteUrl);
    if (protocol !== "https" && protocol !== "http") {
      throw "仅 HTTPS/HTTP 仓库支持账号密码登录";
    }
    const trimmedUsername = username.trim();
    if (!trimmedUsername) throw "请填写 Git 用户名";
    if (!password) throw "请填写密码或个人访问令牌";
    try {
      window.localStorage.setItem(
        gitCredentialKey(protocol, host),
        JSON.stringify({ username: trimmedUsername, password }),
      );
    } catch {
      throw "浏览器模拟凭证保存失败";
    }
    return {
      authenticated: true,
      protocol,
      host,
      username: trimmedUsername,
      message: null,
    };
  },

  git_remote_revision: async ({ remoteUrl, branch, scope }) => {
    validateGitConfig(remoteUrl, branch);
    try {
      if (scope === "team") {
        const value = window.localStorage.getItem(gitTeamKey(remoteUrl, branch));
        return value === null
          ? { exists: false, commit: null }
          : { exists: true, commit: hashRevision(value) };
      }
      const stateValue = window.localStorage.getItem(gitRemoteKey(remoteUrl, branch));
      const settingsValue = window.localStorage.getItem(gitRemoteSettingsKey(remoteUrl, branch));
      if (stateValue === null && settingsValue === null) {
        return { exists: false, commit: null };
      }
      return {
        exists: true,
        commit: hashRevision(`${stateValue ?? ""}\n${settingsValue ?? ""}`),
      };
    } catch {
      throw "浏览器模拟远端读取失败";
    }
  },
};

export async function mockInvoke<K extends NativeCommandName>(
  command: K,
  args: NativeArgs<K>,
): Promise<NativeResult<K>> {
  const handler = handlers[command] as (input: NativeArgs<K>) => Promise<NativeResult<K>>;
  return handler(args);
}
