//! Tauri 原生桥接层：所有暴露给前端的命令都集中在这里。
//!
//! 约定：
//! - 命令名（fn 名）与前端 `src/bridge/types.ts` 中的 `NativeCommands` 一一对应
//! - 参数在 JS 侧使用 camelCase，Tauri 会自动映射到 Rust 的 snake_case 参数
//! - 返回 `Result<T, String>` 时，`Err` 会以 Promise reject 的形式抛到前端

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::menu::{
    AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalSize};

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

/// 进入精简模式前的普通窗口尺寸，退出时恢复
static NORMAL_WINDOW_SIZE: Mutex<Option<PhysicalSize<u32>>> = Mutex::new(None);

/// 普通模式最小窗口尺寸：与 tauri.conf.json 的 minWidth / minHeight 保持一致
const NORMAL_MIN_WINDOW_WIDTH: f64 = 880.0;
const NORMAL_MIN_WINDOW_HEIGHT: f64 = 580.0;

/// 精简模式窗口尺寸：缩小宽度形成竖向长方形窗口
const COMPACT_WINDOW_WIDTH: f64 = 420.0;
const COMPACT_WINDOW_HEIGHT: f64 = 580.0;

/// macOS 下通过 AppKit 隐藏/恢复窗口左上角的红黄绿三个标准按钮，
/// 保留窗口圆角、阴影与最小化能力（仍由前端按钮调用最小化）。
#[cfg(target_os = "macos")]
fn set_macos_titlebar_buttons_hidden(
    window: &tauri::WebviewWindow,
    hidden: bool,
) -> Result<(), String> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSWindow, NSWindowButton};

    let ns_window_addr = window
        .ns_window()
        .map_err(|err| format!("获取窗口句柄失败: {err}"))? as usize;

    let apply = move |addr: usize| -> Result<(), String> {
        if addr == 0 {
            return Err("未找到原生窗口".to_string());
        }
        // 该指针来自 Tauri 的 NSWindow，生命周期由应用主窗口保证
        let ns_window: &NSWindow = unsafe { &*(addr as *mut NSWindow) };
        for button in [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ] {
            if let Some(button) = ns_window.standardWindowButton(button) {
                button.setHidden(hidden);
            }
        }
        Ok(())
    };

    if MainThreadMarker::new().is_some() {
        return apply(ns_window_addr);
    }

    window
        .run_on_main_thread(move || {
            let _ = apply(ns_window_addr);
        })
        .map_err(|err| format!("调度主线程失败: {err}"))
}

/// 切换主窗口精简模式外观与窗口尺寸：macOS 使用透明覆盖标题栏并隐藏红黄绿三个按钮，
/// 其他平台隐藏窗口装饰；进入时缩到最小窗口尺寸并锁定，退出时恢复原尺寸。
#[tauri::command]
fn set_compact_window_mode(app: AppHandle, enabled: bool) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "未找到主窗口".to_string())?;

    if enabled {
        let current_size = window
            .inner_size()
            .map_err(|err| format!("读取窗口尺寸失败: {err}"))?;
        {
            let mut saved = NORMAL_WINDOW_SIZE
                .lock()
                .map_err(|_| "窗口尺寸状态不可用".to_string())?;
            if saved.is_none() {
                *saved = Some(current_size);
            }
        }
        window
            .set_min_size(Some(LogicalSize::new(
                COMPACT_WINDOW_WIDTH,
                COMPACT_WINDOW_HEIGHT,
            )))
            .map_err(|err| format!("调整精简模式最小尺寸失败: {err}"))?;
        window
            .set_size(LogicalSize::new(COMPACT_WINDOW_WIDTH, COMPACT_WINDOW_HEIGHT))
            .map_err(|err| format!("设置精简模式窗口尺寸失败: {err}"))?;
        window
            .set_resizable(false)
            .map_err(|err| format!("锁定窗口尺寸失败: {err}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        const MAIN_WINDOW_TITLE: &str = "任务清单";
        if enabled {
            window
                .set_title_bar_style(tauri::TitleBarStyle::Overlay)
                .map_err(|err| format!("切换窗口标题栏样式失败: {err}"))?;
            window
                .set_title("")
                .map_err(|err| format!("隐藏窗口标题失败: {err}"))?;
            set_macos_titlebar_buttons_hidden(&window, true)?;
        } else {
            window
                .set_title_bar_style(tauri::TitleBarStyle::Visible)
                .map_err(|err| format!("恢复窗口标题栏样式失败: {err}"))?;
            window
                .set_title(MAIN_WINDOW_TITLE)
                .map_err(|err| format!("恢复窗口标题失败: {err}"))?;
            set_macos_titlebar_buttons_hidden(&window, false)?;
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        window
            .set_decorations(!enabled)
            .map_err(|err| format!("切换窗口边框失败: {err}"))?;
    }

    if !enabled {
        let saved_size = {
            let mut saved = NORMAL_WINDOW_SIZE
                .lock()
                .map_err(|_| "窗口尺寸状态不可用".to_string())?;
            saved.take()
        };
        window
            .set_resizable(true)
            .map_err(|err| format!("恢复窗口尺寸可调失败: {err}"))?;
        if let Some(size) = saved_size {
            window
                .set_size(size)
                .map_err(|err| format!("恢复窗口尺寸失败: {err}"))?;
        }
        window
            .set_min_size(Some(LogicalSize::new(
                NORMAL_MIN_WINDOW_WIDTH,
                NORMAL_MIN_WINDOW_HEIGHT,
            )))
            .map_err(|err| format!("恢复窗口最小尺寸失败: {err}"))?;
    }

    Ok(())
}

/// 开始拖动主窗口（隐藏标题栏后由自定义拖动区域调用）
#[tauri::command]
fn start_main_window_drag(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "未找到主窗口".to_string())?;
    window
        .start_dragging()
        .map_err(|err| format!("拖动窗口失败: {err}"))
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

/// 背景图片目录：与 settings.json 同处应用默认数据目录，设置中只保存 `theme-images/xxx.jpg` 相对引用，
/// 因此切换任务数据目录不会影响背景图片，跨设备 Git 同步也不会出现本机绝对路径
const THEME_IMAGES_DIR: &str = "theme-images";

fn theme_images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位应用数据目录: {err}"))?;
    Ok(dir.join(THEME_IMAGES_DIR))
}

fn theme_image_file_name(image_ref: &str) -> Result<&str, String> {
    let prefix = format!("{THEME_IMAGES_DIR}/");
    let name = image_ref
        .strip_prefix(&prefix)
        .ok_or_else(|| "背景图片引用格式无效".to_string())?;
    let valid_ext = name.ends_with(".jpg")
        || name.ends_with(".jpeg")
        || name.ends_with(".png")
        || name.ends_with(".webp");
    if name.is_empty()
        || name.contains("..")
        || !valid_ext
        || !name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err("背景图片引用格式无效".to_string());
    }
    Ok(name)
}

