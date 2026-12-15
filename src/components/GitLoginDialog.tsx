import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { bridge } from "../bridge";
import { LockIcon } from "./icons";

interface GitLoginDialogProps {
  remoteUrl: string;
  host: string;
  initialUsername?: string | null;
  onClose: () => void;
  /** 登录成功并保存凭证后继续原本操作 */
  onSuccess: () => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function GitLoginDialog({
  remoteUrl,
  host,
  initialUsername,
  onClose,
  onSuccess,
}: GitLoginDialogProps) {
  const [username, setUsername] = useState(initialUsername ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (initialUsername?.trim()) passwordRef.current?.focus();
      else usernameRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [initialUsername]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [submitting, onClose]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError("请填写 Git 用户名");
      return;
    }
    if (!password) {
      setError("请填写密码或个人访问令牌");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await bridge.gitStoreCredentials(remoteUrl, trimmedUsername, password);
      setSubmitting(false);
      onSuccess();
    } catch (storeError: unknown) {
      setError(errorMessage(storeError));
      setSubmitting(false);
    }
  }

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        className="dialog dialog--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-login-title"
        onSubmit={handleSubmit}
      >
        <div className="dialog__head">
          <span className="dialog__icon" aria-hidden="true">
            <LockIcon size={18} />
          </span>
          <div>
            <h2 id="git-login-title">登录 Git</h2>
            <p className="dialog__subtitle">
              本地未检测到 {host || "该仓库"} 的登录凭证，请输入 Git 账号后继续。
            </p>
          </div>
        </div>

        <label className="dialog__field">
          <span>用户名</span>
          <input
            ref={usernameRef}
            type="text"
            value={username}
            onChange={(event) => setUsername(event.currentTarget.value)}
            placeholder="例如：octocat"
            autoComplete="username"
            spellCheck={false}
            disabled={submitting}
          />
        </label>

        <label className="dialog__field">
          <span>密码或访问令牌</span>
          <input
            ref={passwordRef}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
            placeholder="输入密码或个人访问令牌（PAT）"
            autoComplete="current-password"
            disabled={submitting}
          />
        </label>

        <p className="dialog__hint">
          凭证仅保存在本机应用本地数据中，不会写入 Git 配置文件；连接 GitHub、GitLab
          等平台时，建议将个人访问令牌（PAT）填写为密码。
        </p>

        {error && (
          <p className="dialog__error" role="alert">
            {error}
          </p>
        )}

        <div className="dialog__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onClose}
            disabled={submitting}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={submitting || username.trim().length === 0 || password.length === 0}
          >
            {submitting ? "正在登录 Git…" : "登录并继续"}
          </button>
        </div>
      </form>
    </div>
  );
}
