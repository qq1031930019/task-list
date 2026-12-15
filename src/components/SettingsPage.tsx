import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { bridge } from "../bridge";
import type { SystemInfo } from "../bridge";
import {
  AVATAR_COLORS,
  getAvatarColor,
  normalizeSettings,
  validateDataDir,
  validateGitConfig,
} from "../settings";
import type { AppSettings, SettingsActionResult } from "../settings";
import {
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  FolderIcon,
  GitBranchIcon,
  InfoIcon,
  UserIcon,
} from "./icons";

export type SettingsSection = "profile" | "git" | "storage" | "about";

interface SettingsPageProps {
  settings: AppSettings;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onBack: () => void;
  onSave: (settings: AppSettings) => Promise<SettingsActionResult>;
  onPush: (settings: AppSettings) => Promise<SettingsActionResult>;
  onPull: (settings: AppSettings) => Promise<SettingsActionResult>;
}

const SECTION_IDS: SettingsSection[] = ["profile", "git", "storage", "about"];

const SECTION_META: Record<SettingsSection, { label: string; description: string }> = {
  profile: {
    label: "个人资料",
    description: "自定义侧边栏顶部的头像与文字",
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
  const [displayName, setDisplayName] = useState(settings.displayName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [avatarText, setAvatarText] = useState(settings.avatarText);
  const [avatarColor, setAvatarColor] = useState(settings.avatarColor);
  const [dataDir, setDataDir] = useState(settings.dataDir);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [confirmPull, setConfirmPull] = useState(false);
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

  // 操作反馈以 Toast 展示，避免内联提示插入页面导致滚动位置跳动
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(
      () => setFeedback(null),
      feedback.kind === "error" ? 6000 : 3000,
    );
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // 保存后设置回写（含切换目录失败后的回滚）时同步本地表单
  useEffect(() => {
    setRemoteUrl(settings.gitRemoteUrl);
    setBranch(settings.gitBranch);
    setAutoSync(settings.autoSync);
    setDisplayName(settings.displayName);
    setSubtitle(settings.subtitle);
    setAvatarText(settings.avatarText);
    setAvatarColor(settings.avatarColor);
    setDataDir(settings.dataDir);
  }, [settings]);

  const disabled = busy !== null;
  const hasUrl = remoteUrl.trim().length > 0;

  function selectSection(next: SettingsSection) {
    setConfirmPull(false);
    setFeedback(null);
    onSectionChange(next);
  }

  function getDraft(): AppSettings {
    return normalizeSettings({
      gitRemoteUrl: remoteUrl,
      gitBranch: branch,
      autoSync,
      displayName,
      subtitle,
      avatarText,
      avatarColor,
      dataDir,
    });
  }

  function applyDraft(draft: AppSettings) {
    setRemoteUrl(draft.gitRemoteUrl);
    setBranch(draft.gitBranch);
    setAutoSync(draft.autoSync);
    setDisplayName(draft.displayName);
    setSubtitle(draft.subtitle);
    setAvatarText(draft.avatarText);
    setAvatarColor(draft.avatarColor);
    setDataDir(draft.dataDir);
  }

  function showFeedback(result: SettingsActionResult, fallback: string) {
    if (result.error) {
      setFeedback({ kind: "error", text: result.error });
    } else {
      setFeedback({ kind: "success", text: result.message ?? fallback });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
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
    setBusy("save");
    setFeedback(null);
    setConfirmPull(false);
    const result = await onSave(draft);
    setBusy(null);
    applyDraft(draft);
    showFeedback(result, "设置已保存");
  }

  async function handlePush() {
    if (busy) return;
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
    setBusy("push");
    setFeedback(null);
    setConfirmPull(false);
    const result = await onPush(draft);
    setBusy(null);
    applyDraft(draft);
    showFeedback(result, "已推送到远端");
  }

  async function handlePull() {
    if (busy) return;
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
    setBusy("pull");
    setFeedback(null);
    const result = await onPull(draft);
    setBusy(null);
    applyDraft(draft);
    showFeedback(result, "已从远端恢复任务数据");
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
              <p>任务数据会保存为仓库中的 todo-state.json，使用本机 Git 凭据访问。</p>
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

          <form className="settings-form" onSubmit={handleSubmit}>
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
              <p>首次连接请推送当前数据；在其他设备上可从远端拉取恢复。</p>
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
            拉取会用远端数据覆盖本机任务；推送与拉取会一并保存当前填写的仓库配置。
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
              任务文件 todo-state.json 与 Git 同步缓存保存在该目录；留空则使用应用默认数据目录。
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
                : section === "git"
                  ? renderGitSection()
                  : section === "storage"
                    ? renderStorageSection()
                    : renderAboutSection()}
            </div>
          </div>
        </div>
      </div>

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