fn theme_image_mime(name: &str) -> &'static str {
    if name.ends_with(".png") {
        "image/png"
    } else if name.ends_with(".webp") {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

/// 解析 Data URL 为扩展名与原始字节，仅接受 JPEG/PNG/WebP
fn decode_theme_image_data_url(data_url: &str) -> Result<(&'static str, Vec<u8>), String> {
    let trimmed = data_url.trim();
    let rest = trimmed
        .strip_prefix("data:image/")
        .ok_or_else(|| "图片数据格式无效".to_string())?;
    let (meta, payload) = rest
        .split_once(',')
        .ok_or_else(|| "图片数据格式无效".to_string())?;
    let subtype = meta
        .strip_suffix(";base64")
        .ok_or_else(|| "图片数据格式无效".to_string())?;
    let ext = match subtype {
        "jpeg" | "jpg" => "jpg",
        "png" => "png",
        "webp" => "webp",
        _ => return Err("仅支持 JPEG、PNG、WebP 背景图片".to_string()),
    };
    let bytes = BASE64
        .decode(payload.trim())
        .map_err(|_| "图片数据解码失败".to_string())?;
    if bytes.is_empty() {
        return Err("图片内容为空".to_string());
    }
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片文件过大".to_string());
    }
    Ok((ext, bytes))
}

fn hash_theme_image_bytes(bytes: &[u8]) -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// 保存背景图片到应用数据目录 theme-images/，返回 settings.json 中的相对引用
#[tauri::command]
fn save_theme_image(app: AppHandle, data_url: String) -> Result<String, String> {
    let (ext, bytes) = decode_theme_image_data_url(&data_url)?;
    let dir = theme_images_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|err| format!("创建背景图片目录失败: {err}"))?;
    let name = format!("img-{}.{ext}", hash_theme_image_bytes(&bytes));
    let path = dir.join(&name);
    if !path.is_file() {
        let staging = dir.join(format!("{name}.tmp"));
        std::fs::write(&staging, &bytes).map_err(|err| format!("保存背景图片失败: {err}"))?;
        std::fs::rename(&staging, &path).map_err(|err| format!("保存背景图片失败: {err}"))?;
    }
    Ok(format!("{THEME_IMAGES_DIR}/{name}"))
}

/// 按相对引用读取背景图片，返回可直接用于界面渲染的 Data URL
#[tauri::command]
fn load_theme_image(app: AppHandle, image_ref: String) -> Result<String, String> {
    let name = theme_image_file_name(&image_ref)?;
    let path = theme_images_dir(&app)?.join(name);
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Err("背景图片文件不存在，请重新上传".to_string());
        }
        Err(err) => return Err(format!("读取背景图片失败: {err}")),
    };
    Ok(format!(
        "data:{};base64,{}",
        theme_image_mime(name),
        BASE64.encode(bytes)
    ))
}

