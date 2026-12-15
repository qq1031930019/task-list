import { useEffect, useMemo, useRef, useState } from "react";

import { bridge } from "../bridge";
import { resolveViewTitle, selectTasks } from "../todo/selectors";
import type { TodoState, TodoTask, ViewId } from "../todo/types";
import { describeDue } from "../todo/utils";
import { CheckIcon, StarIcon } from "./icons";

interface CompactTaskListProps {
  state: TodoState;
  viewId: ViewId;
  onToggleTask: (id: string) => void;
}

/** 鼠标进入精简窗口后延迟显示底部退出提示 */
const EXIT_HINT_DELAY_MS = 1200;

/** 精简模式：只保留当前视图的待办任务列表，支持勾选完成与 Esc 退出 */
export function CompactTaskList({ state, viewId, onToggleTask }: CompactTaskListProps) {
  const rootRef = useRef<HTMLElement>(null);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const [hintVisible, setHintVisible] = useState(false);
  const { active } = useMemo(() => selectTasks(state, viewId, ""), [state, viewId]);
  const title = resolveViewTitle(state, viewId);

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  function scheduleExitHint() {
    if (hintTimerRef.current !== null || hintVisible) return;
    hintTimerRef.current = window.setTimeout(() => {
      hintTimerRef.current = null;
      setHintVisible(true);
    }, EXIT_HINT_DELAY_MS);
  }

  function hideExitHint() {
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    setHintVisible(false);
  }

  // 完成任务后焦点移到原位置的下一条任务，没有剩余任务时落回列表容器
  useEffect(() => {
    const index = pendingFocusIndexRef.current;
    if (index === null) return;
    pendingFocusIndexRef.current = null;
    const buttons = rootRef.current?.querySelectorAll<HTMLElement>(".compact-row__check");
    const target =
      buttons && buttons.length > 0
        ? buttons[Math.min(index, buttons.length - 1)]
        : rootRef.current;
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
      onPointerEnter={scheduleExitHint}
      onPointerLeave={hideExitHint}
    >
      <div
        className="compact-view__drag"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          void bridge.startMainWindowDrag().catch(() => {});
        }}
      />
      <div className="compact-view__inner">
        <ul className="compact-list" aria-label={`${title} 待办任务`}>
          {active.map((task, index) => (
            <CompactRow
              key={task.id}
              task={task}
              onComplete={() => handleComplete(task, index)}
            />
          ))}
        </ul>
      </div>
      <p
        className={`compact-view__footer${hintVisible ? " compact-view__footer--visible" : ""}`}
        role="note"
      >
        按 <kbd>Esc</kbd> 退出精简模式
      </p>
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
