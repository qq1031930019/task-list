//! Tauri 原生桥接层：所有暴露给前端的命令都集中在这里。
//!
//! 约定：
//! - 命令名（fn 名）与前端 `src/bridge/types.ts` 中的 `NativeCommands` 一一对应
//! - 参数在 JS 侧使用 camelCase，Tauri 会自动映射到 Rust 的 snake_case 参数
//! - 返回 `Result<T, String>` 时，`Err` 会以 Promise reject 的形式抛到前端

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::menu::{
    AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager};

/// Rust → 前端的事件名，前端在 `src/bridge/index.ts` 中订阅
pub const TICK_EVENT: &str = "bridge://tick";

/// 原生菜单「设置…」触发的事件，前端订阅后打开设置页
pub const OPEN_SETTINGS_EVENT: &str = "app://open-settings";

/// 原生菜单中「设置…」菜单项的 id
const SETTINGS_MENU_ID: &str = "app-settings";

/// 系统信息 DTO（serde 重命名为 camelCase，直接对齐 TS 类型）
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub app_name: String,
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub family: String,
    pub hostname: Option<String>,
    pub pid: u32,
}

/// 事件负载 DTO
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TickPayload {
    pub seq: u32,
    pub total: u32,
    pub ts_ms: u64,
}

#[tauri::command]
fn greet(name: String) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("name 不能为空".to_string());
    }
    Ok(format!("你好，{name}！这条字符串来自 Rust。"))
}

#[tauri::command]
fn system_info(app: AppHandle) -> SystemInfo {
    let pkg = app.package_info();

    SystemInfo {
        app_name: pkg.name.clone(),
        app_version: pkg.version.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        family: std::env::consts::FAMILY.to_string(),
        hostname: std::env::var("HOSTNAME")
            .ok()
            .or_else(|| std::env::var("COMPUTERNAME").ok()),
        pid: std::process::id(),
    }
}

#[tauri::command]
fn sum_numbers(values: Vec<f64>) -> Result<f64, String> {
    if values.len() > 10_000 {
        return Err("values 最多 10000 个".to_string());
    }
    Ok(values.iter().sum())
}

/// 启动一个后台线程，按间隔向所有窗口推送 `bridge://tick` 事件，
/// 用来演示 Rust → TS 的单向推送（前端通过 `listen` 订阅）。
#[tauri::command]
fn start_ticker(app: AppHandle, interval_ms: u64, times: u32) -> Result<(), String> {
    if times == 0 || times > 1_000 {
        return Err("times 必须在 1..=1000 之间".to_string());
    }

    let interval = interval_ms.clamp(50, 5_000);

    std::thread::spawn(move || {
        for seq in 1..=times {
            std::thread::sleep(Duration::from_millis(interval));
            let payload = TickPayload {
                seq,
                total: times,
                ts_ms: now_ms(),
            };
            // 前端已销毁时 emit 会失败，直接结束线程
            if app.emit(TICK_EVENT, payload).is_err() {
                break;
            }
        }
    });

    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 应用默认数据目录下的文件路径
fn app_data_file(app: &AppHandle, file_name: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位应用数据目录: {err}"))?;
    Ok(dir.join(file_name))
}

/// 校验本地数据目录配置；空字符串表示使用应用默认数据目录
fn validate_data_dir(raw: &str) -> Result<Option<PathBuf>, String> {
    let dir = raw.trim();
    if dir.is_empty() {
        return Ok(None);
    }
    if dir.contains('\0') {
        return Err("数据目录包含无效字符".to_string());
    }
    let path = PathBuf::from(dir);
    if !path.is_absolute() {
        return Err("数据目录必须是绝对路径".to_string());
    }
    if path.exists() && !path.is_dir() {
        return Err("数据目录路径不是文件夹".to_string());
    }
    Ok(Some(path))
}

/// 解析当前生效的数据目录：设置中配置了 dataDir 则使用它，否则回落默认数据目录
fn configured_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let fallback = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位应用数据目录: {err}"))?;
    let path = settings_path(app)?;
    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return Ok(fallback),
    };
    let parsed: serde_json::Value = match serde_json::from_str(&content) {
        Ok(value) => value,
        Err(_) => return Ok(fallback),
    };
    let raw = parsed
        .get("dataDir")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    match validate_data_dir(raw) {
        Ok(Some(dir)) => Ok(dir),
        _ => Ok(fallback),
    }
}

/// 任务数据文件路径：配置的数据目录（或默认数据目录）下的 todo-state.json
fn todo_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(configured_data_dir(app)?.join(TODO_DATA_FILE))
}

#[tauri::command]
fn load_todo_state(app: AppHandle) -> Result<Option<String>, String> {
    let path = todo_state_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(content) => Ok(Some(content)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("读取任务数据失败: {err}")),
    }
}

