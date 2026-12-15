import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import type { TodoTask } from "../todo/types";
import { addDaysISO, todayISO } from "../todo/utils";
import { CalendarIcon, CloseIcon, NoteIcon, StarIcon, SunIcon, TrashIcon } from "./icons";

interface TaskContextMenuProps {
  task: TodoTask;
  x: number;
  y: number;
  onClose: () => void;
  onOpen: () => void;
  onToggleImportant: () => void;
  onToggleMyDay: () => void;
  onSetDue: (iso: string | null) => void;
  onDelete: () => void;
}

/** 任务行右键功能菜单：键盘可导航、点击外部或 Esc 关闭 */
export function TaskContextMenu({
  task,
  x,
  y,
  onClose,
  onOpen,
  onToggleImportant,
  onToggleMyDay,
  onSetDue,
  onDelete,
}: TaskContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // 首次挂载后聚焦第一个菜单项
  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus();
  }, []);

  // 关闭后若焦点仍在菜单内，把焦点还给任务行
  useEffect(() => {
    const el = menuRef.current;
    return () => {
      if (!el?.contains(document.activeElement)) return;
      const row = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(task.id)}"]`);
      const target = row?.querySelector<HTMLElement>(".task-row__body") ?? row;
      target?.focus();
    };
  }, [task.id]);

  // 避免菜单超出视口
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const margin = 8;
    setPos({
      left: Math.max(margin, Math.min(x, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - height - margin)),
    });
  }, [x, y]);

  // 点击外部、窗口尺寸变化或滚动时关闭
  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function handleScroll() {
      onClose();
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [onClose]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      onClose();
      return;
    }

    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = (current + delta + items.length) % items.length;
      items[next]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  function run(action: () => void) {
    onClose();
    action();
  }

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label="任务操作"
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item"
        onClick={() => run(onOpen)}
      >
        <NoteIcon size={16} />
        <span>打开详情</span>
      </button>

      <div className="context-menu__divider" role="separator" />

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item"
        onClick={() => run(onToggleImportant)}
      >
        <StarIcon size={16} filled={task.important} />
        <span>{task.important ? "取消标记重要" : "标记为重要"}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item"
        onClick={() => run(onToggleMyDay)}
      >
        <SunIcon size={16} />
        <span>{task.myDay ? "从我的一天移除" : "添加到我的一天"}</span>
      </button>

      <div className="context-menu__divider" role="separator" />

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item"
        onClick={() => run(() => onSetDue(todayISO()))}
      >
        <CalendarIcon size={16} />
        <span>今天到期</span>
      </button>

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item"
        onClick={() => run(() => onSetDue(addDaysISO(1)))}
      >
        <CalendarIcon size={16} />
        <span>明天到期</span>
      </button>

      {task.dueDate !== null && (
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="context-menu__item"
          onClick={() => run(() => onSetDue(null))}
        >
          <CloseIcon size={16} />
          <span>清除到期日期</span>
        </button>
      )}

      <div className="context-menu__divider" role="separator" />

      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="context-menu__item context-menu__item--danger"
        onClick={() => run(onDelete)}
      >
        <TrashIcon size={16} />
        <span>删除任务</span>
      </button>
    </div>
  );
}
