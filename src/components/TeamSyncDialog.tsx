import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import {
  MAX_SYNC_INTERVAL_MINUTES,
  MIN_SYNC_INTERVAL_MINUTES,
  validateSyncIntervalInput,
} from "../settings";
import { GitBranchIcon } from "./icons";

interface TeamSyncDialogProps {
  listName: string;
  remoteUrl: string;
  branch: string;
  /** 团队当前独立配置的间隔；null 表示跟随全局同步间隔 */
  overrideMinutes: number | null;
  globalMinutes: number;
  onClose: () => void;
  /** 返回错误文案；返回 null 表示保存成功 */
  onSave: (minutes: number | null) => string | null;
}

function formatRemoteLabel(remoteUrl: string): string {
  return remoteUrl.replace(/^(https?:\/\/|ssh:\/\/|git@)/, "").replace(/\.git$/, "");
}

export function TeamSyncDialog({
  listName,
  remoteUrl,
  branch,
  overrideMinutes,
  globalMinutes,
  onClose,
  onSave,
}: TeamSyncDialogProps) {
  const [followGlobal, setFollowGlobal] = useState(overrideMinutes === null);
  const [minutesInput, setMinutesInput] = useState(String(overrideMinutes ?? globalMinutes));
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const switchRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (followGlobal) {
        switchRef.current?.focus();
      } else {
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [followGlobal]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (followGlobal) {
      const result = onSave(null);
      if (result) {
        setError(result);
        return;
      }
      onClose();
      return;
    }
    const validation = validateSyncIntervalInput(minutesInput);
    if (validation) {
      setError(validation);
      return;
    }
    const result = onSave(Number(minutesInput.trim()));
    if (result) {
      setError(result);
      return;
    }
    onClose();
  }

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-sync-title"
        noValidate
        onSubmit={handleSubmit}
      >
        <div className="dialog__head">
          <span className="dialog__icon" aria-hidden="true">
            <GitBranchIcon size={18} />
          </span>
          <div>
            <h2 id="team-sync-title">团队同步间隔</h2>
            <p className="dialog__subtitle">
              配置“{listName}”定时检查 Git 远端变更的间隔。
            </p>
          </div>
        </div>

        <p className="dialog__hint">
          {formatRemoteLabel(remoteUrl)} · 分支 {branch}
        </p>

        <div className="team-sync-option">
          <span id="team-sync-follow-label">
            跟随全局同步间隔（当前 {globalMinutes} 分钟）
          </span>
          <button
            ref={switchRef}
            type="button"
            role="switch"
            aria-checked={followGlobal}
            aria-labelledby="team-sync-follow-label"
            className="switch"
            onClick={() => {
              setFollowGlobal((value) => !value);
              setError(null);
            }}
          >
            <span className="switch__thumb" aria-hidden="true" />
          </button>
        </div>

        {!followGlobal && (
          <label className="dialog__field">
            <span>同步间隔（分钟）</span>
            <input
              ref={inputRef}
              type="number"
              min={MIN_SYNC_INTERVAL_MINUTES}
              max={MAX_SYNC_INTERVAL_MINUTES}
              step={1}
              value={minutesInput}
              onChange={(event) => {
                setMinutesInput(event.currentTarget.value);
                setError(null);
              }}
              placeholder={String(globalMinutes)}
            />
          </label>
        )}

        <p className="dialog__hint">
          开启设置页的「自动同步」后，该团队清单会按此间隔定时检查远端仓库，检测到变更时自动拉取；允许{" "}
          {MIN_SYNC_INTERVAL_MINUTES}–{MAX_SYNC_INTERVAL_MINUTES} 分钟。
        </p>

        {error && (
          <p className="dialog__error" role="alert">
            {error}
          </p>
        )}

        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn--primary">
            保存设置
          </button>
        </div>
      </form>
    </div>
  );
}