#[tauri::command]
fn delete_theme_image(app: AppHandle, image_ref: String) -> Result<(), String> {
    let name = theme_image_file_name(&image_ref)?;
    let path = theme_images_dir(&app)?.join(name);
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("删除背景图片失败: {err}")),
    }
}

/// 从 settings.json 内容中提取当前引用的背景图片相对路径（去重且过滤非法引用）
fn collect_theme_image_refs(settings_json: &str) -> Vec<String> {
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(settings_json) else {
        return Vec::new();
    };
    let mut refs: Vec<String> = Vec::new();
    let mut push_ref = |value: Option<&str>| {
        if let Some(value) = value {
            if theme_image_file_name(value).is_ok() && !refs.iter().any(|item| item == value) {
                refs.push(value.to_string());
            }
        }
    };
    push_ref(parsed.get("themeImage").and_then(|value| value.as_str()));
    if let Some(history) = parsed
        .get("themeImageHistory")
        .and_then(|value| value.as_array())
    {
        for item in history {
            push_ref(item.as_str());
        }
    }
    refs
}

/// 把配置引用的背景图片写入 Git 缓存仓库的 theme-images/ 目录，并清理仓库中不再引用的旧图
fn sync_theme_images_to_repo(
    app: &AppHandle,
    repo_dir: &Path,
    settings_json: &str,
) -> Result<(), String> {
    let refs = collect_theme_image_refs(settings_json);
    let local_dir = theme_images_dir(app)?;
    let repo_images = repo_dir.join(THEME_IMAGES_DIR);
    std::fs::create_dir_all(&repo_images)
        .map_err(|err| format!("创建同步图片目录失败: {err}"))?;

    let expected_names: Vec<String> = refs
        .iter()
        .filter_map(|image_ref| theme_image_file_name(image_ref).ok().map(str::to_string))
        .collect();
    if let Ok(entries) = std::fs::read_dir(&repo_images) {
        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(name) = file_name.to_str() else { continue };
            if entry.path().is_file() && !expected_names.iter().any(|item| item == name) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    for image_ref in &refs {
        let Ok(name) = theme_image_file_name(image_ref) else {
            continue;
        };
        let bytes = match std::fs::read(local_dir.join(name)) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => continue,
            Err(err) => return Err(format!("读取本地背景图片失败: {err}")),
        };
        std::fs::write(repo_images.join(name), &bytes)
            .map_err(|err| format!("写入同步背景图片失败: {err}"))?;
    }
    Ok(())
}

/// 从已 fetch 的 FETCH_HEAD 中拉取配置引用的背景图片到本地 theme-images/
fn pull_theme_images_from_fetch(
    app: &AppHandle,
    repo_dir: &Path,
    refs: &[String],
) -> Result<(), String> {
    if refs.is_empty() {
        return Ok(());
    }
    let local_dir = theme_images_dir(app)?;
    std::fs::create_dir_all(&local_dir)
        .map_err(|err| format!("创建背景图片目录失败: {err}"))?;
    for image_ref in refs {
        let Ok(name) = theme_image_file_name(image_ref) else {
            continue;
        };
        let object = format!("FETCH_HEAD:{image_ref}");
        let check = run_git(repo_dir, &["cat-file", "-e", &object])?;
        if !check.status.success() {
            continue;
        }
        let output = run_git(repo_dir, &["show", &object])?;
        if !output.status.success() {
            continue;
        }
        let target = local_dir.join(name);
        let staging = local_dir.join(format!("{name}.tmp"));
        std::fs::write(&staging, &output.stdout)
            .map_err(|err| format!("保存远端背景图片失败: {err}"))?;
        std::fs::rename(&staging, &target)
            .map_err(|err| format!("保存远端背景图片失败: {err}"))?;
    }
    Ok(())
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
const TEAM_TODO_FILE: &str = "team-task-list.json";
/// 本地 Git 登录凭证文件（仅保存在应用数据目录，不写入 Git 配置文件）
const GIT_CREDENTIALS_FILE: &str = "git-credentials.json";

/// 串行化对本地同步缓存仓库的读写，避免拉取任务/配置或自动推送并发操作同一仓库
static GIT_SYNC_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
/// 串行化本地 Git 凭证文件的读写
static GIT_CREDENTIAL_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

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

/// 通过临时环境配置注入凭证助手，仅在当前 Git 进程生效，不改写任何 Git 配置文件
fn apply_local_git_credential(command: &mut Command, credential: &LocalGitCredential) {
    command.env("TASK_LIST_GIT_USERNAME", &credential.username);
    command.env("TASK_LIST_GIT_PASSWORD", &credential.password);
    command.env("GIT_CONFIG_COUNT", "2");
    command.env("GIT_CONFIG_KEY_0", "credential.helper");
    command.env("GIT_CONFIG_VALUE_0", "");
    command.env("GIT_CONFIG_KEY_1", "credential.helper");
    command.env(
        "GIT_CONFIG_VALUE_1",
        "!f() { if test \"$1\" = get; then printf 'username=%s\\npassword=%s\\n' \"$TASK_LIST_GIT_USERNAME\" \"$TASK_LIST_GIT_PASSWORD\"; fi; }; f",
    );
}

fn run_git_with_credential(
    dir: &Path,
    args: &[&str],
    credential: Option<&LocalGitCredential>,
) -> Result<std::process::Output, String> {
    let mut command = Command::new("git");
    command
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(args);
    if std::env::var_os("GIT_SSH_COMMAND").is_none() {
        // 无终端环境，避免 SSH 等待交互输入
        command.env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
    }
    if let Some(credential) = credential {
        apply_local_git_credential(&mut command, credential);
    }
    command.output().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 git 命令，请先安装 Git".to_string()
        } else {
            format!("执行 Git 命令失败: {err}")
        }
    })
}

