import type { TodoState, TodoTask, ViewId } from "./types";

export interface TaskBuckets {
  active: TodoTask[];
  completed: TodoTask[];
}

function matchesQuery(task: TodoTask, needle: string): boolean {
  if (task.title.toLowerCase().includes(needle)) return true;
  if (task.notes.toLowerCase().includes(needle)) return true;
  return task.steps.some((step) => step.title.toLowerCase().includes(needle));
}

function filterByView(state: TodoState, viewId: ViewId, needle: string): TodoTask[] {
  if (needle.length > 0) {
    return state.tasks.filter((task) => matchesQuery(task, needle));
  }
  switch (viewId) {
    case "my-day":
      return state.tasks.filter((task) => task.myDay);
    case "important":
      return state.tasks.filter((task) => task.important);
    case "planned":
      return state.tasks.filter((task) => task.dueDate !== null);
    case "all":
      return state.tasks;
    default: {
      const listId = viewId.slice("list:".length);
      return state.tasks.filter((task) => task.listId === listId);
    }
  }
}

/** 根据当前视图与搜索词筛选任务，并拆分为未完成 / 已完成两组 */
export function selectTasks(state: TodoState, viewId: ViewId, query: string): TaskBuckets {
  const needle = query.trim().toLowerCase();
  const tasks = filterByView(state, viewId, needle);

  const active = tasks.filter((task) => !task.completed);
  const completed = tasks
    .filter((task) => task.completed)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  if (viewId === "planned" && needle.length === 0) {
    active.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  }

  return { active, completed };
}

export interface DueGroup {
  date: string;
  tasks: TodoTask[];
}

/** 将任务按到期日期分组并按日期升序排列（用于“已计划”视图） */
export function groupByDueDate(tasks: TodoTask[]): DueGroup[] {
  const groups = new Map<string, TodoTask[]>();
  for (const task of tasks) {
    if (!task.dueDate) continue;
    const bucket = groups.get(task.dueDate);
    if (bucket) {
      bucket.push(task);
    } else {
      groups.set(task.dueDate, [task]);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, groupTasks]) => ({ date, tasks: groupTasks }));
}

export function resolveViewTitle(state: TodoState, viewId: ViewId): string {
  switch (viewId) {
    case "my-day":
      return "我的一天";
    case "important":
      return "重要";
    case "planned":
      return "已计划";
    case "all":
      return "所有";
    default: {
      const listId = viewId.slice("list:".length);
      return state.lists.find((list) => list.id === listId)?.name ?? "列表";
    }
  }
}
