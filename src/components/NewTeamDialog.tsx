import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { bridge } from "../bridge";
import type { GitCredentialStatus } from "../bridge";
import { validateGitConfig } from "../settings";
import { GitLoginDialog } from "./GitLoginDialog";
import { CheckIcon, GitBranchIcon } from "./icons";
import { LIST_COLORS } from "./NewListDialog";

const DEFAULT_COLOR = LIST_COLORS[0].value;

export interface NewTeamInput {
  name: string;
  color: string;
  remoteUrl: string;
  branch: string;
  groupId: string | null;
}

export interface NewTeamResult {
  error: string | null;
}

interface NewTeamDialogProps {
  open: boolean;
  /** 发起创建时所在的分组；为空则创建为未分组清单 */
  initialGroupId: string | null;
  onClose: () => void;
  onCreate: (input: NewTeamInput) => Promise<NewTeamResult>;
}

export function NewTeamDialog({
  open,
  initialGroupId,
  onClose,
  onCreate,
}: NewTeamDialogProps) {
  const [name, setName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [color, setColor] = useState<string>(DEFAULT_COLOR);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [credentialPrompt, setCredentialPrompt] = useState<GitCredentialStatus | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setRemoteUrl("");
    setBranch("main");
    setColor(DEFAULT_COLOR);
    setError(null);
    setSubmitting(false);
    setCredentialPrompt(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting && !credentialPrompt) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, submitting, credentialPrompt, onClose]);

  if (!open) return null;

  async function runCreate() {
    const trimmedName = name.trim();
    setError(null);
    setSubmitting(true);
    try {
      const result = await onCreate({
        name: trimmedName,
        color,
        remoteUrl: remoteUrl.trim(),
        branch: branch.trim() || "main",
        groupId: initialGroupId ?? null,
      });
      if (result.error) {
        setError(result.error);
        setSubmitting(false);
        return;
      }
      onClose();
    } catch (createError: unknown) {
      setError(createError instanceof Error ? createError.message : String(createError));
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("请填写团队清单名称");
      return;
    }
    const configError = validateGitConfig(remoteUrl, branch);
    if (configError) {
      setError(configError);
      return;
    }

    setError(null);
    setSubmitting(true);
    let status: GitCredentialStatus;
    try {
      status = await bridge.gitCheckCredentials(remoteUrl.trim());
    } catch (checkError: unknown) {
      setError(checkError instanceof Error ? checkError.message : String(checkError));
      setSubmitting(false);
      return;
    }
    if (!status.authenticated) {
      setSubmitting(false);
      if (status.protocol === "https" || status.protocol === "http") {
        setCredentialPrompt(status);
      } else {
        setError(status.message ?? "未检测到本地 Git 登录凭证，请先配置登录信息");
      }
      return;
    }
    await runCreate();
  }

  function handleLoginSuccess() {
    setCredentialPrompt(null);
    void runCreate();
  }

  const closeIfIdle = () => {
    if (!submitting) onClose();
  };

  return (
    <>
      <div
        className="dialog-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeIfIdle();
        }}
      >
        <form
          className="dialog dialog--wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-team-title"
          onSubmit={handleSubmit}
        >
        <div className="dialog__head">
          <span className="dialog__icon" aria-hidden="true">
            <GitBranchIcon size={18} />
          </span>
          <div>
            <h2 id="new-team-title">通过 Git 创建团队清单</h2>
            <p className="dialog__subtitle">连接团队共享仓库，让成员共同维护同一份任务清单。</p>
          </div>
        </div>

        <label className="dialog__field">
          <span>团队清单名称</span>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="例如：产品迭代任务"
            maxLength={30}
            disabled={submitting}
          />
        </label>

        <label className="dialog__field">
          <span>Git 仓库地址</span>
          <input
            type="text"
            inputMode="url"
            value={remoteUrl}
            onChange={(event) => setRemoteUrl(event.currentTarget.value)}
            placeholder="https://github.com/team/tasks.git"
            autoComplete="off"
            spellCheck={false}
            disabled={submitting}
            aria-describedby="team-repo-hint"
          />
        </label>

        <label className="dialog__field">
          <span>分支</span>
          <input
            type="text"
            value={branch}
            onChange={(event) => setBranch(event.currentTarget.value)}
            placeholder="main"
            autoComplete="off"
            spellCheck={false}
            disabled={submitting}
          />
        </label>

        <p className="dialog__hint" id="team-repo-hint">
          团队任务会保存到仓库根目录的 <code>team-task-list.json</code>。若该分支已有团队清单，将直接加载现有任务；否则会创建并推送初始清单。
        </p>

        <div className="dialog__field">
          <span>颜色</span>
          <div className="swatches" role="group" aria-label="选择团队清单颜色">
            {LIST_COLORS.map((option) => {
              const selected = option.value === color;
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`swatch${selected ? " swatch--selected" : ""}`}
                  style={{
                    backgroundColor: option.value,
                    boxShadow: selected
                      ? `0 0 0 2px var(--surface), 0 0 0 4px ${option.value}`
                      : undefined,
                  }}
                  onClick={() => setColor(option.value)}
                  aria-label={option.name}
                  aria-pressed={selected}
                  title={option.name}
                  disabled={submitting}
                >
                  {selected && <CheckIcon size={14} strokeWidth={2.8} />}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="dialog__error" role="alert">
            {error}
          </p>
        )}

        <div className="dialog__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={closeIfIdle}
            disabled={submitting}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={submitting || name.trim().length === 0 || remoteUrl.trim().length === 0}
          >
            {submitting ? "正在连接 Git…" : "创建团队清单"}
          </button>
        </div>
      </form>
      </div>

      {credentialPrompt && (
        <GitLoginDialog
          remoteUrl={remoteUrl.trim()}
          host={credentialPrompt.host}
          initialUsername={credentialPrompt.username}
          onClose={() => setCredentialPrompt(null)}
          onSuccess={handleLoginSuccess}
        />
      )}
    </>
  );
}
