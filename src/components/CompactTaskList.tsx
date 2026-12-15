import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { bridge } from "../bridge";
import { resolveViewTitle, selectTasks } from "../todo/selectors";
import type { TodoState, TodoTask, ViewId } from "../todo/types";
import { describeDue } from "../todo/utils";
import {
  CalendarIcon,
  CheckIcon,
  ListIcon,
  StarIcon,
  SunIcon,
  TasksIcon,
} from "./icons";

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
  const { active, completed } = useMemo(
    () => selectTasks(state, viewId, ""),
    [state, viewId],
  );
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
        {active.length === 0 ? (
          <CompactEmptyState viewId={viewId} hasCompleted={completed.length > 0} />
        ) : (
          <ul className="compact-list" aria-label={`${title} 待办任务`}>
            {active.map((task, index) => (
              <CompactRow
                key={task.id}
                task={task}
                onComplete={() => handleComplete(task, index)}
              />
            ))}
          </ul>
        )}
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

interface CompactEmptyStateProps {
  viewId: ViewId;
  hasCompleted: boolean;
}

interface CompactEmptyContent {
  icon: ReactNode;
  title: string;
  text: string;
}

/** 精简模式空状态：按当前视图给出图标与文案，已有完成任务时体现“已清空”的正反馈 */
function resolveEmptyContent(viewId: ViewId, hasCompleted: boolean): CompactEmptyContent {
  if (viewId === "my-day") {
    return {
      icon: hasCompleted ? <CheckIcon size={28} strokeWidth={2.6} /> : <SunIcon size={28} />,
      title: hasCompleted ? "今天的任务都完成了" : "今天还没有待办任务",
      text: hasCompleted
        ? "今日安排已清空，按 Esc 退出精简模式查看其他列表。"
        : "按 Esc 退出精简模式，从建议中挑选或添加新任务。",
    };
  }

  if (viewId === "important") {
    return {
      icon: hasCompleted ? <CheckIcon size={28} strokeWidth={2.6} /> : <StarIcon size={28} />,
      title: hasCompleted ? "重要任务都完成了" : "还没有重要任务",
      text: hasCompleted
        ? "当前没有需要优先处理的事项，按 Esc 退出精简模式。"
        : "按 Esc 退出精简模式，点击任务星标即可标记为重要。",
    };
  }

  if (viewId === "planned") {
    return {
      icon: hasCompleted ? (
        <CheckIcon size={28} strokeWidth={2.6} />
      ) : (
        <CalendarIcon size={28} />
      ),
      title: hasCompleted ? "计划的任务都完成了" : "还没有计划任务",
      text: hasCompleted
        ? "当前没有待办的计划任务，按 Esc 退出精简模式。"
        : "按 Esc 退出精简模式，为任务设置到期日期后会出现在这里。",
    };
  }

  if (viewId === "all") {
    return {
      icon: hasCompleted ? <CheckIcon size={28} strokeWidth={2.6} /> : <ListIcon size={28} />,
      title: hasCompleted ? "全部任务都完成了" : "还没有待办任务",
      text: hasCompleted
        ? "待办已清空，可以休息一下，按 Esc 退出精简模式。"
        : "按 Esc 退出精简模式，回到完整模式创建第一项任务。",
    };
  }

  return {
    icon: hasCompleted ? <CheckIcon size={28} strokeWidth={2.6} /> : <TasksIcon size={28} />,
    title: hasCompleted ? "这个列表已清空" : "这个列表还没有任务",
    text: hasCompleted
      ? "所有任务都已完成，按 Esc 退出精简模式添加新任务。"
      : "按 Esc 退出精简模式，在完整模式中添加第一项任务。",
  };
}

function CompactEmptyState({ viewId, hasCompleted }: CompactEmptyStateProps) {
  const { icon, title, text } = resolveEmptyContent(viewId, hasCompleted);

  return (
    <div className="compact-empty" role="status" aria-live="polite">
      <span className="compact-empty__icon" aria-hidden="true">
        {icon}
      </span>
      <h2 className="compact-empty__title">{title}</h2>
      <p className="compact-empty__text">{text}</p>
    </div>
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
