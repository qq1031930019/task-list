# 任务清单 · Tauri 桌面应用

## Introduction

**Task List** is a Microsoft To Do–style desktop task manager built with **Tauri 2**, **React 19**, **TypeScript (Vite)**, and **Rust**. It offers smart views (*My Day*, *Important*, *Planned*, *All*), custom color-coded lists, tasks with notes, checklist steps, and due dates, plus a compact focus mode, undoable deletion (`Cmd/Ctrl+Z`), and full keyboard shortcuts.

The project's centerpiece is a **type-safe Rust ↔ TypeScript bridge**: every native command is declared once in a shared contract (`src/bridge/types.ts`) and mirrored by a typed facade, so calling native functionality requires no hard-coded command names and all failures are normalized into a single `BridgeError`. Rust handles atomic JSON persistence, custom data-directory switching, native menus, and optional Git-based sync (push/pull with debounced auto-sync). A browser mock of the bridge lets you develop the UI with `npm run dev` alone.

## 简介

Tauri 2 + React 19 + TypeScript (Vite)，项目名 `task-list`，Microsoft To Do 风格的任务清单应用，核心是 **Rust ↔ TypeScript 的类型安全桥接层**：
Rust 命令的入参/返回值在 TS 侧有唯一一份契约，调用点不用记命令名，错误统一收敛为 `BridgeError`。

## 目录结构

```
.
├── src/                      # 前端
│   ├── bridge/               # ★ 原生桥接层
│   │   ├── types.ts          #   命令表 + DTO 镜像（唯一事实来源）
│   │   ├── errors.ts         #   BridgeError：Rust Err / 异常归一
│   │   ├── mock.ts           #   浏览器降级实现（npm run dev 用）
│   │   └── index.ts          #   callCommand / onTick / bridge 门面
│   ├── App.tsx               # 4 个命令 + 事件推送的演示 UI
│   └── main.tsx
├── src-tauri/                # 原生侧
│   ├── src/lib.rs            # ★ 全部 #[tauri::command] + 事件 emit
│   ├── src/main.rs
│   ├── capabilities/default.json
│   └── tauri.conf.json
└── vite.config.ts            # 固定 1420 端口给 tauri dev 用
```

## 命令速查

| 脚本 | 作用 |
| --- | --- |
| `npm run dev` | 只跑前端（浏览器里走 `bridge/mock.ts` 模拟数据） |
| `npm run tauri dev` | 启动 Tauri 窗口（真实 Rust 命令） |
| `npm run typecheck` | `tsc --noEmit` 纯类型检查 |
| `npm run build` | 类型检查 + 前端产物到 `dist/` |
| `npm run tauri build` | 打包 macOS/Windows/Linux 安装包（首次需编译 Rust，较慢） |

## 环境要求

- Node 18+ / npm（已验证 Node 22）
- Rust stable（已验证 1.100.1）+ Xcode Command Line Tools（macOS，已安装）
- 当前机器的 Rust 由 **Homebrew rustup** 提供（`/opt/homebrew/opt/rustup/bin/{cargo,rustc}`），toolchain 实际装在 `~/.rustup`

如果出现 `error: missing manifest in toolchain 'stable-aarch64-apple-darwin'`（安装中断导致），修复方式：

```bash
rustup toolchain uninstall stable-aarch64-apple-darwin
rustup toolchain install stable-aarch64-apple-darwin --profile minimal
rustup default stable-aarch64-apple-darwin
rustup component add rustfmt clippy
cargo -V && rustc -V
```

## 已有的原生命令

| 命令（Rust fn） | TS 门面 | 入参 | 返回 |
| --- | --- | --- | --- |
| `greet` | `bridge.greet(name)` | `{ name }` | `string`，名字为空时 `Err` |
| `system_info` | `bridge.systemInfo()` | — | `SystemInfo` |
| `sum_numbers` | `bridge.sumNumbers(values)` | `{ values: number[] }` | `number` |
| `start_ticker` | `bridge.startTicker(ms, times)` | `{ intervalMs, times }` | `null`，并持续 `emit("bridge://tick")` |

> 参数命名：TS 侧写 camelCase（`intervalMs`），Tauri 自动映射到 Rust 的 snake_case（`interval_ms`）。
> 返回值命名：Rust 结构体带 `#[serde(rename_all = "camelCase")]`，字段与 `src/bridge/types.ts` 一一对齐。

## 新增一个原生命令（三步）

1. `src-tauri/src/lib.rs` 写命令并登记：

```rust
#[tauri::command]
fn read_env(key: String) -> Result<String, String> {
    std::env::var(&key).map_err(|_| format!("环境变量 {key} 不存在"))
}

// 在 generate_handler![...] 里追加 read_env
```

2. `src/bridge/types.ts` 的命令表加一行（名字必须与 Rust fn 一致）：

```ts
read_env: { args: { key: string }; result: string };
```

3. `src/bridge/index.ts` 的门面加方法，`mock.ts` 可选择性补一个浏览器实现：

```ts
readEnv: (key: string) => callCommand("read_env", { key }),
```

UI 里 `bridge.readEnv("HOME")` 即可，全程有类型提示，写错命令名/参数会在编译期报错。

## IDE

- VS Code / Qoder + [Tauri 插件](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
- 打开 `src-tauri/src/lib.rs` 前先装好 Rust，否则 rust-analyzer 会报一堆找不到 crate。
