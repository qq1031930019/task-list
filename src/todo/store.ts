import { useCallback, useEffect, useRef, useState } from "react";

import { bridge } from "../bridge";
import { createSeedState, DEFAULT_LIST_ID } from "./seed";
import type { TodoList, TodoState, TodoStep, TodoTask } from "./types";
import { createId } from "./utils";

const SAVE_DELAY_MS = 350;

export type TaskPatch = Partial<Omit<TodoTask, "id">>;
export type TaskOptions = Partial<Pick<TodoTask, "myDay" | "important" | "dueDate">>;
export type StepPatch = Partial<Omit<TodoStep, "id">>;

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

function sanitizeTask(raw: unknown): TodoTask | null {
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

function sanitizeList(raw: unknown): TodoList | null {
  if (!isRecord(raw) || typeof raw.name !== "string") return null;
  return {
    id: typeof raw.id === "string" ? raw.id : createId(),
    name: raw.name,
    color: typeof raw.color === "string" ? raw.color : "#2564cf",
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
  return { lists, tasks };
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
  addList: (name: string, color: string) => TodoList | null;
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

  const addList = useCallback((name: string, color: string): TodoList | null => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const list: TodoList = { id: createId(), name: trimmed, color };
    setState((prev) => (prev ? { ...prev, lists: [...prev.lists, list] } : prev));
    return list;
  }, []);

  const deleteList = useCallback((id: string) => {
    if (id === DEFAULT_LIST_ID) return;
    setState((prev) => {
      if (!prev || prev.lists.length <= 1) return prev;
      return {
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
    deleteList,
    reorderTask,
  };
}