fn run_git(dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    run_git_with_credential(dir, args, None)
}

fn git_ok_with_credential(
    dir: &Path,
    args: &[&str],
    credential: Option<&LocalGitCredential>,
) -> Result<String, String> {
    let output = run_git_with_credential(dir, args, credential)?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).trim().to_string());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let detail = if stderr.is_empty() { stdout } else { stderr };
    Err(format!("Git 操作失败: {detail}"))
}

fn git_ok(dir: &Path, args: &[&str]) -> Result<String, String> {
    git_ok_with_credential(dir, args, None)
}

/// 准备指定缓存目录对应的 Git 仓库；远程地址变化时重新初始化
fn ensure_git_repo_dir(dir: &Path, remote_url: &str) -> Result<(), String> {
    let url = remote_url.trim();
    let needs_init = if dir.join(".git").is_dir() {
        match git_ok(dir, &["remote", "get-url", "origin"]) {
            Ok(existing) => existing != url,
            Err(_) => true,
        }
    } else {
        true
    };

    if needs_init {
        if dir.exists() {
            std::fs::remove_dir_all(dir).map_err(|err| format!("清理 Git 缓存失败: {err}"))?;
        }
        std::fs::create_dir_all(dir).map_err(|err| format!("创建 Git 缓存目录失败: {err}"))?;
        git_ok(dir, &["init"])?;
        git_ok(dir, &["remote", "add", "origin", url])?;
    }

    Ok(())
}

/// 准备个人同步缓存仓库；远程地址变化时重新初始化
fn ensure_git_repo(app: &AppHandle, remote_url: &str) -> Result<PathBuf, String> {
    let dir = configured_data_dir(app)?.join("git-sync");
    ensure_git_repo_dir(&dir, remote_url)?;
    Ok(dir)
}

/// 每个团队仓库/分支使用独立缓存目录，避免多个团队清单互相覆盖
fn team_sync_dir(app: &AppHandle, remote_url: &str, branch: &str) -> Result<PathBuf, String> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let mut hasher = DefaultHasher::new();
    remote_url.trim().hash(&mut hasher);
    branch.trim().hash(&mut hasher);
    let key = format!("{:016x}", hasher.finish());
    Ok(configured_data_dir(app)?.join("team-sync").join(key))
}

fn ensure_team_git_repo(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
) -> Result<PathBuf, String> {
    let dir = team_sync_dir(app, remote_url, branch)?;
    ensure_git_repo_dir(&dir, remote_url)?;
    Ok(dir)
}

/// 读取远端指定分支当前提交哈希；分支不存在时返回 None
fn remote_branch_commit(
    dir: &Path,
    branch: &str,
    credential: Option<&LocalGitCredential>,
) -> Result<Option<String>, String> {
    let refspec = format!("refs/heads/{branch}");
    let output =
        run_git_with_credential(dir, &["ls-remote", "--heads", "origin", &refspec], credential)?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("访问 Git 远端失败: {stderr}"));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let mut parts = line.split_whitespace();
        let sha = parts.next();
        let name = parts.next();
        if name == Some(refspec.as_str()) {
            return Ok(sha.map(|value| value.to_string()));
        }
    }
    Ok(None)
}

fn remote_branch_exists(
    dir: &Path,
    branch: &str,
    credential: Option<&LocalGitCredential>,
) -> Result<bool, String> {
    Ok(remote_branch_commit(dir, branch, credential)?.is_some())
}

fn pull_repo_file_from_dir(
    dir: &Path,
    branch: &str,
    file_name: &str,
    credential: Option<&LocalGitCredential>,
) -> Result<Option<String>, String> {
    if !remote_branch_exists(dir, branch, credential)? {
        return Ok(None);
    }
    git_ok_with_credential(dir, &["fetch", "origin", branch], credential)?;
    let object = format!("FETCH_HEAD:{file_name}");
    let check = run_git(dir, &["cat-file", "-e", &object])?;
    if !check.status.success() {
        return Ok(None);
    }
    let output = run_git(dir, &["show", &object])?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("读取远端同步文件失败: {stderr}"));
    }
    Ok(Some(String::from_utf8_lossy(&output.stdout).to_string()))
}