#[tauri::command]
fn save_todo_state(app: AppHandle, state_json: String) -> Result<(), String> {
    let path = todo_state_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| format!("创建数据目录失败: {err}"))?;
    }
    // 先写临时文件再重命名，避免写入中断导致数据文件损坏
    let staging = path.with_extension("json.tmp");
    std::fs::write(&staging, state_json.as_bytes())
        .map_err(|err| format!("写入任务数据失败: {err}"))?;
    std::fs::rename(&staging, &path).map_err(|err| format!("保存任务数据失败: {err}"))?;
    Ok(())
}

/// 设置文件路径：应用数据目录下的 settings.json
fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_file(app, "settings.json")
}

#[tauri::command]
fn load_app_settings(app: AppHandle) -> Result<Option<String>, String> {
    let path = settings_path(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(content) => Ok(Some(content)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("读取设置失败: {err}")),
    }
}

#[tauri::command]
fn save_app_settings(app: AppHandle, settings_json: String) -> Result<(), String> {
    let parsed: serde_json::Value = serde_json::from_str(&settings_json)
        .map_err(|_| "设置内容格式无效".to_string())?;
    let raw_dir = parsed
        .get("dataDir")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    if let Some(dir) = validate_data_dir(raw_dir)? {
        std::fs::create_dir_all(&dir)
            .map_err(|err| format!("无法创建或访问数据目录: {err}"))?;
    }

    let path = settings_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| format!("创建数据目录失败: {err}"))?;
    }
    let staging = path.with_extension("json.tmp");
    std::fs::write(&staging, settings_json.as_bytes())
        .map_err(|err| format!("写入设置失败: {err}"))?;
    std::fs::rename(&staging, &path).map_err(|err| format!("保存设置失败: {err}"))?;
    Ok(())
}

/// 读取本机已安装字体族名称（展示名），供外观设置选择界面字体
#[cfg(target_os = "macos")]
fn collect_system_font_families() -> Result<Vec<String>, String> {
    const SCRIPT: &str = r#"ObjC.import("AppKit"); var families = ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies) || []; families.join("\n");"#;
    let output = Command::new("osascript")
        .args(["-l", "JavaScript", "-e", SCRIPT])
        .output()
        .map_err(|err| format!("无法启动字体读取命令: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("读取系统字体失败: {}", stderr.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().to_string())
        .filter(|line| !line.is_empty())
        .collect())
}

/// Linux 下通过 fontconfig 的 fc-list 读取字体族
#[cfg(target_os = "linux")]
fn collect_system_font_families() -> Result<Vec<String>, String> {
    let output = Command::new("fc-list")
        .args([":", "family"])
        .output()
        .map_err(|err| format!("无法启动 fc-list: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("读取系统字体失败: {}", stderr.trim()));
    }
    let mut families = Vec::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        for name in line.split(',') {
            let name = name.trim();
            if !name.is_empty() {
                families.push(name.to_string());
            }
        }
    }
    Ok(families)
}

/// Windows 下通过 .NET InstalledFontCollection 读取字体族
#[cfg(target_os = "windows")]
fn collect_system_font_families() -> Result<Vec<String>, String> {
    const SCRIPT: &str = "Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }";
    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .output()
        .map_err(|err| format!("无法启动 PowerShell: {err}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("读取系统字体失败: {}", stderr.trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().to_string())
        .filter(|line| !line.is_empty())
        .collect())
}

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
fn collect_system_font_families() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}

#[tauri::command]
fn list_system_fonts() -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut families = Vec::new();
    for raw in collect_system_font_families()? {
        let name = raw.trim();
        if name.is_empty() || name.starts_with('.') || name.chars().count() > 80 {
            continue;
        }
        if seen.insert(name.to_lowercase()) {
            families.push(name.to_string());
            if families.len() >= 800 {
                break;
            }
        }
    }
    Ok(families)
}

const TODO_DATA_FILE: &str = "todo-state.json";
const SETTINGS_SYNC_FILE: &str = "settings.json";

/// 串行化对本地同步缓存仓库的读写，避免拉取任务/配置或自动推送并发操作同一仓库
static GIT_SYNC_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn lock_git_sync() -> std::sync::MutexGuard<'static, ()> {
    GIT_SYNC_LOCK.lock().unwrap_or_else(|err| err.into_inner())
}

