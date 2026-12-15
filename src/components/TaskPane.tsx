import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";

import { groupByDueDate, resolveViewTitle, selectTasks } from "../todo/selectors";
import type { TaskPatch } from "../todo/store";
import type { TodoState, TodoTask, ViewId } from "../todo/types";
import { describeDue, formatDateHeading, todayISO } from "../todo/utils";
import { TaskContextMenu } from "./TaskContextMenu";
import { TaskRow } from "./TaskRow";
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FocusIcon,
  GitBranchIcon,
  ListIcon,
  MenuIcon,
  PlusIcon,
  SearchIcon,
  SparkleIcon,
  StarIcon,
  SunIcon,
  TasksIcon,
  TrashIcon,
} from "./icons";

interface AddTaskRowProps {
  resetKey: string;
  onAdd: (title: string) => void;
}

function AddTaskRow({ resetKey, onAdd }: AddTaskRowProps) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAdding(false);
    setDraft("");
  }, [resetKey]);

  useEffect(() => {
    if (adding) inputRef.current?.focus();
  }, [adding]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    onAdd(title);
    setDraft("");
    inputRef.current?.focus();
  }

  if (!adding) {
    return (
      <div className="add-task">
        <button type="button" className="add-task__trigger" onClick={() => setAdding(true)}>
          <PlusIcon size={18} />
          <span>添加任务</span>
        </button>
      </div>
    );
  }

  return (
    <div className="add-task">
      <form className="add-task__form" onSubmit={handleSubmit}>
        <span className="add-task__circle" aria-hidden="true" />
        <input
          ref={inputRef}
          className="add-task__input"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft("");
              setAdding(false);
            }
          }}
          onBlur={() => {
            if (draft.trim().length === 0) setAdding(false);
          }}
          placeholder="添加任务"
          aria-label="添加任务"
        />
      </form>
    </div>
  );
}

export interface TeamView {
  remoteUrl: string;
  branch: string;
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
  /** 生效的同步间隔（分钟） */
  syncIntervalMinutes: number;
  onPull: () => void;
  onPush: () => void;
  onConfigureSyncInterval: () => void;
}

function formatRemoteLabel(remoteUrl: string): string {
  return remoteUrl.replace(/^(https?:\/\/|ssh:\/\/|git@)/, "").replace(/\.git$/, "");
}

