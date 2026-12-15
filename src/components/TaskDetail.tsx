import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import type { TaskPatch } from "../todo/store";
import type { TodoList, TodoStep, TodoTask } from "../todo/types";
import { addDaysISO, describeDue, formatFullDate, nextMondayISO, todayISO } from "../todo/utils";
import {
  CalendarIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  NoteIcon,
  PlusIcon,
  StarIcon,
  SubtaskIcon,
  SunIcon,
  TrashIcon,
} from "./icons";

interface TaskDetailProps {
  task: TodoTask;
  lists: TodoList[];
  onClose: () => void;
  onUpdate: (patch: TaskPatch) => void;
  onToggle: () => void;
  onDelete: () => void;
  onAddStep: (title: string) => void;
  onUpdateStep: (stepId: string, patch: Partial<Omit<TodoStep, "id">>) => void;
  onDeleteStep: (stepId: string) => void;
}

export function TaskDetail({
  task,
  lists,
  onClose,
  onUpdate,
  onToggle,
  onDelete,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
}: TaskDetailProps) {
  const [dueOpen, setDueOpen] = useState(false);
  const [stepDraft, setStepDraft] = useState("");
  const dueAnchorRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // 切换任务时重置局部状态
  useEffect(() => {
    setDueOpen(false);
    setStepDraft("");
  }, [task.id]);

  // 标题随内容自适应高度
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [task.title]);

  // 到期日期弹层：点击外部关闭（Esc 由详情面板统一处理）
  useEffect(() => {
    if (!dueOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (dueAnchorRef.current && !dueAnchorRef.current.contains(event.target as Node)) {
        setDueOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [dueOpen]);

  function setDue(iso: string | null) {
    onUpdate({ dueDate: iso });
    setDueOpen(false);
  }

  function handleAddStep(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = stepDraft.trim();
    if (!title) return;
    onAddStep(title);
    setStepDraft("");
  }

  const due = task.dueDate ? describeDue(task.dueDate) : null;
  const dueOverdue = Boolean(due?.overdue && !task.completed);
  const doneSteps = task.steps.filter((step) => step.done).length;

  return (
    <aside
      className="detail"
      aria-label="任务详情"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        if (dueOpen) {
          setDueOpen(false);
        } else {
          onClose();
        }
      }}
    >
      <div className="detail__topbar">
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="关闭任务详情"
          title="返回"
        >
          <ChevronLeftIcon size={20} />
        </button>

        <select
          className="detail__list-select"
          value={task.listId}
          onChange={(event) => onUpdate({ listId: event.currentTarget.value })}
          aria-label="所属列表"
        >
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="icon-button detail__delete"
          onClick={onDelete}
          aria-label="删除任务"
          title="删除任务"
        >
          <TrashIcon size={18} />
        </button>
      </div>

      <div className="detail__content">
        <div className="detail__task-head">
          <button
            type="button"
            className={`check check--large${task.completed ? " check--checked" : ""}`}
            onClick={onToggle}
            aria-label={task.completed ? "标记为未完成" : "标记为完成"}
            aria-pressed={task.completed}
          >
            <CheckIcon size={14} strokeWidth={2.6} className="check__icon" />
          </button>
          <textarea
            ref={titleRef}
            className={`detail__title${task.completed ? " detail__title--done" : ""}`}
            value={task.title}
            rows={1}
            spellCheck={false}
            onChange={(event) => onUpdate({ title: event.currentTarget.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.value.trim()) onUpdate({ title: "未命名任务" });
            }}
            aria-label="任务标题"
          />
        </div>

        <section className="detail-section" aria-label="步骤">
          <div className="detail-section__label">
            <SubtaskIcon size={16} />
            <span>步骤</span>
            {task.steps.length > 0 && (
              <span className="detail-section__hint">
                {doneSteps}/{task.steps.length}
              </span>
            )}
          </div>

          {task.steps.map((step) => (
            <div key={step.id} className={`step-row${step.done ? " step-row--done" : ""}`}>
              <button
                type="button"
                className={`check check--small${step.done ? " check--checked" : ""}`}
                onClick={() => onUpdateStep(step.id, { done: !step.done })}
                aria-label={step.done ? `取消完成步骤“${step.title}”` : `完成步骤“${step.title}”`}
                aria-pressed={step.done}
              >
                <CheckIcon size={10} strokeWidth={2.8} className="check__icon" />
              </button>
              <input
                className="step-row__input"
                value={step.title}
                onChange={(event) => onUpdateStep(step.id, { title: event.currentTarget.value })}
                onBlur={() => {
                  if (!step.title.trim()) onDeleteStep(step.id);
                }}
                aria-label="步骤名称"
              />
              <button
                type="button"
                className="icon-button icon-button--tiny step-row__delete"
                onClick={() => onDeleteStep(step.id)}
                aria-label={`删除步骤“${step.title}”`}
                title="删除步骤"
              >
                <CloseIcon size={14} />
              </button>
            </div>
          ))}

          <form className="add-step" onSubmit={handleAddStep}>
            <span className="add-step__plus" aria-hidden="true">
              <PlusIcon size={16} />
            </span>
            <input
              className="add-step__input"
              value={stepDraft}
              onChange={(event) => setStepDraft(event.currentTarget.value)}
              placeholder="添加步骤"
              aria-label="添加步骤"
            />
          </form>
        </section>

        <section className="detail-section" aria-label="备注">
          <div className="detail-section__label">
            <NoteIcon size={16} />
            <span>备注</span>
          </div>
          <textarea
            className="detail-notes"
            value={task.notes}
            onChange={(event) => onUpdate({ notes: event.currentTarget.value })}
            placeholder="添加备注"
            aria-label="任务备注"
          />
        </section>

        <div className="meta-actions">
          <div className="due-anchor" ref={dueAnchorRef}>
            <button
              type="button"
              className={`meta-chip${due ? (dueOverdue ? " meta-chip--red" : " meta-chip--blue") : ""}`}
              onClick={() => setDueOpen((open) => !open)}
              aria-expanded={dueOpen}
            >
              <CalendarIcon size={15} />
              {due ? due.label : "到期日期"}
            </button>

            {dueOpen && (
              <div className="due-picker" role="dialog" aria-label="选择到期日期">
                <button
                  type="button"
                  className="due-picker__option"
                  onClick={() => setDue(todayISO())}
                >
                  <CalendarIcon size={15} />
                  今天
                </button>
                <button
                  type="button"
                  className="due-picker__option"
                  onClick={() => setDue(addDaysISO(1))}
                >
                  <CalendarIcon size={15} />
                  明天
                </button>
                <button
                  type="button"
                  className="due-picker__option"
                  onClick={() => setDue(nextMondayISO())}
                >
                  <CalendarIcon size={15} />
                  下周一
                </button>
                <div className="due-picker__date">
                  <label htmlFor="detail-due-date">选择日期</label>
                  <input
                    id="detail-due-date"
                    type="date"
                    value={task.dueDate ?? ""}
                    onChange={(event) => setDue(event.currentTarget.value || null)}
                  />
                </div>
                {task.dueDate && (
                  <button
                    type="button"
                    className="due-picker__option due-picker__option--clear"
                    onClick={() => setDue(null)}
                  >
                    <CloseIcon size={15} />
                    清除日期
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`meta-chip${task.important ? " meta-chip--red" : ""}`}
            onClick={() => onUpdate({ important: !task.important })}
            aria-pressed={task.important}
          >
            <StarIcon size={15} filled={task.important} />
            {task.important ? "重要" : "标记为重要"}
          </button>

          <button
            type="button"
            className={`meta-chip${task.myDay ? " meta-chip--blue" : ""}`}
            onClick={() => onUpdate({ myDay: !task.myDay })}
            aria-pressed={task.myDay}
          >
            <SunIcon size={15} />
            {task.myDay ? "已加入我的一天" : "添加到我的一天"}
          </button>
        </div>
      </div>

      <footer className="detail__footer">
        <span>创建于 {formatFullDate(task.createdAt)}</span>
        {task.completed && task.completedAt !== null && (
          <span>完成于 {formatFullDate(task.completedAt)}</span>
        )}
      </footer>
    </aside>
  );
}