fn pull_repo_file(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    file_name: &str,
) -> Result<Option<String>, String> {
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = ensure_git_repo(app, remote_url)?;
    pull_repo_file_from_dir(&dir, branch, file_name, credential.as_ref())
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
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = ensure_git_repo(app, remote_url)?;
    let raw = pull_repo_file_from_dir(&dir, branch, SETTINGS_SYNC_FILE, credential.as_ref())?;
    if let Some(settings_json) = raw.as_deref() {
        let refs = collect_theme_image_refs(settings_json);
        pull_theme_images_from_fetch(app, &dir, &refs)?;
    }
    Ok(raw)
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

/// Git 远端分支当前提交信息，用于定时检查远端是否有变更
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitRemoteRevision {
    exists: bool,
    commit: Option<String>,
}

/// Git 登录凭证检测结果
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitCredentialStatus {
    authenticated: bool,
    /// https / http / ssh / file
    protocol: String,
    host: String,
    username: Option<String>,
    message: Option<String>,
}

struct GitRemoteInfo {
    protocol: String,
    host: String,
    username: Option<String>,
    has_password: bool,
}

fn parse_git_remote_authority(rest: &str) -> Result<(Option<String>, bool, String), String> {
    let authority = rest.split('/').next().unwrap_or("").trim();
    if authority.is_empty() {
        return Err("Git 仓库地址缺少主机名".to_string());
    }
    let (userinfo, host) = match authority.rsplit_once('@') {
        Some((userinfo, host)) => (Some(userinfo), host),
        None => (None, authority),
    };
    let host = host.trim();
    if host.is_empty() {
        return Err("Git 仓库地址缺少主机名".to_string());
    }
    let (username, has_password) = match userinfo {
        Some(info) if !info.is_empty() => match info.split_once(':') {
            Some((user, pass)) => (Some(user.to_string()), !pass.is_empty()),
            None => (Some(info.to_string()), false),
        },
        _ => (None, false),
    };
    let username = username.and_then(|value| {
        let trimmed = value.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });
    Ok((username, has_password, host.to_string()))
}

fn parse_git_remote(remote_url: &str) -> Result<GitRemoteInfo, String> {
    let url = remote_url.trim();
    if url.is_empty() {
        return Err("Git 仓库地址不能为空".to_string());
    }
    if let Some(rest) = url.strip_prefix("file://") {
        if rest.trim().is_empty() {
            return Err("Git 仓库地址格式无效".to_string());
        }
        return Ok(GitRemoteInfo {
            protocol: "file".to_string(),
            host: String::new(),
            username: None,
            has_password: false,
        });
    }
    for (prefix, protocol) in [
        ("https://", "https"),
        ("http://", "http"),
        ("ssh://", "ssh"),
    ] {
        if let Some(rest) = url.strip_prefix(prefix) {
            let (username, has_password, host) = parse_git_remote_authority(rest)?;
            return Ok(GitRemoteInfo {
                protocol: protocol.to_string(),
                host,
                username,
                has_password,
            });
        }
    }
    // SCP 风格：user@host:path
    if !url.contains("://") {
        if let Some((userinfo, rest)) = url.split_once('@') {
            let host = rest.split([':', '/']).next().unwrap_or("").trim();
            let user = userinfo.trim();
            if !host.is_empty() && !user.is_empty() {
                return Ok(GitRemoteInfo {
                    protocol: "ssh".to_string(),
                    host: host.to_string(),
                    username: Some(user.to_string()),
                    has_password: false,
                });
            }
        }
    }
    Err("Git 仓库地址格式无效".to_string())
}

/// 非交互式执行 git，并把内容写入标准输入（用于 credential fill/approve/reject）
fn run_git_input(input: &str, args: &[&str]) -> Result<Output, String> {
    let mut command = Command::new("git");
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if cfg!(target_os = "windows") {
        // 禁止 Git Credential Manager 弹出交互窗口，改为由应用内登录框处理
        command.env("GCM_INTERACTIVE", "never");
    } else {
        // 禁用 askpass，避免检测凭证时弹出系统/GUI 输入框
        command.env("GIT_ASKPASS", "false");
    }
    let mut child = command.spawn().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 git 命令，请先安装 Git".to_string()
        } else {
            format!("执行 Git 命令失败: {err}")
        }
    })?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(input.as_bytes())
            .map_err(|err| format!("写入 Git 凭证信息失败: {err}"))?;
    }
    child
        .wait_with_output()
        .map_err(|err| format!("执行 Git 命令失败: {err}"))
}

