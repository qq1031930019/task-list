import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";

import { bridge } from "../bridge";
import type { GitCredentialStatus, SystemInfo } from "../bridge";
import {
  AVATAR_COLORS,
  COMMON_FONT_FAMILIES,
  DARK_THEME_COLOR_ID,
  DEFAULT_SYNC_INTERVAL_MINUTES,
  MAX_FONT_SIZE,
  MAX_SYNC_INTERVAL_MINUTES,
  MAX_THEME_IMAGE_SCRIM,
  MIN_FONT_SIZE,
  MIN_SYNC_INTERVAL_MINUTES,
  THEME_COLORS,
  buildFontStack,
  getAvatarColor,
  getThemeColor,
  normalizeFontSize,
  normalizeSettings,
  normalizeSyncIntervalMinutes,
  pushThemeImageHistory,
  sanitizeFontFamily,
  validateDataDir,
  validateGitConfig,
  validateSyncIntervalInput,
} from "../settings";
import type { AppSettings, SettingsActionResult, ThemeMode } from "../settings";
import { readThemeImageFile } from "../themeImage";
import { GitLoginDialog } from "./GitLoginDialog";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CloseIcon,
  EyeIcon,
  FolderIcon,
  GitBranchIcon,
  ImageIcon,
  InfoIcon,
  PaletteIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  UserIcon,
} from "./icons";

export type SettingsSection = "profile" | "appearance" | "git" | "storage" | "about";

interface SettingsPageProps {
  settings: AppSettings;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onBack: () => void;
  onSave: (settings: AppSettings) => Promise<SettingsActionResult>;
  onPush: (settings: AppSettings) => Promise<SettingsActionResult>;
  onPull: (settings: AppSettings) => Promise<SettingsActionResult>;
}

const SECTION_IDS: SettingsSection[] = ["profile", "appearance", "git", "storage", "about"];

const SECTION_META: Record<SettingsSection, { label: string; description: string }> = {
  profile: {
    label: "个人资料",
    description: "自定义侧边栏顶部的头像与文字",
  },
  appearance: {
    label: "外观",
    description: "设置主题背景、界面字体与字号",
  },
  git: {
    label: "Git 同步",
    description: "配置 Git 远端仓库，备份与同步任务数据",
  },
  storage: {
    label: "本地存储",
    description: "配置任务数据的本地保存目录",
  },
  about: {
    label: "关于",
    description: "应用信息与本地存储位置",
  },
};

interface Feedback {
  kind: "success" | "error";
  text: string;
}

type BusyKind = "save" | "push" | "pull" | null;

type PendingGitAction = "save" | "push" | "pull";

interface GitLoginPrompt {
  host: string;
  remoteUrl: string;
  username: string | null;
  action: PendingGitAction;
  draft: AppSettings;
}

