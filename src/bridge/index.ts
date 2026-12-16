/**
 * 原生桥接入口。
 *
 * 上层只和 `bridge` 这个类型化门面打交道：
 * - 在 Tauri 中走 `invoke` 调 Rust 命令
 * - 在浏览器里自动降级到 `mock.ts` 的模拟实现
 * - 所有失败都会被归一成 `BridgeError`
 */
import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { BridgeError } from "./errors";
import { mockInvoke, mockOnTick } from "./mock";
import { OPEN_SETTINGS_EVENT, TICK_EVENT } from "./types";
import type { NativeArgs, NativeCommandName, NativeResult, TickPayload } from "./types";

/** 是否运行在 Tauri WebView 里（Tauri 2 会注入 __TAURI_INTERNALS__） */
export const isTauri: boolean =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function callCommand<K extends NativeCommandName>(
  command: K,
  args: NativeArgs<K>,
): Promise<NativeResult<K>> {
  try {
    if (!isTauri) {
      return await mockInvoke(command, args);
    }
    return await invoke<NativeResult<K>>(command, args as InvokeArgs | undefined);
  } catch (raw) {
    throw BridgeError.from(command, raw);
  }
}

/** 订阅 Rust 侧推送的 `bridge://tick` 事件，返回取消订阅函数 */
export async function onTick(listener: (payload: TickPayload) => void): Promise<UnlistenFn> {
  if (!isTauri) {
    return mockOnTick(listener);
  }
  return listen<TickPayload>(TICK_EVENT, (event) => {
    listener(event.payload);
  });
}

/** 订阅原生菜单「设置…」事件，返回取消订阅函数 */
export async function onOpenSettings(listener: () => void): Promise<UnlistenFn> {
  if (!isTauri) {
    return () => {};
  }
  return listen(OPEN_SETTINGS_EVENT, () => {
    listener();
  });
}

/** 业务门面：调用点不必记 Rust 的 snake_case 命令名 */
export const bridge = {
  isTauri,
  greet: (name: string) => callCommand("greet", { name }),
  systemInfo: () => callCommand("system_info", undefined),
  sumNumbers: (values: number[]) => callCommand("sum_numbers", { values }),
  startTicker: (intervalMs: number, times: number) =>
    callCommand("start_ticker", { intervalMs, times }),
  loadTodoState: () => callCommand("load_todo_state", undefined),
  saveTodoState: (stateJson: string) => callCommand("save_todo_state", { stateJson }),
  loadAppSettings: () => callCommand("load_app_settings", undefined),
  saveAppSettings: (settingsJson: string) =>
    callCommand("save_app_settings", { settingsJson }),
  saveThemeImage: (dataUrl: string) => callCommand("save_theme_image", { dataUrl }),
  loadThemeImage: (imageRef: string) =>
    callCommand("load_theme_image", { imageRef }),
  deleteThemeImage: (imageRef: string) =>
    callCommand("delete_theme_image", { imageRef }),
  listSystemFonts: () => callCommand("list_system_fonts", undefined),
  setCompactWindowMode: (enabled: boolean) =>
    callCommand("set_compact_window_mode", { enabled }),
  startMainWindowDrag: () => callCommand("start_main_window_drag", undefined),
  gitPullTodoState: (remoteUrl: string, branch: string) =>
    callCommand("git_pull_todo_state", { remoteUrl, branch }),
  gitPullAppSettings: (remoteUrl: string, branch: string) =>
    callCommand("git_pull_app_settings", { remoteUrl, branch }),
  gitPushTodoState: (remoteUrl: string, branch: string, stateJson: string, settingsJson: string | null) =>
    callCommand("git_push_todo_state", { remoteUrl, branch, stateJson, settingsJson }),
  gitPullTeamState: (remoteUrl: string, branch: string) =>
    callCommand("git_pull_team_state", { remoteUrl, branch }),
  gitPushTeamState: (remoteUrl: string, branch: string, stateJson: string) =>
    callCommand("git_push_team_state", { remoteUrl, branch, stateJson }),
  gitCheckCredentials: (remoteUrl: string) =>
    callCommand("git_check_credentials", { remoteUrl }),
  gitStoreCredentials: (remoteUrl: string, username: string, password: string) =>
    callCommand("git_store_credentials", { remoteUrl, username, password }),
  gitRemoteRevision: (remoteUrl: string, branch: string, scope: "personal" | "team") =>
    callCommand("git_remote_revision", { remoteUrl, branch, scope }),
  onTick,
  onOpenSettings,
} as const;

export { BridgeError } from "./errors";
export type { BridgeErrorCode } from "./errors";
export type {
  GitCredentialStatus,
  GitPushResult,
  GitRemoteRevision,
  NativeCommandName,
  SystemInfo,
  TickPayload,
} from "./types";