fn parse_credential_output(output: &[u8]) -> (Option<String>, Option<String>) {
    let mut username = None;
    let mut password = None;
    for line in String::from_utf8_lossy(output).lines() {
        if let Some(value) = line.strip_prefix("username=") {
            if !value.is_empty() {
                username = Some(value.to_string());
            }
        } else if let Some(value) = line.strip_prefix("password=") {
            if !value.is_empty() {
                password = Some(value.to_string());
            }
        }
    }
    (username, password)
}

fn ssh_credentials_available() -> bool {
    if let Ok(output) = Command::new("ssh-add").arg("-l").stdin(Stdio::null()).output() {
        if output.status.success() {
            return true;
        }
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    if let Some(home) = home {
        let ssh_dir = PathBuf::from(home).join(".ssh");
        for name in ["id_ed25519", "id_rsa", "id_ecdsa", "id_dsa"] {
            if ssh_dir.join(name).is_file() {
                return true;
            }
        }
    }
    false
}

/// 本机保存的 Git 登录凭证：仅写入应用本地数据目录，不写入 Git 配置文件
#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocalGitCredential {
    username: String,
    password: String,
}

fn lock_git_credentials() -> std::sync::MutexGuard<'static, ()> {
    GIT_CREDENTIAL_LOCK
        .lock()
        .unwrap_or_else(|err| err.into_inner())
}

fn git_credentials_path(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_file(app, GIT_CREDENTIALS_FILE)
}

fn git_credential_key(protocol: &str, host: &str) -> String {
    format!("{protocol}://{}", host.trim().to_lowercase())
}

fn read_local_git_credentials(
    app: &AppHandle,
) -> Result<HashMap<String, LocalGitCredential>, String> {
    let path = git_credentials_path(app)?;
    let content = match std::fs::read_to_string(&path) {
        Ok(content) => content,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(err) => return Err(format!("读取本地 Git 凭证失败: {err}")),
    };
    if content.trim().is_empty() {
        return Ok(HashMap::new());
    }
    serde_json::from_str(&content).map_err(|_| "本地 Git 凭证文件格式无效".to_string())
}

fn write_local_git_credentials(
    app: &AppHandle,
    credentials: &HashMap<String, LocalGitCredential>,
) -> Result<(), String> {
    let path = git_credentials_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| format!("创建应用数据目录失败: {err}"))?;
    }
    let json = serde_json::to_string_pretty(credentials)
        .map_err(|err| format!("序列化本地 Git 凭证失败: {err}"))?;
    let staging = path.with_extension("json.tmp");
    std::fs::write(&staging, json.as_bytes())
        .map_err(|err| format!("写入本地 Git 凭证失败: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // 仅当前用户可读写本地凭证文件
        std::fs::set_permissions(&staging, std::fs::Permissions::from_mode(0o600))
            .map_err(|err| format!("设置本地 Git 凭证权限失败: {err}"))?;
    }
    std::fs::rename(&staging, &path).map_err(|err| format!("保存本地 Git 凭证失败: {err}"))?;
    Ok(())
}

fn save_local_git_credential(
    app: &AppHandle,
    protocol: &str,
    host: &str,
    username: &str,
    password: &str,
) -> Result<(), String> {
    let _guard = lock_git_credentials();
    let mut credentials = read_local_git_credentials(app)?;
    credentials.insert(
        git_credential_key(protocol, host),
        LocalGitCredential {
            username: username.to_string(),
            password: password.to_string(),
        },
    );
    write_local_git_credentials(app, &credentials)
}

fn local_credential_for_remote(app: &AppHandle, remote_url: &str) -> Option<LocalGitCredential> {
    let info = parse_git_remote(remote_url).ok()?;
    if info.protocol != "https" && info.protocol != "http" {
        return None;
    }
    let _guard = lock_git_credentials();
    let credentials = read_local_git_credentials(app).ok()?;
    credentials
        .get(&git_credential_key(&info.protocol, &info.host))
        .filter(|credential| !credential.username.is_empty() && !credential.password.is_empty())
        .cloned()
}

