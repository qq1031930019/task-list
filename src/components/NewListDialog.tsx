import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { CheckIcon } from "./icons";

export const LIST_COLORS = [
  { value: "#2564cf", name: "蓝色" },
  { value: "#8764b8", name: "紫色" },
  { value: "#107c10", name: "绿色" },
  { value: "#ca5010", name: "橙色" },
  { value: "#0099bc", name: "青色" },
  { value: "#c4314b", name: "红色" },
  { value: "#c239b3", name: "洋红" },
  { value: "#605e5c", name: "灰色" },
] as const;

const DEFAULT_COLOR = LIST_COLORS[0].value;

interface NewListDialogProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, color: string) => void;
}

export function NewListDialog({ open, onClose, onCreate }: NewListDialogProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(DEFAULT_COLOR);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setColor(DEFAULT_COLOR);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed, color);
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
        aria-labelledby="new-list-title"
        onSubmit={handleSubmit}
      >
        <h2 id="new-list-title">新建列表</h2>

        <label className="dialog__field">
          <span>列表名称</span>
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder="例如：购物清单"
            maxLength={30}
          />
        </label>

        <div className="dialog__field">
          <span>颜色</span>
          <div className="swatches" role="group" aria-label="选择列表颜色">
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
                >
                  {selected && <CheckIcon size={14} strokeWidth={2.8} />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn--primary" disabled={name.trim().length === 0}>
            创建
          </button>
        </div>
      </form>
    </div>
  );
}
