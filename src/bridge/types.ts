/**
 * 桥接协议：Rust 侧 DTO / 命令签名在 TypeScript 中的镜像。
 *
 * Rust 结构体带 `#[serde(rename_all = "camelCase")]`，所以这里字段一律 camelCase；
 * 命令参数同理——TS 侧写 camelCase，Tauri 自动映射到 Rust 的 snake_case 形参。
 */

export interface SystemInfo {
  appName: string;
  appVersion: string;
  os: string;
  arch: string;
  family: string;
  hostname: string | null;
  pid: number;
}

export interface TickPayload {
  seq: number;
  total: number;
  tsMs: number;
}

export interface GitPushResult {
  updated: boolean;
  commit: string | null;
}

/** Git 远端分支当前提交信息，用于判断远端是否有新变更 */
export interface GitRemoteRevision {
  exists: boolean;
  commit: string | null;
}

/** 本地 Git 登录凭证检测结果 */
export interface GitCredentialStatus {
  authenticated: boolean;
  protocol: "https" | "http" | "ssh" | "file";
  host: string;
  username: string | null;
  message: string | null;
}

/**
 * 命令表：key 必须与 Rust `generate_handler![]` 里的 fn 名完全一致。
 * 新增一个原生命令 = 这里加一行 + `bridge` 门面加一个方法。
 */
export interface NativeCommands {
  greet: { args: { name: string }; result: string };
  system_info: { args: undefined; result: SystemInfo };
  sum_numbers: { args: { values: number[] }; result: number };
  start_ticker: { args: { intervalMs: number; times: number }; result: null };
  /** 读取任务数据 JSON；首次启动返回 null */
  load_todo_state: { args: undefined; result: string | null };
  /** 整体保存任务数据 JSON（Rust 侧原子写入应用数据目录） */
  save_todo_state: { args: { stateJson: string }; result: null };
  /** 读取本地设置 JSON；未设置过返回 null */
  load_app_settings: { args: undefined; result: string | null };
  /** 保存设置 JSON（应用数据目录 settings.json） */
  save_app_settings: { args: { settingsJson: string }; result: null };
  /** 保存背景图片（Data URL）到本地 theme-images/ 目录，返回 settings.json 中的相对引用 */
  save_theme_image: { args: { dataUrl: string }; result: string };
  /** 按相对引用读取背景图片，返回 Data URL 供界面渲染 */
  load_theme_image: { args: { imageRef: string }; result: string };
  /** 删除不再使用的背景图片文件 */
  delete_theme_image: { args: { imageRef: string }; result: null };
  /** 读取本机已安装字体族名称列表 */
  list_system_fonts: { args: undefined; result: string[] };
  /** 切换主窗口精简模式外观与窗口尺寸：隐藏标题栏并缩到最小窗口尺寸 */
  set_compact_window_mode: { args: { enabled: boolean }; result: null };
  /** 开始拖动主窗口（隐藏标题栏后的自定义拖动区域使用） */
  start_main_window_drag: { args: undefined; result: null };
  /** 从 Git 远端读取 todo-state.json；远端无数据时返回 null */
  git_pull_todo_state: { args: { remoteUrl: string; branch: string }; result: string | null };
  /** 从 Git 远端读取同步配置 settings.json；远端无配置时返回 null */
  git_pull_app_settings: { args: { remoteUrl: string; branch: string }; result: string | null };
  /** 将当前任务数据与本地配置提交并推送到 Git 远端 */
  git_push_todo_state: {
    args: { remoteUrl: string; branch: string; stateJson: string; settingsJson: string | null };
    result: GitPushResult;
  };
  /** 从 Git 远端读取团队任务清单；远端无团队清单时返回 null */
  git_pull_team_state: { args: { remoteUrl: string; branch: string }; result: string | null };
  /** 将团队任务清单提交并推送到 Git 远端 */
  git_push_team_state: {
    args: { remoteUrl: string; branch: string; stateJson: string };
    result: GitPushResult;
  };
  /** 检测本机是否已有该 Git 仓库的登录凭证 */
  git_check_credentials: { args: { remoteUrl: string }; result: GitCredentialStatus };
  /** 保存 Git 账号密码/令牌到本机凭证管理器，并验证是否可用 */
  git_store_credentials: {
    args: { remoteUrl: string; username: string; password: string };
    result: GitCredentialStatus;
  };
  /** 读取 Git 远端分支当前提交，用于定时检查远端是否有变更 */
  git_remote_revision: {
    args: { remoteUrl: string; branch: string; scope: "personal" | "team" };
    result: GitRemoteRevision;
  };
}

export type NativeCommandName = keyof NativeCommands;
export type NativeArgs<K extends NativeCommandName> = NativeCommands[K]["args"];
export type NativeResult<K extends NativeCommandName> = NativeCommands[K]["result"];

/** 与 Rust 中 `TICK_EVENT` 保持一致 */
export const TICK_EVENT = "bridge://tick" as const;

/** 与 Rust 中 `OPEN_SETTINGS_EVENT` 保持一致 */
export const OPEN_SETTINGS_EVENT = "app://open-settings" as const;
