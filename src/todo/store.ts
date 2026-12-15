import { useCallback, useEffect, useRef, useState } from "react";

import { bridge } from "../bridge";
import { normalizeSyncIntervalMinutes } from "../settings";
import { createSeedState, DEFAULT_LIST_ID } from "./seed";
import type { TeamConfig, TeamGroup, TodoList, TodoState, TodoStep, TodoTask } from "./types";
import { createId } from "./utils";

const SAVE_DELAY_MS = 350;

export type TaskPatch = Partial<Omit<TodoTask, "id">>;
export type TaskOptions = Partial<Pick<TodoTask, "myDay" | "important" | "dueDate">>;
export type StepPatch = Partial<Omit<TodoStep, "id">>;
export type TeamListPayload = { name: string; color: string; tasks: TodoTask[] };

export interface AddListOptions {
  id?: string;
  team?: TeamConfig;
  tasks?: TodoTask[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sanitizeStep(raw: unknown): TodoStep | null {
  if (!isRecord(raw) || typeof raw.title !== "string") return null;
  return {
    id: typeof raw.id === "string" ? raw.id : createId(),
    title: raw.title,
    done: raw.done === true,
  };
}

export function sanitizeTask(raw: unknown): TodoTask | null {
  if (!isRecord(raw) || typeof raw.title !== "string" || typeof raw.listId !== "string") {
    return null;
  }
  const steps = Array.isArray(raw.steps)
    ? raw.steps.map(sanitizeStep).filter((step): step is TodoStep => step !== null)
    : [];
  const completed = raw.completed === true;
  return {
    id: typeof raw.id === "string" ? raw.id : createId(),
    listId: raw.listId,
    title: raw.title,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    steps,
    important: raw.important === true,
    myDay: raw.myDay === true,
    completed,
    dueDate: typeof raw.dueDate === "string" && raw.dueDate.length > 0 ? raw.dueDate : null,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    completedAt: completed && typeof raw.completedAt === "number" ? raw.completedAt : null,
  };
}

function sanitizeTeamConfig(raw: unknown): TeamConfig | null {
  if (!isRecord(raw) || typeof raw.remoteUrl !== "string") return null;
  const remoteUrl = raw.remoteUrl.trim();
  if (!remoteUrl || remoteUrl.startsWith("-") || /\s/.test(remoteUrl)) return null;
  const allowed = ["https://", "http://", "ssh://", "git@", "file://"];
  if (!allowed.some((prefix) => remoteUrl.startsWith(prefix))) return null;
  const branch = typeof raw.branch === "string" ? raw.branch.trim() : "";
  if (!branch || branch.startsWith("-") || branch.startsWith("/") || branch.includes("..")) {
    return null;
  }
  if (/[\s~^:\\]/.test(branch)) return null;
  const groupId =
    typeof raw.groupId === "string" && raw.groupId.trim().length > 0
      ? raw.groupId.trim()
      : undefined;
  const syncIntervalMinutes =
    typeof raw.syncIntervalMinutes === "number" && Number.isFinite(raw.syncIntervalMinutes)
      ? normalizeSyncIntervalMinutes(raw.syncIntervalMinutes)
      : undefined;
  return {
    remoteUrl,
    branch,
    ...(groupId ? { groupId } : {}),
    ...(syncIntervalMinutes !== undefined ? { syncIntervalMinutes } : {}),
  };
}

function sanitizeTeamGroup(raw: unknown): TeamGroup | null {
  if (!isRecord(raw) || typeof raw.name !== "string") return null;
  const name = Array.from(raw.name.trim()).slice(0, 30).join("");
  if (!name) return null;
  const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
  return { id: rawId || createId(), name };
}

function sanitizeList(raw: unknown): TodoList | null {
  if (!isRecord(raw) || typeof raw.name !== "string") return null;
  const team = sanitizeTeamConfig(raw.team);
  return {
    id: typeof raw.id === "string" ? raw.id : createId(),
    name: raw.name,
    color: typeof raw.color === "string" ? raw.color : "#2564cf",
    ...(team ? { team } : {}),
  };
}

/** 校验并补齐持久化数据；无法识别时返回 null，由调用方回退到初始数据 */
export function sanitizeState(raw: unknown): TodoState | null {
  if (!isRecord(raw)) return null;
  const lists = Array.isArray(raw.lists)
    ? raw.lists.map(sanitizeList).filter((list): list is TodoList => list !== null)
    : [];
  if (lists.length === 0) return null;
  if (!lists.some((list) => list.id === DEFAULT_LIST_ID)) {
    lists.unshift({ id: DEFAULT_LIST_ID, name: "任务", color: "#2564cf" });
  }
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map(sanitizeTask).filter((task): task is TodoTask => task !== null)
    : [];
  const teamGroups = Array.isArray(raw.teamGroups)
    ? raw.teamGroups
        .map(sanitizeTeamGroup)
        .filter((group): group is TeamGroup => group !== null)
    : [];
  const groupIds = new Set(teamGroups.map((group) => group.id));
  for (let index = 0; index < lists.length; index += 1) {
    const list = lists[index];
    if (!list?.team?.groupId || groupIds.has(list.team.groupId)) continue;
    const { groupId: _groupId, ...team } = list.team;
    lists[index] = { ...list, team };
  }
  return { lists, tasks, teamGroups };
}

export interface TodoStore {
  state: TodoState | null;
  error: string | null;
  clearError: () => void;
  /** 整体替换任务数据（如从 Git 远端拉取恢复） */
  replaceState: (next: TodoState) => void;
  addTask: (listId: string, title: string, options?: TaskOptions) => void;
  updateTask: (id: string, patch: TaskPatch) => void;
  toggleTask: (id: string) => void;
  deleteTask: (id: string) => void;
  /** 撤销删除：按原位置恢复任务 */
  restoreTask: (task: TodoTask, index: number) => void;
  addStep: (taskId: string, title: string) => void;
  updateStep: (taskId: string, stepId: string, patch: StepPatch) => void;
  deleteStep: (taskId: string, stepId: string) => void;
  addList: (name: string, color: string, options?: AddListOptions) => TodoList | null;
  /** 用远端拉取的数据替换团队清单的名称、颜色与任务 */
  replaceTeamList: (id: string, payload: TeamListPayload) => void;
  /** 设置团队清单独立的同步间隔；传 null 表示跟随全局同步间隔 */
  setTeamSyncInterval: (id: string, minutes: number | null) => void;
  addTeamGroup: (name: string) => TeamGroup | null;
  renameTeamGroup: (id: string, name: string) => void;
  /** 删除分组，分组内的清单保留为未分组 */
  deleteTeamGroup: (id: string) => void;
  deleteList: (id: string) => void;
  reorderTask: (draggedId: string, targetId: string) => void;
}

export function useTodoStore(): TodoStore {
  const [state, setState] = useState<TodoState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  // 启动时从本地加载；失败或首次启动则使用示例数据
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const raw = await bridge.loadTodoState();
        if (cancelled) return;
        let parsed: TodoState | null = null;
        if (raw) {
          try {
            parsed = sanitizeState(JSON.parse(raw));
          } catch {
            parsed = null;
          }
        }
        hydratedRef.current = true;
        setState(parsed ?? createSeedState());
      } catch (loadError) {
        if (cancelled) return;
        hydratedRef.current = true;
        setError(loadError instanceof Error ? loadError.message : String(loadError));
        setState(createSeedState());
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  // 状态变化后延迟保存，避免输入过程中频繁写入
  useEffect(() => {
    if (!state || !hydratedRef.current) return;

    const timer = window.setTimeout(() => {
      void bridge
        .saveTodoState(JSON.stringify(state))
        .then(() => setError(null))
        .catch((saveError: unknown) => {
          setError(saveError instanceof Error ? saveError.message : String(saveError));
        });
    }, SAVE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [state]);

  const clearError = useCallback(() => setError(null), []);

  const replaceState = useCallback((next: TodoState) => {
    setState(next);
  }, []);

  const addTask = useCallback((listId: string, title: string, options?: TaskOptions) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const task: TodoTask = {
      id: createId(),
      listId,
      title: trimmed,
      notes: "",
      steps: [],
      important: options?.important ?? false,
      myDay: options?.myDay ?? false,
      completed: false,
      dueDate: options?.dueDate ?? null,
      createdAt: Date.now(),
      completedAt: null,
    };
    setState((prev) => (prev ? { ...prev, tasks: [task, ...prev.tasks] } : prev));
  }, []);

  const updateTask = useCallback((id: string, patch: TaskPatch) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((task) => (task.id === id ? { ...task, ...patch } : task)),
          }
        : prev,
    );
  }, []);