fn check_git_credentials(app: &AppHandle, remote_url: &str) -> Result<GitCredentialStatus, String> {
    let url = remote_url.trim();
    validate_git_config(url, "main")?;
    let info = parse_git_remote(url)?;
    match info.protocol.as_str() {
        "file" => Ok(GitCredentialStatus {
            authenticated: true,
            protocol: info.protocol,
            host: String::new(),
            username: None,
            message: None,
        }),
        "ssh" => {
            let username = info
                .username
                .clone()
                .or_else(|| Some("git".to_string()));
            if ssh_credentials_available() {
                Ok(GitCredentialStatus {
                    authenticated: true,
                    protocol: "ssh".to_string(),
                    host: info.host,
                    username,
                    message: None,
                })
            } else {
                Ok(GitCredentialStatus {
                    authenticated: false,
                    protocol: "ssh".to_string(),
                    host: info.host,
                    username,
                    message: Some(
                        "未检测到本地 SSH 密钥或 ssh-agent 身份，请先配置 SSH 登录凭证，或改用 HTTPS 地址"
                            .to_string(),
                    ),
                })
            }
        }
        protocol => {
            if info.has_password {
                return Ok(GitCredentialStatus {
                    authenticated: true,
                    protocol: protocol.to_string(),
                    host: info.host,
                    username: info.username,
                    message: None,
                });
            }
            if let Some(local) = local_credential_for_remote(app, url) {
                return Ok(GitCredentialStatus {
                    authenticated: true,
                    protocol: protocol.to_string(),
                    host: info.host,
                    username: Some(local.username),
                    message: None,
                });
            }
            let mut input = format!("protocol={protocol}\nhost={}\n", info.host);
            if let Some(username) = info.username.as_deref() {
                input.push_str(&format!("username={username}\n"));
            }
            input.push('\n');
            let output = run_git_input(&input, &["credential", "fill"])?;
            let (username, password) = if output.status.success() {
                let (user, pass) = parse_credential_output(&output.stdout);
                (user.or_else(|| info.username.clone()), pass)
            } else {
                (None, None)
            };
            let authenticated = username.is_some() && password.is_some();
            let host = info.host.clone();
            Ok(GitCredentialStatus {
                authenticated,
                protocol: protocol.to_string(),
                host: info.host,
                username: if authenticated { username } else { info.username },
                message: if authenticated {
                    None
                } else {
                    Some(format!("本地未找到 {host} 的 Git 登录凭证"))
                },
            })
        }
    }
}

fn store_git_credentials(
    app: &AppHandle,
    remote_url: &str,
    username: &str,
    password: &str,
) -> Result<GitCredentialStatus, String> {
    let url = remote_url.trim();
    validate_git_config(url, "main")?;
    let info = parse_git_remote(url)?;
    if info.protocol != "https" && info.protocol != "http" {
        return Err("仅 HTTPS/HTTP 仓库支持账号密码登录".to_string());
    }
    let username = username.trim();
    if username.is_empty() {
        return Err("请填写 Git 用户名".to_string());
    }
    if password.is_empty() {
        return Err("请填写密码或个人访问令牌".to_string());
    }
    if username.contains(['\n', '\r', '\0']) || password.contains(['\n', '\r', '\0']) {
        return Err("用户名或密码包含无效字符".to_string());
    }

    let credential = LocalGitCredential {
        username: username.to_string(),
        password: password.to_string(),
    };

    // 通过远端探测验证登录凭证是否可用；仅使用本次输入的凭证，不读写 Git 配置文件
    let mut verify = Command::new("git");
    verify
        .args(["ls-remote", "--heads", url])
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if cfg!(target_os = "windows") {
        verify.env("GCM_INTERACTIVE", "never");
    } else {
        verify.env("GIT_ASKPASS", "false");
    }
    apply_local_git_credential(&mut verify, &credential);
    let verify_output = verify.output().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 git 命令，请先安装 Git".to_string()
        } else {
            format!("执行 Git 命令失败: {err}")
        }
    })?;
    if !verify_output.status.success() {
        let stderr = String::from_utf8_lossy(&verify_output.stderr)
            .trim()
            .to_string();
        let stdout = String::from_utf8_lossy(&verify_output.stdout)
            .trim()
            .to_string();
        let detail = if stderr.is_empty() { stdout } else { stderr };
        let detail = redact_remote(&detail, url);
        return Err(format!(
            "Git 登录验证失败，请检查用户名与密码/访问令牌: {detail}"
        ));
    }

    // 验证通过后仅保存到应用本地凭证文件
    save_local_git_credential(app, &info.protocol, &info.host, username, password)?;

    Ok(GitCredentialStatus {
        authenticated: true,
        protocol: info.protocol,
        host: info.host,
        username: Some(username.to_string()),
        message: None,
    })
}

#[tauri::command]
fn git_check_credentials(app: AppHandle, remote_url: String) -> Result<GitCredentialStatus, String> {
    check_git_credentials(&app, &remote_url).map_err(|err| redact_remote(&err, &remote_url))
}

#[tauri::command]
fn git_store_credentials(
    app: AppHandle,
    remote_url: String,
    username: String,
    password: String,
) -> Result<GitCredentialStatus, String> {
    store_git_credentials(&app, &remote_url, &username, &password)
        .map_err(|err| redact_remote(&err, &remote_url))
}

fn push_todo_state(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    state_json: &str,
    settings_json: Option<&str>,
) -> Result<GitPushResult, String> {
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = ensure_git_repo(app, remote_url)?;
    prepare_repo_branch(&dir, branch, credential.as_ref())?;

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
            // 背景图片与 settings.json 一起提交到仓库 theme-images/ 目录
            sync_theme_images_to_repo(app, &dir, settings_json)?;
            files.push(THEME_IMAGES_DIR);
        }
    }

    let message = format!("chore: sync task data and settings {}", now_ms());
    commit_and_push_files(&dir, branch, files.as_slice(), &message, credential.as_ref())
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