fn validate_git_config(remote_url: &str, branch: &str) -> Result<(), String> {
    let url = remote_url.trim();
    if url.is_empty() {
        return Err("Git 仓库地址不能为空".to_string());
    }
    let allowed_prefix = url.starts_with("https://")
        || url.starts_with("http://")
        || url.starts_with("ssh://")
        || url.starts_with("git@")
        || url.starts_with("file://");
    if url.starts_with('-') || url.chars().any(char::is_whitespace) || !allowed_prefix {
        return Err("Git 仓库地址格式无效，请使用 https://、ssh://、git@ 或 file:// 地址".to_string());
    }
    let branch = branch.trim();
    if branch.is_empty() {
        return Err("分支名不能为空".to_string());
    }
    if branch.starts_with('-')
        || branch.starts_with('/')
        || branch.contains("..")
        || branch
            .chars()
            .any(|ch| ch.is_whitespace() || matches!(ch, '~' | '^' | ':' | '\\'))
    {
        return Err("分支名包含无效字符".to_string());
    }
    Ok(())
}

fn redact_remote(message: &str, remote_url: &str) -> String {
    let url = remote_url.trim();
    if url.is_empty() {
        message.to_string()
    } else {
        message.replace(url, "<remote>")
    }
}

fn run_git(dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    let mut command = Command::new("git");
    command
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args);
    if std::env::var_os("GIT_SSH_COMMAND").is_none() {
        // 无终端环境，避免 SSH 等待交互输入
        command.env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
    }
    command.output().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 git 命令，请先安装 Git".to_string()
        } else {
            format!("执行 Git 命令失败: {err}")
        }
    })
}

fn git_ok(dir: &Path, args: &[&str]) -> Result<String, String> {
    let output = run_git(dir, args)?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let detail = if stderr.is_empty() { stdout } else { stderr };
    Err(format!("Git 操作失败: {detail}"))
}

/// 准备本地同步缓存仓库；远程地址变化时重新初始化
fn ensure_git_repo(app: &AppHandle, remote_url: &str) -> Result<PathBuf, String> {
    let dir = configured_data_dir(app)?.join("git-sync");
    let url = remote_url.trim();

    let needs_init = if dir.join(".git").is_dir() {
        match git_ok(&dir, &["remote", "get-url", "origin"]) {
            Ok(existing) => existing != url,
            Err(_) => true,
        }
    } else {
        true
    };

    if needs_init {
        if dir.exists() {
            std::fs::remove_dir_all(&dir).map_err(|err| format!("清理 Git 缓存失败: {err}"))?;
        }
        std::fs::create_dir_all(&dir).map_err(|err| format!("创建 Git 缓存目录失败: {err}"))?;
        git_ok(&dir, &["init"])?;
        git_ok(&dir, &["remote", "add", "origin", url])?;
    }

    Ok(dir)
}

fn remote_branch_exists(dir: &Path, branch: &str) -> Result<bool, String> {
    let refspec = format!("refs/heads/{branch}");
    let output = run_git(dir, &["ls-remote", "--heads", "origin", &refspec])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("访问 Git 远端失败: {stderr}"));
    }
    Ok(!String::from_utf8_lossy(&output.stdout).trim().is_empty())
}

fn pull_repo_file(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    file_name: &str,
) -> Result<Option<String>, String> {
    let _guard = lock_git_sync();
    let dir = ensure_git_repo(app, remote_url)?;
    if !remote_branch_exists(&dir, branch)? {
        return Ok(None);
    }
    git_ok(&dir, &["fetch", "origin", branch])?;
    let object = format!("FETCH_HEAD:{file_name}");
    let check = run_git(&dir, &["cat-file", "-e", &object])?;
    if !check.status.success() {
        return Ok(None);
    }
    let output = run_git(&dir, &["show", &object])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("读取远端同步文件失败: {stderr}"));
    }
    Ok(Some(String::from_utf8_lossy(&output.stdout).to_string()))
}

fn pull_todo_state(app: &AppHandle, remote_url: &str, branch: &str) -> Result<Option<String>, String> {
    pull_repo_file(app, remote_url, branch, TODO_DATA_FILE)
}

#[tauri::command]
fn git_pull_todo_state(
    app: AppHandle,
    remote_url: String,
    branch: String,
) -> Result<Option<String>, String> {
    validate_git_config(&remote_url, &branch)?;
    pull_todo_state(&app, remote_url.trim(), branch.trim())
        .map_err(|err| redact_remote(&err, &remote_url))
}

fn pull_app_settings(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
) -> Result<Option<String>, String> {
    pull_repo_file(app, remote_url, branch, SETTINGS_SYNC_FILE)
}