function formatSyncClock(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function syncStatusText(teamView: TeamView): string {
  if (teamView.syncing) return "正在同步…";
  if (teamView.error) return `同步失败：${teamView.error}`;
  if (teamView.lastSyncedAt) return `已同步 · ${formatSyncClock(teamView.lastSyncedAt)}`;
  return "本地已加载";
}

interface TaskPaneProps {
  state: TodoState;
  viewId: ViewId;
  query: string;
  selectedTaskId: string | null;
  canDeleteList: boolean;
  teamView: TeamView | null;
  onOpenSidebar: () => void;
  onSelectTask: (id: string) => void;
  onAddTask: (title: string) => void;
  onToggleTask: (id: string) => void;
  onUpdateTask: (id: string, patch: TaskPatch) => void;
  onDeleteTask: (id: string) => void;
  onDeleteList: () => void;
  onReorderTask: (draggedId: string, targetId: string) => void;
  onEnterCompact: () => void;
}

export function TaskPane({
  state,
  viewId,
  query,
  selectedTaskId,
  canDeleteList,
  teamView,
  onOpenSidebar,
  onSelectTask,
  onAddTask,
  onToggleTask,
  onUpdateTask,
  onDeleteTask,
  onDeleteList,
  onReorderTask,
  onEnterCompact,
}: TaskPaneProps) {
  const searching = query.trim().length > 0;
  const [completedOpen, setCompletedOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ taskId: string; x: number; y: number } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const { active, completed } = useMemo(
    () => selectTasks(state, viewId, query),
    [state, viewId, query],
  );

  const listMap = useMemo(
    () => new Map(state.lists.map((list) => [list.id, list])),
    [state.lists],
  );

  // 切换视图或搜索词时回到顶部并复位局部状态
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    setDraggingId(null);
    setDragOverId(null);
    setMenu(null);
  }, [viewId, query]);

  useEffect(() => {
    setCompletedOpen(false);
    setConfirmDelete(false);
  }, [viewId]);

  const closeMenu = useCallback(() => setMenu(null), []);

  // “我的一天”的建议任务：优先今天到期或已标记重要的未完成事项
  const suggestions = useMemo(() => {
    if (viewId !== "my-day" || searching) return [];
    const today = todayISO();
    const score = (task: TodoTask) =>
      (task.dueDate === today ? 2 : 0) + (task.important ? 1 : 0);
    return state.tasks
      .filter((task) => !task.completed && !task.myDay)
      .sort((a, b) => score(b) - score(a))
      .slice(0, 5);
  }, [state.tasks, viewId, searching]);

  const isList = viewId.startsWith("list:");
  const isTeamList = teamView !== null;
  const deleteConfirmText = isTeamList ? "从本地移除该团队清单？" : "删除该列表及其任务？";
  const showAddRow = !searching && (isList || viewId === "my-day" || viewId === "important");
  const showListBadge = searching || viewId === "all";
  const canDrag = !searching && viewId !== "planned";

  const title = searching ? `搜索 “${query.trim()}”` : resolveViewTitle(state, viewId);
  const plannedGroups = !searching && viewId === "planned" ? groupByDueDate(active) : null;

  function handleDragStart(event: DragEvent<HTMLDivElement>, taskId: string) {
    setDraggingId(taskId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", taskId);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>, taskId: string) {
    if (!draggingId || draggingId === taskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverId !== taskId) setDragOverId(taskId);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>, taskId: string) {
    event.preventDefault();
    const dragged = draggingId ?? event.dataTransfer.getData("text/plain");
    if (dragged && dragged !== taskId) {
      onReorderTask(dragged, taskId);
    }
    setDraggingId(null);
    setDragOverId(null);
  }

  function handleDragEnd() {
    setDraggingId(null);
    setDragOverId(null);
  }

  function renderTask(task: TodoTask) {
    const list = listMap.get(task.listId);
    const isActive = !task.completed;
    return (
      <TaskRow
        key={task.id}
        task={task}
        selected={selectedTaskId === task.id}
        dragging={draggingId === task.id}
        dragOver={dragOverId === task.id}
        draggable={canDrag && isActive}
        list={showListBadge && list ? { name: list.name, color: list.color } : null}
        onSelect={() => onSelectTask(task.id)}
        onToggle={() => onToggleTask(task.id)}
        onToggleImportant={() => onUpdateTask(task.id, { important: !task.important })}
        onDelete={() => onDeleteTask(task.id)}
        onContextMenu={(event) => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          const fromPointer = event.clientX !== 0 || event.clientY !== 0;
          setMenu({
            taskId: task.id,
            x: fromPointer ? event.clientX : rect.left + 24,
            y: fromPointer ? event.clientY : rect.bottom - 8,
          });
        }}
        onDragStart={(event) => handleDragStart(event, task.id)}
        onDragOver={(event) => handleDragOver(event, task.id)}
        onDrop={(event) => handleDrop(event, task.id)}
        onDragEnd={handleDragEnd}
      />
    );
  }

  function renderTitleIcon() {
    if (searching) return <SearchIcon size={24} className="pane-title-icon" />;
    if (viewId === "my-day") return <SunIcon size={26} className="pane-title-icon" />;
    if (viewId === "important") {
      return <StarIcon size={26} filled className="pane-title-icon pane-title-icon--star" />;
    }
    if (viewId === "planned") return <CalendarIcon size={24} className="pane-title-icon" />;
    if (viewId === "all") return <ListIcon size={24} className="pane-title-icon" />;
    const list = listMap.get(viewId.slice("list:".length));
    if (list?.team) {
      return (
        <GitBranchIcon size={24} className="pane-title-icon" style={{ color: list.color }} />
      );
    }
    return (
      <TasksIcon
        size={24}
        className="pane-title-icon"
        style={list ? { color: list.color } : undefined}
      />
    );
  }

  function renderEmptyState() {
    let icon = <TasksIcon size={30} />;
    let heading = "这个列表还是空的";
    let text = "点击上方的“添加任务”，创建第一项任务。";

    if (searching) {
      icon = <SearchIcon size={30} />;
      heading = "没有找到相关任务";
      text = "换个关键词试试，或检查一下拼写。";
    } else if (viewId === "my-day") {
      icon = <SunIcon size={30} />;
      heading = "今天还没有安排任务";
      text = "从上方建议中挑选，或直接添加一个新任务。";
    } else if (viewId === "important") {
      icon = <StarIcon size={30} />;
      heading = "还没有重要任务";
      text = "点击任务右侧的星标，把需要优先处理的事项标记为重要。";
    } else if (viewId === "planned") {
      icon = <CalendarIcon size={30} />;
      heading = "没有已计划的任务";
      text = "在任务详情中设置到期日期，它就会出现在这里。";
    } else if (viewId === "all") {
      icon = <ListIcon size={30} />;
      heading = "还没有任务";
      text = "从任意列表添加任务开始吧。";
    }

    return (
      <div className="empty-state">
        <span className="empty-state__icon" aria-hidden="true">
          {icon}
        </span>
        <h2 className="empty-state__title">{heading}</h2>
        <p className="empty-state__text">{text}</p>
      </div>
    );
  }

  return (
    <section className="task-pane" aria-label="任务列表">
      <header className="task-pane__header">
        <button
          type="button"
          className="icon-button sidebar-toggle"
          onClick={onOpenSidebar}
          aria-label="打开侧边栏"
        >
          <MenuIcon size={20} />
        </button>

        <h1 className="task-pane__title">
          {renderTitleIcon()}
          <span className="task-pane__title-text">{title}</span>
        </h1>

        <button
          type="button"
          className="icon-button pane-compact"
          onClick={onEnterCompact}
          aria-label="进入精简模式"
          title="精简模式：只看待办任务"
        >
          <FocusIcon size={18} />
        </button>

        {canDeleteList &&
          !searching &&
          (confirmDelete ? (
            <div className="delete-confirm" role="group" aria-label="确认删除列表">
              <span>{deleteConfirmText}</span>
              <button
                type="button"
                className="btn btn--danger btn--small"
                onClick={() => {
                  setConfirmDelete(false);
                  onDeleteList();
                }}
              >
                删除
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => setConfirmDelete(false)}
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="icon-button pane-delete"
              onClick={() => setConfirmDelete(true)}
              aria-label={isTeamList ? "移除团队清单" : "删除列表"}
              title={isTeamList ? "移除团队清单" : "删除列表"}
            >
              <TrashIcon size={18} />
            </button>
          ))}
      </header>

      {teamView && !searching && (
        <div
          className={`team-sync-bar${teamView.error ? " team-sync-bar--error" : ""}`}
          role="group"
          aria-label="团队 Git 同步"
        >
          <span className="team-sync-bar__icon" aria-hidden="true">
            <GitBranchIcon size={16} />
          </span>
          <div className="team-sync-bar__info">
            <span className="team-sync-bar__repo" title={teamView.remoteUrl}>
              {formatRemoteLabel(teamView.remoteUrl)}
            </span>
            <span className="team-sync-bar__branch" title={`分支 ${teamView.branch}`}>
              {teamView.branch}
            </span>
          </div>
          <span
            className="team-sync-bar__status"
            role="status"
            title={teamView.error ?? undefined}
          >
            {teamView.syncing && <span className="team-sync-bar__spinner" aria-hidden="true" />}
            <span className="team-sync-bar__status-text">{syncStatusText(teamView)}</span>
          </span>
          <div className="team-sync-bar__actions">
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={teamView.onConfigureSyncInterval}
              title="配置团队同步时间间隔"
              aria-label={`配置团队同步时间间隔，当前每 ${teamView.syncIntervalMinutes} 分钟`}
            >
              间隔 {teamView.syncIntervalMinutes} 分钟
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={teamView.onPull}
              disabled={teamView.syncing}
            >
              拉取
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={teamView.onPush}
              disabled={teamView.syncing}
            >
              推送
            </button>
          </div>
        </div>
      )}

      <div className="task-pane__body" ref={bodyRef}>
        {showAddRow && <AddTaskRow resetKey={`${viewId}:${query}`} onAdd={onAddTask} />}

        {suggestions.length > 0 && (
          <section className="suggestions" aria-label="建议任务">
            <div className="suggestions__header">
              <SparkleIcon size={16} />
              <span>建议</span>
            </div>
            <div className="suggestions__list">
              {suggestions.map((task) => (
                <div key={task.id} className="suggestion-row">
                  <span className="suggestion-row__title">{task.title}</span>
                  <button
                    type="button"
                    className="suggestion-row__add"
                    onClick={() => onUpdateTask(task.id, { myDay: true })}
                    aria-label={`将“${task.title}”添加到我的一天`}
                    title="添加到我的一天"
                  >
                    <PlusIcon size={18} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {active.length > 0 ? (
          plannedGroups ? (
            plannedGroups.map((group) => (
              <section
                key={group.date}
                className="task-group"
                aria-label={formatDateHeading(group.date)}
              >
                <h2
                  className={`task-group__header${
                    describeDue(group.date).overdue ? " task-group__header--overdue" : ""
                  }`}
                >
                  {formatDateHeading(group.date)}
                </h2>
                <div className="task-list">{group.tasks.map(renderTask)}</div>
              </section>
            ))
          ) : (
            <div className="task-list">{active.map(renderTask)}</div>
          )
        ) : (
          renderEmptyState()
        )}

        {completed.length > 0 && (
          <section className="completed-section" aria-label="已完成任务">
            <button
              type="button"
              className="completed-toggle"
              onClick={() => setCompletedOpen((open) => !open)}
              aria-expanded={completedOpen}
            >
              {completedOpen ? <ChevronDownIcon size={16} /> : <ChevronRightIcon size={16} />}
              <span>已完成</span>
              <span className="completed-toggle__count">{completed.length}</span>
            </button>
            {completedOpen && <div className="task-list">{completed.map(renderTask)}</div>}
          </section>
        )}
      </div>

      {menu &&
        (() => {
          const menuTask = state.tasks.find((task) => task.id === menu.taskId);
          if (!menuTask) return null;
          return (
            <TaskContextMenu
              key={menuTask.id}
              task={menuTask}
              x={menu.x}
              y={menu.y}
              onClose={closeMenu}
              onOpen={() => onSelectTask(menuTask.id)}
              onToggleImportant={() => onUpdateTask(menuTask.id, { important: !menuTask.important })}
              onToggleMyDay={() => onUpdateTask(menuTask.id, { myDay: !menuTask.myDay })}
              onSetDue={(iso) => onUpdateTask(menuTask.id, { dueDate: iso })}
              onDelete={() => onDeleteTask(menuTask.id)}
            />
          );
        })()}
    </section>
  );
}