fn pull_team_state(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
) -> Result<Option<String>, String> {
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = ensure_team_git_repo(app, remote_url, branch)?;
    pull_repo_file_from_dir(&dir, branch, TEAM_TODO_FILE, credential.as_ref())
}

#[tauri::command]
fn git_pull_team_state(
    app: AppHandle,
    remote_url: String,
    branch: String,
) -> Result<Option<String>, String> {
    validate_git_config(&remote_url, &branch)?;
    pull_team_state(&app, remote_url.trim(), branch.trim())
        .map_err(|err| redact_remote(&err, &remote_url))
}

fn check_remote_revision(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    scope: &str,
) -> Result<GitRemoteRevision, String> {
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = match scope {
        "team" => ensure_team_git_repo(app, remote_url, branch)?,
        _ => ensure_git_repo(app, remote_url)?,
    };
    let commit = remote_branch_commit(&dir, branch, credential.as_ref())?;
    Ok(GitRemoteRevision {
        exists: commit.is_some(),
        commit,
    })
}

#[tauri::command]
fn git_remote_revision(
    app: AppHandle,
    remote_url: String,
    branch: String,
    scope: String,
) -> Result<GitRemoteRevision, String> {
    validate_git_config(&remote_url, &branch)?;
    let scope = scope.trim();
    if scope != "personal" && scope != "team" {
        return Err("未知的 Git 远端检查范围".to_string());
    }
    check_remote_revision(&app, remote_url.trim(), branch.trim(), scope)
        .map_err(|err| redact_remote(&err, &remote_url))
}

fn prepare_repo_branch(
    dir: &Path,
    branch: &str,
    credential: Option<&LocalGitCredential>,
) -> Result<(), String> {
    if remote_branch_exists(dir, branch, credential)? {
        git_ok_with_credential(dir, &["fetch", "origin", branch], credential)?;
        git_ok(dir, &["checkout", "-f", "-B", branch, "FETCH_HEAD"])?;
    } else {
        let has_head = run_git(dir, &["rev-parse", "--verify", "HEAD"])?
            .status
            .success();
        if has_head {
            git_ok(dir, &["checkout", "-f", "-B", branch])?;
        } else {
            git_ok(dir, &["symbolic-ref", "HEAD", &format!("refs/heads/{branch}")])?;
        }
    }
    Ok(())
}

fn commit_and_push_files(
    dir: &Path,
    branch: &str,
    files: &[&str],
    message: &str,
    credential: Option<&LocalGitCredential>,
) -> Result<GitPushResult, String> {
    let mut add_args = vec!["add", "--"];
    add_args.extend(files);
    git_ok(dir, add_args.as_slice())?;

    let diff = run_git(dir, &["diff", "--cached", "--quiet"])?;
    if diff.status.success() {
        return Ok(GitPushResult {
            updated: false,
            commit: None,
        });
    }

    git_ok(
        dir,
        &[
            "-c",
            "user.name=任务清单",
            "-c",
            "user.email=task-list@local",
            "commit",
            "-m",
            message,
        ],
    )?;
    git_ok_with_credential(
        dir,
        &["push", "origin", &format!("HEAD:refs/heads/{branch}")],
        credential,
    )?;
    let commit = git_ok(dir, &["rev-parse", "--short", "HEAD"]).ok();
    Ok(GitPushResult {
        updated: true,
        commit,
    })
}

fn push_team_state(
    app: &AppHandle,
    remote_url: &str,
    branch: &str,
    state_json: &str,
) -> Result<GitPushResult, String> {
    let _guard = lock_git_sync();
    let credential = local_credential_for_remote(app, remote_url);
    let dir = ensure_team_git_repo(app, remote_url, branch)?;
    prepare_repo_branch(&dir, branch, credential.as_ref())?;

    let data_path = dir.join(TEAM_TODO_FILE);
    std::fs::write(&data_path, state_json.as_bytes())
        .map_err(|err| format!("写入团队任务数据失败: {err}"))?;

    let message = format!("chore: sync team task list {}", now_ms());
    commit_and_push_files(&dir, branch, &[TEAM_TODO_FILE], &message, credential.as_ref())
}

#[tauri::command]
fn git_push_team_state(
    app: AppHandle,
    remote_url: String,
    branch: String,
    state_json: String,
) -> Result<GitPushResult, String> {
    validate_git_config(&remote_url, &branch)?;
    push_team_state(&app, remote_url.trim(), branch.trim(), &state_json)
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
            save_theme_image,
            load_theme_image,
            delete_theme_image,
            list_system_fonts,
            git_pull_todo_state,
            git_pull_app_settings,
            git_push_todo_state,
            git_pull_team_state,
            git_push_team_state,
            git_check_credentials,
            git_store_credentials,
            git_remote_revision,
            set_compact_window_mode,
            start_main_window_drag
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