#[tauri::command]
fn git_pull_app_settings(
    app: AppHandle,
    remote_url: String,
    branch: String,
) -> Result<Option<String>, String> {
    validate_git_config(&remote_url, &branch)?;
    pull_app_settings(&app, remote_url.trim(), branch.trim())
        .map_err(|err| redact_remote(&err, &remote_url))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitPushResult {
    updated: bool,
    commit: Option<String>,
}

fn push_todo_state(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    state_json: &str,
    settings_json: Option<&str>,
) -> Result<GitPushResult, String> {
    let _guard = lock_git_sync();
    let dir = ensure_git_repo(app, remote_url)?;

    if remote_branch_exists(&dir, branch)? {
        git_ok(&dir, &["fetch", "origin", branch])?;
        git_ok(&dir, &["checkout", "-f", "-B", branch, "FETCH_HEAD"])?;
    } else {
        let has_head = run_git(&dir, &["rev-parse", "--verify", "HEAD"])?
            .status
            .success();
        if has_head {
            git_ok(&dir, &["checkout", "-f", "-B", branch])?;
        } else {
            git_ok(&dir, &["symbolic-ref", "HEAD", &format!("refs/heads/{branch}")])?;
        }
    }

    let data_path = dir.join(TODO_DATA_FILE);
    std::fs::write(&data_path, state_json.as_bytes())
        .map_err(|err| format!("写入同步文件失败: {err}"))?;

    let mut files: Vec<&str> = vec![TODO_DATA_FILE];
    if let Some(settings_json) = settings_json {
        if !settings_json.trim().is_empty() {
            let settings_path = dir.join(SETTINGS_SYNC_FILE);
            std::fs::write(&settings_path, settings_json.as_bytes())
                .map_err(|err| format!("写入同步配置失败: {err}"))?;
            files.push(SETTINGS_SYNC_FILE);
        }
    }

    let mut add_args = vec!["add", "--"];
    add_args.extend(files);
    git_ok(&dir, add_args.as_slice())?;

    let diff = run_git(&dir, &["diff", "--cached", "--quiet"])?;
    if diff.status.success() {
        return Ok(GitPushResult {
            updated: false,
            commit: None,
        });
    }

    let message = format!("chore: sync task data and settings {}", now_ms());
    git_ok(
        &dir,
        &[
            "-c",
            "user.name=任务清单",
            "-c",
            "user.email=task-list@local",
            "commit",
            "-m",
            &message,
        ],
    )?;
    git_ok(&dir, &["push", "origin", &format!("HEAD:refs/heads/{branch}")])?;
    let commit = git_ok(&dir, &["rev-parse", "--short", "HEAD"]).ok();
    Ok(GitPushResult {
        updated: true,
        commit,
    })
}

#[tauri::command]
fn git_push_todo_state(
    app: AppHandle,
    remote_url: String,
    branch: String,
    state_json: String,
    settings_json: Option<String>,
) -> Result<GitPushResult, String> {
    validate_git_config(&remote_url, &branch)?;
    push_todo_state(
        &app,
        remote_url.trim(),
        branch.trim(),
        &state_json,
        settings_json.as_deref(),
    )
    .map_err(|err| redact_remote(&err, &remote_url))
}

/// 构建应用菜单：在默认菜单基础上，于 macOS 应用菜单 / 其他平台 File 菜单中加入「设置…」（Cmd/Ctrl+,）
fn build_app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    let pkg = app.package_info();
    let config = app.config();
    let about_metadata = AboutMetadata {
        name: Some(pkg.name.clone()),
        version: Some(pkg.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };

    let settings_item =
        MenuItem::with_id(app, SETTINGS_MENU_ID, "设置…", true, Some("CmdOrCtrl+,"))?;

    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            #[cfg(target_os = "macos")]
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    let help_menu = Submenu::with_id_and_items(
        app,
        HELP_SUBMENU_ID,
        "Help",
        true,
        &[
            #[cfg(not(target_os = "macos"))]
            &PredefinedMenuItem::about(app, None, Some(about_metadata))?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let menu = Menu::with_items(
        app,
        &[
            #[cfg(target_os = "macos")]
            &Submenu::with_items(
                app,
                pkg.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about_metadata))?,
                    &PredefinedMenuItem::separator(app)?,
                    &settings_item,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            #[cfg(not(target_os = "macos"))]
            &Submenu::with_items(
                app,
                "File",
                true,
                &[
                    &settings_item,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::close_window(app, None)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &edit_menu,
            #[cfg(target_os = "macos")]
            &Submenu::with_items(
                app,
                "View",
                true,
                &[&PredefinedMenuItem::fullscreen(app, None)?],
            )?,
            &window_menu,
            &help_menu,
        ],
    )?;

    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .menu(build_app_menu)
        .on_menu_event(|app, event| {
            if event.id().as_ref() == SETTINGS_MENU_ID {
                let _ = app.emit(OPEN_SETTINGS_EVENT, ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            system_info,
            sum_numbers,
            start_ticker,
            load_todo_state,
            save_todo_state,
            load_app_settings,
            save_app_settings,
            list_system_fonts,
            git_pull_todo_state,
            git_pull_app_settings,
            git_push_todo_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
