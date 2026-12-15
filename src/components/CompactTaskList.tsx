import { useEffect, useMemo, useRef } from "react";

import { resolveViewTitle, selectTasks } from "../todo/selectors";
import type { TodoState, TodoTask, ViewId } from "../todo/types";
import { describeDue } from "../todo/utils";
import { CheckIcon, CloseIcon, StarIcon } from "./icons";

interface CompactTaskListProps {
  state: TodoState;
  viewId: ViewId;
  onToggleTask: (id: string) => void;
  onExit: () => void;
}

/** 精简模式：仅展示当前视图的待办任务，支持勾选完成与 Esc 退出 */
export function CompactTaskList({ state, viewId, onToggleTask, onExit }: CompactTaskListProps) {
  const rootRef = useRef<HTMLElement>(null);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const { active } = useMemo(() => selectTasks(state, viewId, ""), [state, viewId]);
  const title = resolveViewTitle(state, viewId);

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  // 完成任务后焦点移到原位置的下一条任务，没有剩余任务时落到退出按钮
  useEffect(() => {
    const index = pendingFocusIndexRef.current;
    if (index === null) return;
    pendingFocusIndexRef.current = null;
    const buttons = rootRef.current?.querySelectorAll<HTMLElement>(".compact-row__check");
    const target =
      buttons && buttons.length > 0
        ? buttons[Math.min(index, buttons.length - 1)]
        : rootRef.current?.querySelector<HTMLElement>(".compact-view__exit");
    target?.focus();
  }, [active]);

  function handleComplete(task: TodoTask, index: number) {
    pendingFocusIndexRef.current = index;
    onToggleTask(task.id);
  }

  return (
    <section
      ref={rootRef}
      className="compact-view"
      aria-label={`精简模式 · ${title}`}
      tabIndex={-1}
    >
      <div className="compact-view__inner">
        <header className="compact-view__header">
          <div>
            <p className="compact-view__eyebrow">精简模式</p>
            <h1 className="compact-view__title">{title}</h1>
          </div>
          <button type="button" className="btn btn--ghost compact-view__exit" onClick={onExit}>
            <CloseIcon size={15} />
            <span>退出</span>
          </button>
        </header>

        <p className="compact-view__summary" role="status">
          {active.length > 0
            ? `还有 ${active.length} 项待办，点击左侧圆圈完成任务`
            : "当前没有待办任务"}
        </p>

        {active.length > 0 ? (
          <ul className="compact-list">
            {active.map((task, index) => (
              <CompactRow
                key={task.id}
                task={task}
                onComplete={() => handleComplete(task, index)}
              />
            ))}
          </ul>
        ) : (
          <div className="compact-empty">
            <span className="compact-empty__icon" aria-hidden="true">
              <CheckIcon size={28} />
            </span>
            <h2>全部完成</h2>
            <p>当前视图里的待办任务都已完成，可以退出精简模式继续安排下一项。</p>
          </div>
        )}

        <p className="compact-view__hint">
          <kbd>Esc</kbd>退出精简模式
        </p>
      </div>
    </section>
  );
}

function CompactRow({ task, onComplete }: { task: TodoTask; onComplete: () => void }) {
  const due = task.dueDate ? describeDue(task.dueDate) : null;

  return (
    <li className="compact-row">
      <button
        type="button"
        className="check check--large compact-row__check"
        onClick={onComplete}
        aria-label={`完成“${task.title}”`}
        title="标记为已完成"
      >
        <CheckIcon size={13} strokeWidth={2.6} className="check__icon" />
      </button>
      <span className="compact-row__title">{task.title}</span>
      {task.important && (
        <StarIcon size={15} filled className="compact-row__star" aria-hidden="true" />
      )}
      {due && (
        <span className={`compact-row__due${due.overdue ? " compact-row__due--overdue" : ""}`}>
          {due.label}
        </span>
      )}
    </li>
  );
}