export function SettingsPage({
  settings,
  section,
  onSectionChange,
  onBack,
  onSave,
  onPush,
  onPull,
}: SettingsPageProps) {
  const [remoteUrl, setRemoteUrl] = useState(settings.gitRemoteUrl);
  const [branch, setBranch] = useState(settings.gitBranch);
  const [autoSync, setAutoSync] = useState(settings.autoSync);
  const [syncIntervalInput, setSyncIntervalInput] = useState(
    String(settings.syncIntervalMinutes),
  );
  const [displayName, setDisplayName] = useState(settings.displayName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [avatarText, setAvatarText] = useState(settings.avatarText);
  const [avatarColor, setAvatarColor] = useState(settings.avatarColor);
  const [dataDir, setDataDir] = useState(settings.dataDir);
  const [themeMode, setThemeMode] = useState<ThemeMode>(settings.themeMode);
  const [themeColor, setThemeColor] = useState(settings.themeColor);
  const [themeImage, setThemeImage] = useState(settings.themeImage);
  const [themeImageHistory, setThemeImageHistory] = useState<string[]>(
    Array.isArray(settings.themeImageHistory) ? settings.themeImageHistory : [],
  );
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const loadedImageRefs = useRef<Set<string>>(new Set());
  const [themeImageScrim, setThemeImageScrim] = useState(settings.themeImageScrim);
  const [fontFamily, setFontFamily] = useState(() => sanitizeFontFamily(settings.fontFamily));
  const [fontSize, setFontSize] = useState(() => normalizeFontSize(settings.fontSize));
  const [fontBold, setFontBold] = useState(() => settings.fontBold === true);
  const [fontItalic, setFontItalic] = useState(() => settings.fontItalic === true);
  const [fontFilter, setFontFilter] = useState("");
  const [fontDropdownOpen, setFontDropdownOpen] = useState(false);
  const [fontActiveIndex, setFontActiveIndex] = useState(-1);
  const [systemFonts, setSystemFonts] = useState<string[]>(() => [...COMMON_FONT_FAMILIES]);
  const [fontsLoading, setFontsLoading] = useState(false);
  const [fontsError, setFontsError] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const fontComboboxRef = useRef<HTMLDivElement>(null);
  const fontMenuRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirmPull, setConfirmPull] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<GitLoginPrompt | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    bridge
      .systemInfo()
      .then((info) => {
        if (!cancelled) setSystemInfo(info);
      })
      .catch(() => {
        // 系统信息仅用于展示，失败时保持占位
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 进入外观设置时读取本机字体列表，失败时保留常用字体回退
  useEffect(() => {
    if (section !== "appearance") return;
    let cancelled = false;
    setFontsLoading(true);
    setFontsError(false);
    bridge
      .listSystemFonts()
      .then((list) => {
        if (cancelled) return;
        const families = Array.isArray(list)
          ? list
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim())
              .filter((item) => item.length > 0)
          : [];
        if (families.length === 0) {
          setFontsError(true);
          return;
        }
        setSystemFonts(Array.from(new Set(families)));
      })
      .catch(() => {
        if (!cancelled) setFontsError(true);
      })
      .finally(() => {
        if (!cancelled) setFontsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [section]);

  useEffect(() => {
    if (!lightboxImage) return;
    const timer = window.setTimeout(() => previewCloseRef.current?.focus(), 30);
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setLightboxImage(null);
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [lightboxImage]);

  // 字体下拉展开时，点击页面其他区域关闭下拉
  useEffect(() => {
    if (!fontDropdownOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!fontComboboxRef.current?.contains(event.target as Node)) {
        setFontDropdownOpen(false);
        setFontFilter("");
        setFontActiveIndex(-1);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [fontDropdownOpen]);

  // 键盘移动高亮项或重新打开列表时，确保高亮项滚动到可见区域
  useEffect(() => {
    if (!fontDropdownOpen || fontActiveIndex < 0) return;
    const menu = fontMenuRef.current;
    const active = menu?.querySelector<HTMLElement>(
      `#theme-font-option-${fontActiveIndex}`,
    );
    if (!menu || !active) return;
    const menuRect = menu.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (activeRect.top < menuRect.top) {
      menu.scrollTop -= menuRect.top - activeRect.top;
    } else if (activeRect.bottom > menuRect.bottom) {
      menu.scrollTop += activeRect.bottom - menuRect.bottom;
    }
  }, [fontDropdownOpen, fontActiveIndex]);

  // 操作反馈以 Toast 展示，避免内联提示插入页面导致滚动位置跳动
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(
      () => setFeedback(null),
      feedback.kind === "error" ? 6000 : 3000,
    );
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // 按相对引用加载背景图片内容，转为可直接展示的 Data URL
  useEffect(() => {
    const refs = Array.from(
      new Set(
        [themeImage, ...themeImageHistory].filter(
          (item): item is string =>
            typeof item === "string" && item.length > 0 && !item.startsWith("data:"),
        ),
      ),
    ).filter((item) => !loadedImageRefs.current.has(item));
    if (refs.length === 0) return;
    for (const ref of refs) {
      loadedImageRefs.current.add(ref);
      void bridge.loadThemeImage(ref).then(
        (url) => {
          setImageUrls((prev) => (prev[ref] === url ? prev : { ...prev, [ref]: url }));
        },
        () => {
          // 加载失败时允许后续再次尝试（如文件被移走）
          loadedImageRefs.current.delete(ref);
        },
      );
    }
  }, [themeImage, themeImageHistory]);

  // 保存后设置回写（含切换目录失败后的回滚）时同步本地表单
  useEffect(() => {
    setRemoteUrl(settings.gitRemoteUrl);
    setBranch(settings.gitBranch);
    setAutoSync(settings.autoSync);
    setSyncIntervalInput(String(settings.syncIntervalMinutes));
    setDisplayName(settings.displayName);
    setSubtitle(settings.subtitle);
    setAvatarText(settings.avatarText);
    setAvatarColor(settings.avatarColor);
    setDataDir(settings.dataDir);
    setThemeMode(settings.themeMode);
    setThemeColor(settings.themeColor);
    setThemeImage(settings.themeImage);
    setThemeImageHistory(
      Array.isArray(settings.themeImageHistory) ? settings.themeImageHistory : [],
    );
    setThemeImageScrim(settings.themeImageScrim);
    setFontFamily(sanitizeFontFamily(settings.fontFamily));
    setFontSize(normalizeFontSize(settings.fontSize));
    setFontBold(settings.fontBold === true);
    setFontItalic(settings.fontItalic === true);
  }, [settings]);

  const disabled = busy !== null;
  const hasUrl = remoteUrl.trim().length > 0;

  function selectSection(next: SettingsSection) {
    setConfirmPull(false);
    setFeedback(null);
    setLightboxImage(null);
    setFontDropdownOpen(false);
    setFontFilter("");
    setFontActiveIndex(-1);
    onSectionChange(next);
  }

  function getDraft(): AppSettings {
    return normalizeSettings({
      gitRemoteUrl: remoteUrl,
      gitBranch: branch,
      autoSync,
      syncIntervalMinutes: normalizeSyncIntervalMinutes(Number(syncIntervalInput.trim())),
      displayName,
      subtitle,
      avatarText,
      avatarColor,
      dataDir,
      themeMode,
      themeColor,
      themeImage,
      themeImageHistory,
      themeImageScrim,
      fontFamily,
      fontSize,
      fontBold,
      fontItalic,
    });
  }

  function applyDraft(draft: AppSettings) {
    setRemoteUrl(draft.gitRemoteUrl);
    setBranch(draft.gitBranch);
    setAutoSync(draft.autoSync);
    setSyncIntervalInput(String(draft.syncIntervalMinutes));
    setDisplayName(draft.displayName);
    setSubtitle(draft.subtitle);
    setAvatarText(draft.avatarText);
    setAvatarColor(draft.avatarColor);
    setDataDir(draft.dataDir);
    setThemeMode(draft.themeMode);
    setThemeColor(draft.themeColor);
    setThemeImage(draft.themeImage);
    setThemeImageHistory(draft.themeImageHistory);
    setThemeImageScrim(draft.themeImageScrim);
    setFontFamily(draft.fontFamily);
    setFontSize(draft.fontSize);
    setFontBold(draft.fontBold);
    setFontItalic(draft.fontItalic);
  }

  function showFeedback(result: SettingsActionResult, fallback: string) {
    if (result.error) {
      setFeedback({ kind: "error", text: result.error });
    } else {
      setFeedback({ kind: "success", text: result.message ?? fallback });
    }
  }

  type GitCredentialCheck =
    | { status: "ok" }
    | { status: "prompt"; credential: GitCredentialStatus }
    | { status: "error"; message: string };

  // 检测本机 Git 凭证：缺失时返回需要登录，非 HTTPS 协议直接给出配置提示
  async function checkGitCredentials(remoteUrl: string): Promise<GitCredentialCheck> {
    let credential: GitCredentialStatus;
    try {
      credential = await bridge.gitCheckCredentials(remoteUrl);
    } catch {
      // 检测失败时交由后续 Git 操作返回具体错误，避免吞掉真实原因
      return { status: "ok" };
    }
    if (credential.authenticated) return { status: "ok" };
    if (credential.protocol === "https" || credential.protocol === "http") {
      return { status: "prompt", credential };
    }
    return {
      status: "error",
      message: credential.message ?? "未检测到本地 Git 登录凭证，请先配置登录信息",
    };
  }

  async function executeSave(draft: AppSettings) {
    setBusy("save");
    setFeedback(null);
    setConfirmPull(false);
    const result = await onSave(draft);
    setBusy(null);
    applyDraft(draft);
    showFeedback(result, "设置已保存");
  }

  async function executePush(draft: AppSettings) {
    setBusy("push");
    setFeedback(null);
    setConfirmPull(false);
    const result = await onPush(draft);
    setBusy(null);
    applyDraft(draft);
    showFeedback(result, "已推送到远端");
  }

  async function executePull(draft: AppSettings) {
    setBusy("pull");
    setFeedback(null);
    const result = await onPull(draft);
    setBusy(null);
    // 拉取后由 settings 回写生效，不能用拉取前的 draft 覆盖远端配置
    showFeedback(result, "已从远端恢复任务数据");
  }

  // 带 Git 凭证门禁的执行入口：缺少凭证时弹出登录框，登录成功后继续原操作
  async function runWithCredentials(
    action: PendingGitAction,
    draft: AppSettings,
    run: (draft: AppSettings) => Promise<void>,
  ) {
    if (draft.gitRemoteUrl) {
      setBusy(action);
      const check = await checkGitCredentials(draft.gitRemoteUrl);
      setBusy(null);
      if (check.status === "error") {
        setFeedback({ kind: "error", text: check.message });
        return;
      }
      if (check.status === "prompt") {
        setFeedback(null);
        setLoginPrompt({
          host: check.credential.host,
          remoteUrl: draft.gitRemoteUrl,
          username: check.credential.username,
          action,
          draft,
        });
        return;
      }
    }
    await run(draft);
  }

  function handleLoginSuccess() {
    const prompt = loginPrompt;
    if (!prompt) return;
    setLoginPrompt(null);
    if (prompt.action === "save") {
      void executeSave(prompt.draft);
    } else if (prompt.action === "push") {
      void executePush(prompt.draft);
    } else {
      void executePull(prompt.draft);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const syncIntervalError = validateSyncIntervalInput(syncIntervalInput);
    if (syncIntervalError) {
      setFeedback({ kind: "error", text: syncIntervalError });
      return;
    }
    const draft = getDraft();
    const dataDirError = validateDataDir(draft.dataDir);
    if (dataDirError) {
      setFeedback({ kind: "error", text: dataDirError });
      return;
    }
    if (draft.gitRemoteUrl) {
      const configError = validateGitConfig(draft.gitRemoteUrl, draft.gitBranch);
      if (configError) {
        setFeedback({ kind: "error", text: configError });
        return;
      }
    }
    await runWithCredentials("save", draft, executeSave);
  }

  async function handlePush() {
    if (busy) return;
    const syncIntervalError = validateSyncIntervalInput(syncIntervalInput);
    if (syncIntervalError) {
      setFeedback({ kind: "error", text: syncIntervalError });
      return;
    }
    const draft = getDraft();
    const configError = validateGitConfig(draft.gitRemoteUrl, draft.gitBranch);
    if (configError) {
      setFeedback({ kind: "error", text: configError });
      return;
    }
    const dataDirError = validateDataDir(draft.dataDir);
    if (dataDirError) {
      setFeedback({ kind: "error", text: dataDirError });
      return;
    }
    await runWithCredentials("push", draft, executePush);
  }

  async function handlePull() {
    if (busy) return;
    const syncIntervalError = validateSyncIntervalInput(syncIntervalInput);
    if (syncIntervalError) {
      setFeedback({ kind: "error", text: syncIntervalError });
      return;
    }
    const draft = getDraft();
    const configError = validateGitConfig(draft.gitRemoteUrl, draft.gitBranch);
    if (configError) {
      setFeedback({ kind: "error", text: configError });
      return;
    }
    const dataDirError = validateDataDir(draft.dataDir);
    if (dataDirError) {
      setFeedback({ kind: "error", text: dataDirError });
      return;
    }
    if (!confirmPull) {
      setFeedback(null);
      setConfirmPull(true);
      return;
    }
    setConfirmPull(false);
    await runWithCredentials("pull", draft, executePull);
  }

  async function handleImagePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    // 清空 value 以便重复选择同一张文件时也能触发 change
    event.currentTarget.value = "";
    if (!file) return;
    setImageBusy(true);
    setFeedback(null);
    try {
      const dataUrl = await readThemeImageFile(file);
      // 图片先写入本地 theme-images/ 目录，设置中只保存相对路径引用
      const ref = await bridge.saveThemeImage(dataUrl);
      loadedImageRefs.current.add(ref);
      setImageUrls((prev) => ({ ...prev, [ref]: dataUrl }));
      setThemeImageHistory((prev) => {
        const withOld =
          themeImage && themeImage !== ref
            ? pushThemeImageHistory(prev, themeImage)
            : prev;
        return withOld.filter((item) => item !== ref);
      });
      setThemeImage(ref);
      setThemeMode("image");
      setFeedback({
        kind: "success",
        text: "已上传图片并设为背景，点击「保存设置」后生效",
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        text: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setImageBusy(false);
    }
  }

  function selectBackgroundImage(image: string) {
    if (image === themeImage) return;
    setThemeImageHistory((prev) => {
      const rest = prev.filter((item) => item !== image);
      return themeImage ? pushThemeImageHistory(rest, themeImage) : rest;
    });
    setThemeImage(image);
    setThemeMode("image");
    setFeedback({ kind: "success", text: "已设为背景图片，点击「保存设置」后生效" });
  }

  function deleteImage(image: string) {
    if (themeImage === image) {
      setThemeImage("");
    } else {
      setThemeImageHistory((prev) => prev.filter((item) => item !== image));
    }
    if (lightboxImage === image) setLightboxImage(null);
    setFeedback({ kind: "success", text: "已删除图片，点击「保存设置」后生效" });
  }

  function renderAppearanceSection() {
    const color = getThemeColor(themeColor);
    const hasImage = themeImage.length > 0;
    const uploadedImages = themeImage
      ? [themeImage, ...themeImageHistory.filter((item) => item !== themeImage)]
      : themeImageHistory;
    const resolveImageUrl = (image: string): string =>
      image.startsWith("data:") ? image : (imageUrls[image] ?? "");
    const previewImage =
      themeMode === "image" && hasImage
        ? resolveImageUrl(themeImage) || null
        : null;
    const previewDark = themeMode === "solid" && themeColor === DARK_THEME_COLOR_ID;
    const previewStyle = previewImage
      ? {
          backgroundImage: `linear-gradient(rgba(255, 255, 255, ${themeImageScrim / 100}), rgba(255, 255, 255, ${themeImageScrim / 100})), url("${previewImage}")`,
        }
      : { backgroundColor: color.value };
    const isDisabled = disabled || imageBusy;
    const currentFont = sanitizeFontFamily(fontFamily);
    const safeFontSize = normalizeFontSize(fontSize);
    const fontNames = new Set<string>(systemFonts);
    if (currentFont) fontNames.add(currentFont);
    const fontOptionList = Array.from(fontNames).sort((a, b) =>
      a.localeCompare(b, "zh-Hans-CN"),
    );
    const allFontOptions = [
      { value: "", label: "系统默认" },
      ...fontOptionList.map((name) => ({ value: name, label: name })),
    ];
    const normalizedFontFilter = fontFilter.trim().toLowerCase();
    const filteredFontOptions = normalizedFontFilter
      ? allFontOptions.filter((option) =>
          option.label.toLowerCase().includes(normalizedFontFilter),
        )
      : allFontOptions;
    const selectedOptionIndex = allFontOptions.findIndex(
      (option) => option.value === currentFont,
    );
    const previewFontStack = buildFontStack(currentFont);

    function openFontDropdown() {
      setFontFilter("");
      setFontDropdownOpen(true);
      setFontActiveIndex(selectedOptionIndex >= 0 ? selectedOptionIndex : 0);
    }

    function closeFontDropdown() {
      setFontDropdownOpen(false);
      setFontFilter("");
      setFontActiveIndex(-1);
    }

    function chooseFont(value: string) {
      setFontFamily(value);
      closeFontDropdown();
    }

    function handleFontInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (!fontDropdownOpen) {
          openFontDropdown();
          return;
        }
        const count = filteredFontOptions.length;
        if (count === 0) return;
        setFontActiveIndex((prev) => {
          if (prev < 0) return event.key === "ArrowDown" ? 0 : count - 1;
          return event.key === "ArrowDown"
            ? (prev + 1) % count
            : (prev - 1 + count) % count;
        });
      } else if (event.key === "Enter") {
        if (!fontDropdownOpen) return;
        event.preventDefault();
        const option = filteredFontOptions[fontActiveIndex];
        if (option) chooseFont(option.value);
      } else if (event.key === "Escape") {
        if (!fontDropdownOpen) return;
        event.preventDefault();
        closeFontDropdown();
      } else if (event.key === "Tab") {
        closeFontDropdown();
      }
    }

    return (
      <section className="settings-card" aria-labelledby="settings-appearance-title">
        <div className="settings-card__head">
          <div>
            <h3 id="settings-appearance-title">主题与字体</h3>
            <p>
              选择纯色背景或上传一张背景图片，并设置界面字体、字号与文字样式；背景图片保存在本地 theme-images 文件夹，设置中只记录相对路径，开启 Git 自动同步后会随配置一起提交到仓库。
            </p>
          </div>
        </div>

        <div
          className={`theme-preview${previewDark ? " theme-preview--dark" : ""}`}
          style={previewStyle}
          aria-hidden="true"
        >
          <div className="theme-preview__sidebar">
            <span className="theme-preview__avatar" />
            <span className="theme-preview__line theme-preview__line--short" />
            <span className="theme-preview__line" />
            <span className="theme-preview__line theme-preview__line--short" />
          </div>
          <div className="theme-preview__main">
            <span className="theme-preview__title" />
            <div className="theme-preview__row">
              <span className="theme-preview__check" />
              <span className="theme-preview__bar" />
            </div>
            <div className="theme-preview__row">
              <span className="theme-preview__check theme-preview__check--done" />
              <span className="theme-preview__bar theme-preview__bar--short" />
            </div>
            <div className="theme-preview__row">
              <span className="theme-preview__check" />
              <span className="theme-preview__bar" />
            </div>
          </div>
          <span className="theme-preview__caption">
            {themeMode === "image" ? (hasImage ? "背景图片" : "尚未选择图片") : color.label}
          </span>
        </div>

        <form className="settings-form" onSubmit={handleSubmit}>
          <fieldset className="theme-mode-group">
            <legend>主题模式</legend>
            <div className="theme-mode-options">
              <label
                className={`theme-mode-option${themeMode === "solid" ? " theme-mode-option--selected" : ""}`}
              >
                <input
                  type="radio"
                  name="theme-mode"
                  value="solid"
                  checked={themeMode === "solid"}
                  onChange={() => setThemeMode("solid")}
                  disabled={isDisabled}
                />
                <span className="theme-mode-option__icon" aria-hidden="true">
                  <PaletteIcon size={18} />
                </span>
                <span className="theme-mode-option__text">
                  <strong>纯色背景</strong>
                  <small>从色板中选择一款纯色</small>
                </span>
                <span className="theme-mode-option__radio" aria-hidden="true" />
              </label>
              <label
                className={`theme-mode-option${themeMode === "image" ? " theme-mode-option--selected" : ""}`}
              >
                <input
                  type="radio"
                  name="theme-mode"
                  value="image"
                  checked={themeMode === "image"}
                  onChange={() => setThemeMode("image")}
                  disabled={isDisabled}
                />
                <span className="theme-mode-option__icon" aria-hidden="true">
                  <ImageIcon size={18} />
                </span>
                <span className="theme-mode-option__text">
                  <strong>背景图片</strong>
                  <small>选择本地图片作为背景</small>
                </span>
                <span className="theme-mode-option__radio" aria-hidden="true" />
              </label>
            </div>
          </fieldset>

          {themeMode === "solid" ? (
            <fieldset className="profile-colors theme-colors">
              <legend>背景颜色</legend>
              <div className="swatches">
                {THEME_COLORS.map((item) => {
                  const selected = item.id === themeColor;
                  const darkCheck = item.id === "default" || item.id === "lemon";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`swatch theme-swatch${selected ? " swatch--selected" : ""}${
                        darkCheck ? " theme-swatch--light" : ""
                      }`}
                      style={{ background: item.value }}
                      onClick={() => setThemeColor(item.id)}
                      aria-label={item.label}
                      aria-pressed={selected}
                      title={item.label}
                      disabled={isDisabled}
                    >
                      {selected && <CheckIcon size={14} />}
                    </button>
                  );
                })}
              </div>
              <p className="settings-hint">
                选择「默认云灰」时保持应用原有界面；其他颜色与背景图片启用半透明毛玻璃面板，「暗夜黑」同时切换深色面板与浅色文字。
              </p>
            </fieldset>
          ) : (
            <div className="theme-image-field">
              <div className="theme-library__head">
                <span className="theme-image-field__label" id="theme-image-label">
                  背景图片
                </span>
                {uploadedImages.length > 0 && (
                  <span className="theme-library__count">{uploadedImages.length} 张</span>
                )}
              </div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="sr-only"
                onChange={handleImagePick}
                disabled={isDisabled}
                aria-labelledby="theme-image-label"
                tabIndex={-1}
              />
              {uploadedImages.length === 0 ? (
                <>
                  <button
                    type="button"
                    className="theme-image-picker"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isDisabled}
                  >
                    <span className="theme-image-picker__icon" aria-hidden="true">
                      <ImageIcon size={22} />
                    </span>
                    <span className="theme-image-picker__title">
                      {imageBusy ? "正在处理图片…" : "上传背景图片"}
                    </span>
                    <span className="theme-image-picker__hint">
                      支持 PNG、JPG、WebP、GIF，最大 10MB，自动压缩至 1920px 以内
                    </span>
                  </button>
                  <p className="settings-hint">
                    背景图片会保存到 theme-images 文件夹，设置中只记录相对路径；上传后可预览、设为背景或删除。
                  </p>
                </>
              ) : (
                <div className="theme-library">
                  <div
                    className="theme-library__grid"
                    role="group"
                    aria-label="已上传的背景图片"
                  >
                    {uploadedImages.map((image, index) => {
                      const isCurrent = image === themeImage;
                      const imageUrl = resolveImageUrl(image);
                      return (
                        <div
                          key={image}
                          className={`theme-library__card${
                            isCurrent ? " theme-library__card--current" : ""
                          }`}
                        >
                          <div className="theme-library__media">
                            <button
                              type="button"
                              className="theme-library__thumb"
                              onClick={() => setLightboxImage(image)}
                              disabled={isDisabled}
                              aria-label={`预览背景图片 ${index + 1}`}
                              title="点击预览图片"
                            >
                              {imageUrl ? (
                                <img src={imageUrl} alt="" />
                              ) : (
                                <span className="theme-library__loading">加载中…</span>
                              )}
                              {isCurrent && (
                                <span className="theme-library__badge">
                                  <CheckIcon size={11} strokeWidth={2.6} />
                                  当前背景
                                </span>
                              )}
                              <span className="theme-library__zoom" aria-hidden="true">
                                <EyeIcon size={12} />
                              </span>
                            </button>
                            <div className="theme-library__actions">
                              {isCurrent ? (
                                <span className="theme-library__current">
                                  <CheckIcon size={12} strokeWidth={2.6} />
                                  使用中
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--small theme-library__use"
                                  onClick={() => selectBackgroundImage(image)}
                                  disabled={isDisabled}
                                >
                                  设为背景
                                </button>
                              )}
                              <button
                                type="button"
                                className="theme-library__delete"
                                onClick={() => deleteImage(image)}
                                disabled={isDisabled}
                                aria-label={`删除背景图片 ${index + 1}`}
                                title="删除图片"
                              >
                                <TrashIcon size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      className="theme-library__add"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={isDisabled}
                      aria-label="上传背景图片"
                      title="上传图片"
                    >
                      <span className="theme-library__add-icon" aria-hidden="true">
                        <PlusIcon size={18} />
                      </span>
                      <span className="theme-library__add-title">
                        {imageBusy ? "处理中…" : "上传图片"}
                      </span>
                      <span className="theme-library__add-hint">PNG / JPG / WebP</span>
                    </button>
                  </div>
                  <p className="theme-library__hint">
                    鼠标悬停图片显示「设为背景」与删除选项；点击图片可放大预览，末尾按钮继续上传。背景以「填充」方式铺满窗口，面板做毛玻璃虚化处理保证文字清晰可读。
                  </p>
                </div>
              )}
              {hasImage && (
                <label className="theme-scrim-field">
                  <span className="theme-scrim-field__head">
                    <span>透明度</span>
                    <output>{themeImageScrim}%</output>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={MAX_THEME_IMAGE_SCRIM}
                    step={5}
                    value={themeImageScrim}
                    onChange={(event) => setThemeImageScrim(Number(event.currentTarget.value))}
                    disabled={isDisabled}
                  />
                  <span className="theme-scrim-field__hint">
                    数值越高背景图越淡、文字越清晰；拉到最低时面板接近全透明，背景图片完全透出。
                  </span>
                </label>
              )}
            </div>
          )}

          <fieldset className="theme-font-group">
            <legend>字体与字号</legend>
            <div className="theme-font-grid">
              <div className="theme-font-field">
                <label className="theme-font-field__label" htmlFor="theme-font-select">
                  字体
                </label>
                <div
                  className="theme-font-combobox"
                  ref={fontComboboxRef}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      closeFontDropdown();
                    }
                  }}
                >
                  <div
                    className={`theme-font-combobox__control${
                      fontDropdownOpen ? " theme-font-combobox__control--open" : ""
                    }${isDisabled ? " theme-font-combobox__control--disabled" : ""}`}
                  >
                    <SearchIcon size={15} className="theme-font-combobox__search" />
                    <input
                      ref={fontInputRef}
                      id="theme-font-select"
                      type="text"
                      className="theme-font-combobox__input"
                      role="combobox"
                      aria-label="字体"
                      aria-expanded={fontDropdownOpen}
                      aria-controls={fontDropdownOpen ? "theme-font-listbox" : undefined}
                      aria-autocomplete="list"
                      aria-haspopup="listbox"
                      aria-activedescendant={
                        fontDropdownOpen && fontActiveIndex >= 0
                          ? `theme-font-option-${fontActiveIndex}`
                          : undefined
                      }
                      value={fontDropdownOpen ? fontFilter : currentFont}
                      placeholder={fontDropdownOpen ? "输入字体名称筛选…" : "系统默认"}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setFontFilter(value);
                        setFontDropdownOpen(true);
                        const query = value.trim().toLowerCase();
                        const nextOptions = query
                          ? allFontOptions.filter((option) =>
                              option.label.toLowerCase().includes(query),
                            )
                          : allFontOptions;
                        setFontActiveIndex(nextOptions.length > 0 ? 0 : -1);
                      }}
                      onFocus={() => {
                        if (!fontDropdownOpen) openFontDropdown();
                      }}
                      onClick={() => {
                        if (!fontDropdownOpen) openFontDropdown();
                      }}
                      onKeyDown={handleFontInputKeyDown}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={isDisabled}
                    />
                    {fontDropdownOpen && fontFilter.length > 0 && (
                      <button
                        type="button"
                        className="theme-font-combobox__clear"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setFontFilter("");
                          setFontActiveIndex(0);
                          fontInputRef.current?.focus();
                        }}
                        disabled={isDisabled}
                        aria-label="清空字体筛选"
                        title="清空筛选"
                      >
                        <CloseIcon size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`theme-font-combobox__toggle${
                        fontDropdownOpen ? " theme-font-combobox__toggle--open" : ""
                      }`}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        if (fontDropdownOpen) {
                          closeFontDropdown();
                        } else {
                          openFontDropdown();
                          fontInputRef.current?.focus();
                        }
                      }}
                      disabled={isDisabled}
                      aria-label={fontDropdownOpen ? "收起字体列表" : "展开字体列表"}
                      title={fontDropdownOpen ? "收起字体列表" : "展开字体列表"}
                    >
                      <ChevronDownIcon size={16} />
                    </button>
                  </div>
                  {fontDropdownOpen && (
                    <div
                      ref={fontMenuRef}
                      id="theme-font-listbox"
                      className="theme-font-combobox__menu"
                      role="listbox"
                      aria-label="字体列表"
                    >
                      {filteredFontOptions.length === 0 ? (
                        <div className="theme-font-combobox__empty" role="status">
                          没有匹配的字体，试试其他关键词
                        </div>
                      ) : (
                        filteredFontOptions.map((option, index) => {
                          const selected = option.value === currentFont;
                          const active = index === fontActiveIndex;
                          return (
                            <div
                              key={option.value || "__system_default__"}
                              id={`theme-font-option-${index}`}
                              role="option"
                              aria-selected={selected}
                              className={`theme-font-combobox__option${
                                active ? " theme-font-combobox__option--active" : ""
                              }${selected ? " theme-font-combobox__option--selected" : ""}`}
                              onMouseDown={(event) => event.preventDefault()}
                              onMouseEnter={() => setFontActiveIndex(index)}
                              onClick={() => chooseFont(option.value)}
                            >
                              <span className="theme-font-combobox__option-name">
                                {option.label}
                              </span>
                              {selected && <CheckIcon size={14} strokeWidth={2.6} />}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>
              <label className="theme-font-field theme-font-field--size">
                <span className="theme-font-field__head">
                  <span className="theme-font-field__label">字号</span>
                  <output>{safeFontSize}px</output>
                </span>
                <input
                  type="range"
                  min={MIN_FONT_SIZE}
                  max={MAX_FONT_SIZE}
                  step={1}
                  value={safeFontSize}
                  onChange={(event) => setFontSize(normalizeFontSize(Number(event.currentTarget.value)))}
                  disabled={isDisabled}
                />
              </label>
            </div>
            <div className="theme-font-style">
              <div
                className="theme-font-style__toggles"
                role="group"
                aria-label="文字样式"
              >
                <button
                  type="button"
                  className={`theme-font-toggle${fontBold ? " theme-font-toggle--active" : ""}`}
                  aria-pressed={fontBold}
                  aria-label="加粗"
                  onClick={() => setFontBold((value) => !value)}
                  disabled={isDisabled}
                  title="切换界面文字加粗"
                >
                  <span className="theme-font-toggle__glyph theme-font-toggle__glyph--bold" aria-hidden="true">
                    B
                  </span>
                </button>
                <button
                  type="button"
                  className={`theme-font-toggle${fontItalic ? " theme-font-toggle--active" : ""}`}
                  aria-pressed={fontItalic}
                  aria-label="倾斜"
                  onClick={() => setFontItalic((value) => !value)}
                  disabled={isDisabled}
                  title="切换界面文字倾斜"
                >
                  <span className="theme-font-toggle__glyph theme-font-toggle__glyph--italic" aria-hidden="true">
                    I
                  </span>
                </button>
              </div>
            </div>
            <div className="theme-font-preview" aria-hidden="true">
              <span
                className="theme-font-preview__sample"
                style={{
                  fontFamily: previewFontStack,
                  fontSize: safeFontSize,
                  fontWeight: fontBold ? 700 : 600,
                  fontStyle: fontItalic ? "italic" : "normal",
                }}
              >
                任务清单 Aa 123
              </span>
              <span
                className="theme-font-preview__meta"
                style={{
                  fontFamily: previewFontStack,
                  fontSize: Math.max(MIN_FONT_SIZE, safeFontSize - 2),
                  fontWeight: fontBold ? 600 : 400,
                  fontStyle: fontItalic ? "italic" : "normal",
                }}
              >
                今天要完成的三件事，清晰易读。
              </span>
            </div>
            <p className="settings-hint">
              {fontsLoading
                ? "正在读取本地字体列表…"
                : fontsError
                  ? `未能读取本地字体，已显示常用字体（${systemFonts.length} 个）。`
                  : `已读取 ${systemFonts.length} 个本地字体，点击字体输入框可直接输入关键词筛选，或选择「系统默认」沿用应用字体。`}
              字号范围 {MIN_FONT_SIZE}–{MAX_FONT_SIZE}px，可切换加粗与倾斜；修改后点击「保存设置」生效。
            </p>
          </fieldset>

          <div className="settings-form__footer">
            <span className="settings-form__note">主题、字体、字号与文字样式修改随「保存设置」一起生效</span>
            <button type="submit" className="btn btn--primary" disabled={isDisabled}>
              {busy === "save" ? "保存中…" : "保存设置"}
            </button>
          </div>
        </form>
      </section>
    );
  }

  function renderProfileSection() {
    const color = getAvatarColor(avatarColor);
    const previewAvatarText =
      Array.from(avatarText.trim()).slice(0, 2).join("") ||
      Array.from(displayName.trim())[0] ||
      "我";
    const previewName = displayName.trim() || "我的待办";
    const previewSubtitle = subtitle.trim();

    return (
      <section className="settings-card" aria-labelledby="settings-profile-title">
        <div className="settings-card__head">
          <div>
            <h3 id="settings-profile-title">侧边栏资料</h3>
            <p>自定义侧边栏顶部显示的头像与文字，修改后保存即可生效。</p>
          </div>
        </div>

        <div className="profile-preview" aria-hidden="true">
          <span
            className="avatar"
            style={{
              background: `linear-gradient(135deg, ${color.from}, ${color.to})`,
              boxShadow: `0 2px 6px ${color.to}40`,
            }}
          >
            {previewAvatarText}
          </span>
          <span className="sidebar__profile-text">
            <span className="sidebar__name">{previewName}</span>
            {previewSubtitle && <span className="sidebar__sub">{previewSubtitle}</span>}
          </span>
        </div>

        <form className="settings-form" onSubmit={handleSubmit}>
          <label className="dialog__field">
            <span>显示名称</span>
            <input
              type="text"
              value={displayName}
              onChange={(event) => setDisplayName(event.currentTarget.value)}
              placeholder="我的待办"
              maxLength={24}
              autoComplete="off"
              disabled={disabled}
            />
          </label>

          <label className="dialog__field">
            <span>副标题</span>
            <input
              type="text"
              value={subtitle}
              onChange={(event) => setSubtitle(event.currentTarget.value)}
              placeholder="留空则隐藏副标题"
              maxLength={40}
              autoComplete="off"
              disabled={disabled}
            />
          </label>

          <label className="dialog__field">
            <span>头像文字（最多 2 个字符）</span>
            <input
              type="text"
              value={avatarText}
              onChange={(event) => setAvatarText(event.currentTarget.value)}
              placeholder="我"
              maxLength={2}
              autoComplete="off"
              disabled={disabled}
            />
          </label>

          <fieldset className="profile-colors">
            <legend>头像颜色</legend>
            <div className="swatches">
              {AVATAR_COLORS.map((item) => {
                const selected = item.id === avatarColor;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`swatch${selected ? " swatch--selected" : ""}`}
                    style={{ background: `linear-gradient(135deg, ${item.from}, ${item.to})` }}
                    onClick={() => setAvatarColor(item.id)}
                    aria-label={item.label}
                    aria-pressed={selected}
                    title={item.label}
                    disabled={disabled}
                  >
                    {selected && <CheckIcon size={14} />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="settings-form__footer">
            <span className="settings-form__note">
              头像文字留空时自动使用显示名称的首字；副标题留空则只显示名称
            </span>
            <button type="submit" className="btn btn--primary" disabled={disabled}>
              {busy === "save" ? "保存中…" : "保存设置"}
            </button>
          </div>
        </form>
      </section>
    );
  }

  function renderGitSection() {
    return (
      <>
        <section className="settings-card" aria-labelledby="settings-git-title">
          <div className="settings-card__head">
            <div>
              <h3 id="settings-git-title">远端仓库</h3>
              <p>任务数据保存为仓库中的 todo-state.json，本地配置保存为 settings.json，背景图片保存为 theme-images/ 目录，使用本机 Git 凭据访问。</p>
            </div>
            <div className="settings-toggle">
              <span id="auto-sync-label">自动同步</span>
              <button
                type="button"
                role="switch"
                aria-checked={autoSync}
                aria-labelledby="auto-sync-label"
                className="switch"
                onClick={() => setAutoSync((value) => !value)}
                disabled={disabled}
              >
                <span className="switch__thumb" aria-hidden="true" />
              </button>
            </div>
          </div>

          <form className="settings-form" noValidate onSubmit={handleSubmit}>
            <label className="dialog__field">
              <span>仓库地址</span>
              <input
                type="text"
                value={remoteUrl}
                onChange={(event) => {
                  setRemoteUrl(event.currentTarget.value);
                  setConfirmPull(false);
                }}
                placeholder="https://github.com/you/todo-data.git"
                spellCheck={false}
                autoComplete="off"
                disabled={disabled}
              />
            </label>

            <label className="dialog__field">
              <span>分支</span>
              <input
                type="text"
                value={branch}
                onChange={(event) => {
                  setBranch(event.currentTarget.value);
                  setConfirmPull(false);
                }}
                placeholder="main"
                spellCheck={false}
                autoComplete="off"
                disabled={disabled}
              />
            </label>

            <label className="dialog__field">
              <span>同步间隔（分钟）</span>
              <input
                type="number"
                min={MIN_SYNC_INTERVAL_MINUTES}
                max={MAX_SYNC_INTERVAL_MINUTES}
                step={1}
                value={syncIntervalInput}
                onChange={(event) => setSyncIntervalInput(event.currentTarget.value)}
                placeholder={String(DEFAULT_SYNC_INTERVAL_MINUTES)}
                disabled={disabled}
              />
            </label>

            <p className="settings-hint">
              开启「自动同步」后，应用启动时会检查一次远端，并按此间隔定时检查个人 Git 远端是否有变更，检测到变更时自动拉取最新数据；团队清单可在其同步栏中单独配置同步间隔，未单独配置的团队清单跟随此间隔。允许{" "}
              {MIN_SYNC_INTERVAL_MINUTES}–{MAX_SYNC_INTERVAL_MINUTES} 分钟。
            </p>

            <div className="settings-form__footer">
              <span className="settings-form__note">
                支持 https://、ssh://、git@ 与 file:// 地址
              </span>
              <button type="submit" className="btn btn--primary" disabled={disabled}>
                {busy === "save" ? "保存中…" : "保存设置"}
              </button>
            </div>
          </form>
        </section>

        <section className="settings-card" aria-labelledby="settings-sync-title">
          <div className="settings-card__head">
            <div>
              <h3 id="settings-sync-title">同步操作</h3>
              <p>首次连接请推送当前任务与配置；在其他设备上可从远端拉取恢复。</p>
            </div>
          </div>

          <div className="settings-actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={handlePush}
              disabled={disabled || !hasUrl}
            >
              {busy === "push" ? "推送中…" : "推送当前数据"}
            </button>

            {confirmPull ? (
              <>
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={handlePull}
                  disabled={disabled}
                >
                  确认覆盖本地
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setConfirmPull(false)}
                  disabled={disabled}
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handlePull}
                disabled={disabled || !hasUrl}
              >
                {busy === "pull" ? "拉取中…" : "从远端拉取"}
              </button>
            )}
          </div>
          <p className="settings-hint">
            推送会一并提交任务数据、本地配置（个人资料、外观主题、字体、字号与文字样式等，不含数据目录、自动同步开关、同步间隔与仓库设置）以及设置中引用的背景图片（theme-images/）；拉取会用远端任务覆盖本机任务并恢复远端配置与背景图片，同时保留本机数据目录、自动同步开关、同步间隔与仓库设置。
          </p>
        </section>
      </>
    );
  }

  function renderStorageSection() {
    return (
      <section className="settings-card" aria-labelledby="settings-storage-config-title">
        <div className="settings-card__head">
          <div>
            <h3 id="settings-storage-config-title">数据目录</h3>
            <p>
              任务文件 todo-state.json 与 Git 同步缓存保存在该目录；留空则使用应用默认数据目录。背景图片与 settings.json 位于应用默认数据目录的 theme-images/ 中，不受切换数据目录影响。
            </p>
          </div>
        </div>

        <form className="settings-form" onSubmit={handleSubmit}>
          <label className="dialog__field">
            <span>本地数据目录</span>
            <div className="settings-path-field">
              <input
                type="text"
                value={dataDir}
                onChange={(event) => setDataDir(event.currentTarget.value)}
                placeholder="留空使用默认数据目录"
                spellCheck={false}
                autoComplete="off"
                disabled={disabled}
              />
              {dataDir.trim() && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setDataDir("")}
                  disabled={disabled}
                >
                  使用默认
                </button>
              )}
            </div>
          </label>

          <p className="settings-hint">
            请填写绝对路径，目录不存在时保存后会自动创建。切换目录时：若新目录已有
            todo-state.json 会加载该数据，否则会把当前任务写入新目录。设置文件
            settings.json 始终保存在应用默认数据目录。
          </p>

          <div className="settings-form__footer">
            <span className="settings-form__note">
              例如 /Users/you/Documents/task-list-data
            </span>
            <button type="submit" className="btn btn--primary" disabled={disabled}>
              {busy === "save" ? "保存中…" : "保存设置"}
            </button>
          </div>
        </form>
      </section>
    );
  }

  function renderAboutSection() {
    return (
      <>
        <section className="settings-card" aria-labelledby="settings-about-title">
          <div className="settings-card__head">
            <div>
              <h3 id="settings-about-title">应用信息</h3>
              <p>当前运行环境与版本信息。</p>
            </div>
          </div>
          <dl className="settings-info">
            <div>
              <dt>应用名称</dt>
              <dd>{systemInfo?.appName ?? "任务清单"}</dd>
            </div>
            <div>
              <dt>版本</dt>
              <dd>{systemInfo?.appVersion ?? "—"}</dd>
            </div>
            <div>
              <dt>运行环境</dt>
              <dd>{bridge.isTauri ? "Tauri 桌面端" : "浏览器预览（模拟存储）"}</dd>
            </div>
            <div>
              <dt>系统</dt>
              <dd>{systemInfo ? `${systemInfo.os} · ${systemInfo.arch}` : "—"}</dd>
            </div>
          </dl>
        </section>

        <section className="settings-card" aria-labelledby="settings-storage-title">
          <div className="settings-card__head">
            <div>
              <h3 id="settings-storage-title">本地存储</h3>
              <p>以下文件默认位于应用数据目录，可在「本地存储」中修改数据目录；浏览器预览使用 localStorage 模拟。</p>
            </div>
          </div>
          <ul className="settings-file-list">
            <li>
              <code>todo-state.json</code>
              <span>任务数据</span>
            </li>
            <li>
              <code>settings.json</code>
              <span>应用设置</span>
            </li>
            <li>
              <code>theme-images/</code>
              <span>背景图片（与 settings.json 同目录）</span>
            </li>
            <li>
              <code>git-sync/</code>
              <span>Git 同步缓存仓库</span>
            </li>
          </ul>
        </section>
      </>
    );
  }

  const meta = SECTION_META[section];

  return (
    <>
      <div className="settings-page">
        <header className="settings-page__header">
          <button
            type="button"
            className="icon-button"
            onClick={onBack}
            aria-label="返回任务列表"
            title="返回"
          >
            <ChevronLeftIcon size={20} />
          </button>
          <div>
            <h1 className="settings-page__title">设置</h1>
            <p className="settings-page__subtitle">管理同步与偏好</p>
          </div>
        </header>

        <div className="settings-page__body">
          <nav className="settings-nav" aria-label="设置分类">
            {SECTION_IDS.map((id) => {
              const active = id === section;
              return (
                <button
                  key={id}
                  type="button"
                  className={`settings-nav__item${active ? " settings-nav__item--active" : ""}`}
                  onClick={() => selectSection(id)}
                  aria-current={active ? "page" : undefined}
                >
                  {id === "profile" ? (
                    <UserIcon size={17} />
                  ) : id === "appearance" ? (
                    <PaletteIcon size={17} />
                  ) : id === "git" ? (
                    <GitBranchIcon size={17} />
                  ) : id === "storage" ? (
                    <FolderIcon size={17} />
                  ) : (
                    <InfoIcon size={17} />
                  )}
                  <span>{SECTION_META[id].label}</span>
                </button>
              );
            })}
          </nav>

          <div className="settings-panel">
            <div className="settings-panel__inner">
              <div className="settings-panel__head">
                <h2>{meta.label}</h2>
                <p>{meta.description}</p>
              </div>
              {section === "profile"
                ? renderProfileSection()
                : section === "appearance"
                  ? renderAppearanceSection()
                  : section === "git"
                    ? renderGitSection()
                    : section === "storage"
                      ? renderStorageSection()
                      : renderAboutSection()}
            </div>
          </div>
        </div>
      </div>

      {loginPrompt && (
        <GitLoginDialog
          remoteUrl={loginPrompt.remoteUrl}
          host={loginPrompt.host}
          initialUsername={loginPrompt.username}
          onClose={() => setLoginPrompt(null)}
          onSuccess={handleLoginSuccess}
        />
      )}

      {lightboxImage && (
        <div
          className="dialog-backdrop theme-lightbox-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLightboxImage(null);
          }}
        >
          <div
            className="theme-lightbox"
            role="dialog"
            aria-modal="true"
            aria-labelledby="theme-lightbox-title"
          >
            <div className="theme-lightbox__head">
              <h2 id="theme-lightbox-title">背景图片预览</h2>
              <button
                ref={previewCloseRef}
                type="button"
                className="theme-lightbox__close"
                onClick={() => setLightboxImage(null)}
                aria-label="关闭图片预览"
                title="关闭"
              >
                <CloseIcon size={18} />
              </button>
            </div>
            <div className="theme-lightbox__image-wrap">
              <img
                className="theme-lightbox__image"
                src={
                  lightboxImage.startsWith("data:")
                    ? lightboxImage
                    : (imageUrls[lightboxImage] ?? "")
                }
                alt="背景图片预览大图"
              />
            </div>
            <div className="theme-lightbox__foot">
              <span>按 Esc 或点击空白处关闭</span>
              {lightboxImage !== themeImage && (
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  onClick={() => {
                    selectBackgroundImage(lightboxImage);
                    setLightboxImage(null);
                  }}
                >
                  设为背景
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div className="toast-region">
          <div
            className={`toast${feedback.kind === "error" ? " toast--error" : ""}`}
            role={feedback.kind === "error" ? "alert" : "status"}
          >
            <span className="toast__message">{feedback.text}</span>
            <button
              type="button"
              className="toast__close"
              onClick={() => setFeedback(null)}
              aria-label="关闭提示"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