  const toggleTask = useCallback((id: string) => {
    setState((prev) => {
      if (!prev) return prev;
      const now = Date.now();
      return {
        ...prev,
        tasks: prev.tasks.map((task) =>
          task.id === id
            ? { ...task, completed: !task.completed, completedAt: task.completed ? null : now }
            : task,
        ),
      };
    });
  }, []);

  const deleteTask = useCallback((id: string) => {
    setState((prev) => (prev ? { ...prev, tasks: prev.tasks.filter((task) => task.id !== id) } : prev));
  }, []);

  const restoreTask = useCallback((task: TodoTask, index: number) => {
    setState((prev) => {
      if (!prev || prev.tasks.some((item) => item.id === task.id)) return prev;
      const tasks = [...prev.tasks];
      const insertAt = Math.min(Math.max(index, 0), tasks.length);
      tasks.splice(insertAt, 0, task);
      return { ...prev, tasks };
    });
  }, []);

  const addStep = useCallback((taskId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const step: TodoStep = { id: createId(), title: trimmed, done: false };
    setState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((task) =>
              task.id === taskId ? { ...task, steps: [...task.steps, step] } : task,
            ),
          }
        : prev,
    );
  }, []);

  const updateStep = useCallback((taskId: string, stepId: string, patch: StepPatch) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((task) =>
              task.id === taskId
                ? {
                    ...task,
                    steps: task.steps.map((step) =>
                      step.id === stepId ? { ...step, ...patch } : step,
                    ),
                  }
                : task,
            ),
          }
        : prev,
    );
  }, []);

  const deleteStep = useCallback((taskId: string, stepId: string) => {
    setState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((task) =>
              task.id === taskId
                ? { ...task, steps: task.steps.filter((step) => step.id !== stepId) }
                : task,
            ),
          }
        : prev,
    );
  }, []);

  const addList = useCallback(
    (name: string, color: string, options?: AddListOptions): TodoList | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const list: TodoList = {
        id: options?.id ?? createId(),
        name: trimmed,
        color,
        ...(options?.team ? { team: options.team } : {}),
      };
      const initialTasks = options?.tasks?.map((task) => ({ ...task, listId: list.id }));
      setState((prev) =>
        prev
          ? {
              ...prev,
              lists: [...prev.lists, list],
              tasks: initialTasks ? [...initialTasks, ...prev.tasks] : prev.tasks,
            }
          : prev,
      );
      return list;
    },
    [],
  );

  const replaceTeamList = useCallback((id: string, payload: TeamListPayload) => {
    setState((prev) => {
      if (!prev) return prev;
      const target = prev.lists.find((list) => list.id === id);
      if (!target?.team) return prev;
      const tasks = payload.tasks.map((task) => ({ ...task, listId: id }));
      return {
        ...prev,
        lists: prev.lists.map((list) =>
          list.id === id ? { ...list, name: payload.name, color: payload.color } : list,
        ),
        tasks: [...prev.tasks.filter((task) => task.listId !== id), ...tasks],
      };
    });
  }, []);

  const setTeamSyncInterval = useCallback((id: string, minutes: number | null) => {
    const normalized = minutes === null ? null : normalizeSyncIntervalMinutes(minutes);
    setState((prev) => {
      if (!prev) return prev;
      const target = prev.lists.find((list) => list.id === id);
      if (!target?.team) return prev;
      if (normalized === null) {
        if (target.team.syncIntervalMinutes === undefined) return prev;
      } else if (target.team.syncIntervalMinutes === normalized) {
        return prev;
      }
      return {
        ...prev,
        lists: prev.lists.map((list) => {
          if (list.id !== id || !list.team) return list;
          if (normalized === null) {
            const { syncIntervalMinutes: _interval, ...team } = list.team;
            return { ...list, team };
          }
          return {
            ...list,
            team: {
              ...list.team,
              syncIntervalMinutes: normalized,
            },
          };
        }),
      };
    });
  }, []);

  const addTeamGroup = useCallback((name: string): TeamGroup | null => {
    const trimmed = Array.from(name.trim()).slice(0, 30).join("");
    if (!trimmed) return null;
    const group: TeamGroup = { id: createId(), name: trimmed };
    setState((prev) => (prev ? { ...prev, teamGroups: [...prev.teamGroups, group] } : prev));
    return group;
  }, []);

  const renameTeamGroup = useCallback((id: string, name: string) => {
    const trimmed = Array.from(name.trim()).slice(0, 30).join("");
    if (!trimmed) return;
    setState((prev) =>
      prev
        ? {
            ...prev,
            teamGroups: prev.teamGroups.map((group) =>
              group.id === id ? { ...group, name: trimmed } : group,
            ),
          }
        : prev,
    );
  }, []);

  const deleteTeamGroup = useCallback((id: string) => {
    setState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        teamGroups: prev.teamGroups.filter((group) => group.id !== id),
        lists: prev.lists.map((list) => {
          if (list.team?.groupId !== id) return list;
          const { groupId: _groupId, ...team } = list.team;
          return { ...list, team };
        }),
      };
    });
  }, []);

  const deleteList = useCallback((id: string) => {
    if (id === DEFAULT_LIST_ID) return;
    setState((prev) => {
      if (!prev || prev.lists.length <= 1) return prev;
      return {
        ...prev,
        lists: prev.lists.filter((list) => list.id !== id),
        tasks: prev.tasks.filter((task) => task.listId !== id),
      };
    });
  }, []);

  const reorderTask = useCallback((draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    setState((prev) => {
      if (!prev) return prev;
      const tasks = [...prev.tasks];
      const from = tasks.findIndex((task) => task.id === draggedId);
      if (from < 0) return prev;
      const [moved] = tasks.splice(from, 1);
      if (!moved) return prev;
      const targetIndex = tasks.findIndex((task) => task.id === targetId);
      if (targetIndex < 0) return prev;
      tasks.splice(targetIndex, 0, moved);
      return { ...prev, tasks };
    });
  }, []);

  return {
    state,
    error,
    clearError,
    replaceState,
    addTask,
    updateTask,
    toggleTask,
    deleteTask,
    restoreTask,
    addStep,
    updateStep,
    deleteStep,
    addList,
    replaceTeamList,
    setTeamSyncInterval,
    addTeamGroup,
    renameTeamGroup,
    deleteTeamGroup,
    deleteList,
    reorderTask,
  };
}
