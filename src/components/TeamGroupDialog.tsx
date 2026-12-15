import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import type { TeamGroup } from "../todo/types";
import { FolderIcon, TrashIcon } from "./icons";

export type TeamGroupDialogMode = "create" | "rename" | "delete";

interface TeamGroupDialogProps {
  mode: TeamGroupDialogMode;
  group: TeamGroup | null;
  onClose: () => void;
  onCreate: (name: string) => string | null;
  onRename: (groupId: string, name: string) => string | null;
  onDelete: (groupId: string) => void;
}

export function TeamGroupDialog({
  mode,
  group,
  onClose,
  onCreate,
  onRename,
  onDelete,
}: TeamGroupDialogProps) {
  const [name, setName] = useState(mode === "rename" && group ? group.name : "");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(mode === "rename" && group ? group.name : "");
    setError(null);
    if (mode === "delete") return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [mode, group]);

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
    if (mode === "delete") {
      if (!group) return;
      onDelete(group.id);
      onClose();
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请填写分组名称");
      return;
    }
    const result =
      mode === "create" ? onCreate(trimmed) : group ? onRename(group.id, trimmed) : "分组不存在";
    if (result) {
      setError(result);
      return;
    }
    onClose();
  }

  const isDelete = mode === "delete";
  const title =
    mode === "create" ? "创建团队分组" : mode === "rename" ? "重命名分组" : "删除分组";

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
        aria-labelledby="team-group-title"
        onSubmit={handleSubmit}
      >
        <div className="dialog__head">
          <span
            className={`dialog__icon${isDelete ? " dialog__icon--danger" : ""}`}
            aria-hidden="true"
          >
            {isDelete ? <TrashIcon size={18} /> : <FolderIcon size={18} />}
          </span>
          <div>
            <h2 id="team-group-title">{title}</h2>
            {!isDelete && <p className="dialog__subtitle">用分组归类多个团队任务清单。</p>}
          </div>
        </div>

        {isDelete ? (
          <p className="dialog__message">
            删除分组“{group?.name ?? ""}”后，分组内的任务清单会保留为未分组，不会被删除。
          </p>
        ) : (
          <label className="dialog__field">
            <span>分组名称</span>
            <input
              ref={inputRef}
              type="text"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder="例如：产品团队"
              maxLength={30}
            />
          </label>
        )}

        {error && (
          <p className="dialog__error" role="alert">
            {error}
          </p>
        )}

        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className={`btn ${isDelete ? "btn--danger" : "btn--primary"}`}
            disabled={!isDelete && name.trim().length === 0}
          >
            {isDelete ? "删除分组" : mode === "create" ? "创建分组" : "保存名称"}
          </button>
        </div>
      </form>
    </div>
  );
}
