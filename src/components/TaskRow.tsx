import type { DragEvent, MouseEvent } from "react";

import type { TodoTask } from "../todo/types";
import { describeDue } from "../todo/utils";
import { CheckIcon, StarIcon, SubtaskIcon, TrashIcon } from "./icons";

interface TaskRowProps {
  task: TodoTask;
  selected: boolean;
  dragging: boolean;
  dragOver: boolean;
  draggable: boolean;
  list: { name: string; color: string } | null;
  onSelect: () => void;
  onToggle: () => void;
  onToggleImportant: () => void;
  onDelete: () => void;
  onContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

export function TaskRow({
  task,
  selected,
  dragging,
  dragOver,
  draggable,
  list,
  onSelect,
  onToggle,
  onToggleImportant,
  onDelete,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: TaskRowProps) {
  const doneSteps = task.steps.filter((step) => step.done).length;
  const due = task.dueDate ? describeDue(task.dueDate) : null;
  const overdue = Boolean(due?.overdue && !task.completed);

  const className = [
    "task-row",
    task.completed ? "task-row--completed" : "",
    selected ? "task-row--selected" : "",
    dragging ? "task-row--dragging" : "",
    dragOver ? "task-row--drag-over" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-task-id={task.id}
      onContextMenu={onContextMenu}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className={`check${task.completed ? " check--checked" : ""}`}
        onClick={onToggle}
        aria-label={task.completed ? `将“${task.title}”标记为未完成` : `完成“${task.title}”`}
        aria-pressed={task.completed}
      >
        <CheckIcon size={12} strokeWidth={2.6} className="check__icon" />
      </button>

      <button type="button" className="task-row__body" onClick={onSelect}>
        <span className="task-row__title">{task.title}</span>
        <span className="task-row__meta">
          {list && (
            <span className="list-badge">
              <span
                className="list-badge__dot"
                style={{ backgroundColor: list.color }}
                aria-hidden="true"
              />
              {list.name}
            </span>
          )}
          {task.steps.length > 0 && (
            <span className="meta-steps" title={`步骤 ${doneSteps}/${task.steps.length}`}>
              <SubtaskIcon size={14} />
              {doneSteps}/{task.steps.length}
            </span>
          )}
          {due && (
            <span className={`meta-due${overdue ? " meta-due--overdue" : ""}`}>{due.label}</span>
          )}
        </span>
      </button>

      <button
        type="button"
        className={`row-action star-button${task.important ? " star-button--active" : ""}`}
        onClick={onToggleImportant}
        aria-label={task.important ? `取消标记“${task.title}”为重要` : `将“${task.title}”标记为重要`}
        aria-pressed={task.important}
        title={task.important ? "取消重要标记" : "标记为重要"}
      >
        <StarIcon size={17} filled={task.important} />
      </button>

      <button
        type="button"
        className="row-action row-action--danger quick-delete"
        onClick={onDelete}
        aria-label={`删除“${task.title}”`}
        title="删除任务"
      >
        <TrashIcon size={16} />
      </button>
    </div>
  );
}
