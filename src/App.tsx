import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { bridge } from "./bridge";
import { CompactTaskList } from "./components/CompactTaskList";
import { CloseIcon } from "./components/icons";
import { NewListDialog } from "./components/NewListDialog";
import { NewTeamDialog } from "./components/NewTeamDialog";
import type { NewTeamInput, NewTeamResult } from "./components/NewTeamDialog";
import { SettingsPage } from "./components/SettingsPage";
import type { SettingsSection } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import { TaskDetail } from "./components/TaskDetail";
import { TaskPane } from "./components/TaskPane";
import type { TeamView } from "./components/TaskPane";
import { TeamGroupDialog } from "./components/TeamGroupDialog";
import {
  DARK_THEME_COLOR_ID,
  DEFAULT_FONT_SIZE,
  DEFAULT_SETTINGS,
  buildFontStack,
  buildSyncSettingsJson,
  getThemeColor,
  mergeRemoteSettingsJson,
  normalizeFontSize,
  normalizeSettings,
  sanitizeSettings,
  validateDataDir,
  validateGitConfig,
} from "./settings";
import type { AppSettings, SettingsActionResult } from "./settings";
import { DEFAULT_LIST_ID } from "./todo/seed";
import { sanitizeState, useTodoStore } from "./todo/store";
import { buildTeamPayload, parseTeamPayload, teamConfigKey } from "./todo/team";
import type { TeamConfig, TeamGroup, TodoState, TodoTask, ViewId } from "./todo/types";
import { createId } from "./todo/utils";
import "./App.css";

interface UndoState {
  task: TodoTask;
  index: number;
  reopenDetail: boolean;
}

interface TeamSyncStatus {
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
}

type TeamGroupDialogState =
  | { mode: "create" }
  | { mode: "rename"; group: TeamGroup }
  | { mode: "delete"; group: TeamGroup };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function App() {
  const {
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
    addTeamGroup,
    renameTeamGroup,
    deleteTeamGroup,
    deleteList,
    reorderTask,
  } = useTodoStore();

  const [viewId, setViewId] = useState<ViewId>("my-day");
  const [query, setQuery] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [newListOpen, setNewListOpen] = useState(false);
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  const [newTeamGroupId, setNewTeamGroupId] = useState<string | null>(null);
  const [teamGroupDialog, setTeamGroupDialog] = useState<TeamGroupDialogState | null>(null);
  const [teamStatus, setTeamStatus] = useState<Record<string, TeamSyncStatus>>({});
  const [undo, setUndo] = useState<UndoState | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("git");
  const [compactMode, setCompactMode] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const lastSyncedJsonRef = useRef<string | null>(null);
  const lastSyncedSettingsRef = useRef<string | null>(null);
  const pushQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const teamBaselineRef = useRef<Map<string, string>>(new Map());
  const teamPushQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  // 撤销恢复后把焦点移回任务行
  useEffect(() => {
    const id = pendingFocusRef.current;
    if (!id) return;
    pendingFocusRef.current = null;

    const frame = window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]`);
      const target = row?.querySelector<HTMLElement>(".task-row__body") ?? row;
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [state]);

  // 启动时读取本地设置
  useEffect(() => {
    let cancelled = false;
    bridge
      .loadAppSettings()
      .then((raw) => {
        if (cancelled) return;
        if (raw) {
          try {
            setSettings(sanitizeSettings(JSON.parse(raw)));
          } catch {
            // 设置文件损坏时回退到默认设置
          }
        }
        setSettingsReady(true);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setSyncError(errorMessage(loadError));
        setSettingsReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 建立本地数据、配置与远端同步的基线，避免启动后立即推送
  useEffect(() => {
    if (!state || !settingsReady) return;
    if (lastSyncedJsonRef.current === null) {
      lastSyncedJsonRef.current = JSON.stringify(state);
    }
    if (lastSyncedSettingsRef.current === null) {
      lastSyncedSettingsRef.current = buildSyncSettingsJson(settings);
    }
  }, [state, settings, settingsReady]);

  const counts = useMemo(() => {
    if (!state) return null;
    const byList: Record<string, number> = {};
    let myDay = 0;
    let important = 0;
    let planned = 0;
    let all = 0;

    for (const task of state.tasks) {
      if (task.completed) continue;
      all += 1;
      if (task.myDay) myDay += 1;
      if (task.important) important += 1;
      if (task.dueDate !== null) planned += 1;
      byList[task.listId] = (byList[task.listId] ?? 0) + 1;
    }
    return { myDay, important, planned, all, byList };
  }, [state]);

  const handleSelectView = useCallback((next: ViewId) => {
    setViewId(next);
    setQuery("");
    setSelectedTaskId(null);
    setSettingsOpen(false);
    setSidebarOpen(false);
  }, []);

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setSelectedTaskId(null);
  }, []);

  const handleAddTask = useCallback(
    (title: string) => {
      if (!state) return;
      const defaultListId =
        state.lists.find((list) => list.id === DEFAULT_LIST_ID)?.id ?? state.lists[0]?.id;
      if (!defaultListId) return;

      if (viewId.startsWith("list:")) {
        addTask(viewId.slice("list:".length), title);
      } else if (viewId === "my-day") {
        addTask(defaultListId, title, { myDay: true });
      } else if (viewId === "important") {
        addTask(defaultListId, title, { important: true });
      }
    },
    [state, viewId, addTask],
  );

  const handleDeleteTask = useCallback(
    (id: string) => {
      if (!state) return;
      const index = state.tasks.findIndex((task) => task.id === id);
      const task = state.tasks[index];
      if (!task) return;

      const reopenDetail = selectedTaskId === id;
      deleteTask(id);
      setSelectedTaskId((current) => (current === id ? null : current));
      setUndo({ task, index, reopenDetail });

      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setUndo(null), 6000);
    },
    [state, selectedTaskId, deleteTask],
  );

  const handleUndoDelete = useCallback(() => {
    if (!undo) return;
    restoreTask(undo.task, undo.index);
    pendingFocusRef.current = undo.task.id;
    if (undo.reopenDetail) setSelectedTaskId(undo.task.id);
    setUndo(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, [undo, restoreTask]);

  // 撤销 Toast 显示期间，Cmd/Ctrl+Z 触发撤销删除
  useEffect(() => {
    if (!undo) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "z") return;

      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable) return;
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      }

      event.preventDefault();
      handleUndoDelete();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undo, handleUndoDelete]);

  const dismissUndo = useCallback(() => {
    setUndo(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
    setSidebarOpen(false);
  }, []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleOpenProfile = useCallback(() => {
    setSettingsSection("profile");
    setSettingsOpen(true);
    setSidebarOpen(false);
  }, []);

  const handleEnterCompact = useCallback(() => {
    setSelectedTaskId(null);
    setSidebarOpen(false);
    setCompactMode(true);
  }, []);
  const handleExitCompact = useCallback(() => {
    setCompactMode(false);
    // 退出后把焦点还给主任务页的精简模式按钮
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(".pane-compact")?.focus();
    });
  }, []);

  // 精简模式下按 Esc 退出
  useEffect(() => {
    if (!compactMode || settingsOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      handleExitCompact();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [compactMode, settingsOpen, handleExitCompact]);

  // 原生菜单「设置…」与 Cmd/Ctrl+, 打开设置页
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;

    bridge
      .onOpenSettings(handleOpenSettings)
      .then((off) => {
        if (disposed) off();
        else unlisten = off;
      })
      .catch(() => {
        // 事件订阅失败不影响页面内入口
      });

    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key !== ",") return;
      event.preventDefault();
      handleOpenSettings();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handleOpenSettings]);

  // 串行化推送请求，避免并发操作同一个 Git 缓存仓库
  const pushState = useCallback(
    (config: AppSettings, stateJson: string, settingsJson: string | null) => {
      const run = pushQueueRef.current.then(() =>
        bridge.gitPushTodoState(
          config.gitRemoteUrl,
          config.gitBranch,
          stateJson,
          settingsJson,
        ),
      );
      pushQueueRef.current = run.catch(() => undefined);
      return run;
    },
    [],
  );

  // 串行化团队清单推送，并记录每个团队列表的同步状态
  const pushTeamPayload = useCallback(
    (listId: string, team: TeamConfig, stateJson: string): Promise<void> => {
      setTeamStatus((prev) => ({
        ...prev,
        [listId]: {
          syncing: true,
          lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
          error: null,
        },
      }));
      const run = teamPushQueueRef.current.then(() =>
        bridge.gitPushTeamState(team.remoteUrl, team.branch, stateJson),
      );
      teamPushQueueRef.current = run.catch(() => undefined);
      return run.then(
        () => {
          teamBaselineRef.current.set(listId, stateJson);
          setTeamStatus((prev) => ({
            ...prev,
            [listId]: { syncing: false, lastSyncedAt: Date.now(), error: null },
          }));
        },
        (pushError: unknown) => {
          setTeamStatus((prev) => ({
            ...prev,
            [listId]: {
              syncing: false,
              lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
              error: errorMessage(pushError),
            },
          }));
        },
      );
    },
    [],
  );

  // 切换数据目录失败时回滚设置文件中的 dataDir，避免后续读写落到异常目录
  const revertDataDir = useCallback(
    async (config: AppSettings, previousDataDir: string) => {
      try {
        await bridge.saveAppSettings(
          JSON.stringify({ ...config, dataDir: previousDataDir }),
        );
      } catch {
        // 回滚失败时保持现有文件，由后续保存覆盖
      }
    },
    [],
  );

  // 切换本地数据目录后：优先加载新目录里的任务数据，没有则把当前数据写入新目录
  const syncDataDir = useCallback(
    async (
      config: AppSettings,
      previousDataDir: string,
    ): Promise<{ error: string | null; message: string | null; stateJson: string | null }> => {
      if (!state) return { error: null, message: null, stateJson: null };
      const currentJson = JSON.stringify(state);
      if (config.dataDir === previousDataDir) {
        return { error: null, message: null, stateJson: currentJson };
      }

      try {
        const raw = await bridge.loadTodoState();
        if (raw) {
          let next: TodoState | null = null;
          try {
            next = sanitizeState(JSON.parse(raw));
          } catch {
            next = null;
          }
          if (!next) {
            await revertDataDir(config, previousDataDir);
            return {
              error: "新数据目录中的任务数据格式无法识别，已保留原数据目录",
              message: null,
              stateJson: null,
            };
          }
          const nextJson = JSON.stringify(next);
          lastSyncedJsonRef.current = nextJson;
          replaceState(next);
          dismissUndo();
          pendingFocusRef.current = null;
          setSelectedTaskId(null);
          setQuery("");
          return {
            error: null,
            message: "已切换到新数据目录并加载其中的任务数据",
            stateJson: nextJson,
          };
        }
        await bridge.saveTodoState(currentJson);
        return {
          error: null,
          message: "已切换到新数据目录并写入当前任务数据",
          stateJson: currentJson,
        };
      } catch (dirError: unknown) {
        await revertDataDir(config, previousDataDir);
        return {
          error: `切换数据目录失败：${errorMessage(dirError)}，已保留原数据目录`,
          message: null,
          stateJson: null,
        };
      }
    },
    [state, replaceState, dismissUndo, revertDataDir],
  );

  const handleSaveSettings = useCallback(
    async (draft: AppSettings): Promise<SettingsActionResult> => {
      const next = normalizeSettings(draft);
      const dataDirError = validateDataDir(next.dataDir);
      if (dataDirError) return { error: dataDirError, message: null };
      try {
        await bridge.saveAppSettings(JSON.stringify(next));
      } catch (saveError: unknown) {
        return { error: `保存设置失败：${errorMessage(saveError)}`, message: null };
      }
      const switched = await syncDataDir(next, settings.dataDir);
      if (switched.error) {
        setSettings({ ...next, dataDir: settings.dataDir });
        return { error: switched.error, message: null };
      }
      setSettings(next);
      setSyncError(null);
      return {
        error: null,
        message: switched.message ? `设置已保存，${switched.message}` : "设置已保存",
      };
    },
    [settings.dataDir, syncDataDir],
  );

  const handlePushRemote = useCallback(
    async (draft: AppSettings): Promise<SettingsActionResult> => {
      const config = normalizeSettings(draft);
      const configError = validateGitConfig(config.gitRemoteUrl, config.gitBranch);
      if (configError) return { error: configError, message: null };
      const dataDirError = validateDataDir(config.dataDir);
      if (dataDirError) return { error: dataDirError, message: null };
      if (!state) return { error: "任务数据尚未加载", message: null };

      try {
        await bridge.saveAppSettings(JSON.stringify(config));
      } catch (saveError: unknown) {
        return { error: `保存设置失败：${errorMessage(saveError)}`, message: null };
      }

      const switched = await syncDataDir(config, settings.dataDir);
      if (switched.error) {
        setSettings({ ...config, dataDir: settings.dataDir });
        return { error: switched.error, message: null };
      }

      const stateJson = switched.stateJson ?? JSON.stringify(state);
      const settingsJson = buildSyncSettingsJson(config);
      try {
        const result = await pushState(config, stateJson, settingsJson);
        lastSyncedJsonRef.current = stateJson;
        lastSyncedSettingsRef.current = settingsJson;
        setSettings(config);
        setSyncError(null);
        return { error: null, message: result.updated ? "已推送任务与配置" : "远端数据已是最新" };
      } catch (pushError: unknown) {
        setSettings(config);
        return { error: `推送失败：${errorMessage(pushError)}`, message: null };
      }
    },
    [state, pushState, settings.dataDir, syncDataDir],
  );

  const handlePullRemote = useCallback(
    async (draft: AppSettings): Promise<SettingsActionResult> => {
      const config = normalizeSettings(draft);
      const configError = validateGitConfig(config.gitRemoteUrl, config.gitBranch);
      if (configError) return { error: configError, message: null };
      const dataDirError = validateDataDir(config.dataDir);
      if (dataDirError) return { error: dataDirError, message: null };

      try {
        await bridge.saveAppSettings(JSON.stringify(config));
      } catch (saveError: unknown) {
        return { error: `保存设置失败：${errorMessage(saveError)}`, message: null };
      }

      const switched = await syncDataDir(config, settings.dataDir);
      if (switched.error) {
        setSettings({ ...config, dataDir: settings.dataDir });
        return { error: switched.error, message: null };
      }

      try {
        const [raw, rawSettings] = await Promise.all([
          bridge.gitPullTodoState(config.gitRemoteUrl, config.gitBranch),
          bridge.gitPullAppSettings(config.gitRemoteUrl, config.gitBranch),
        ]);

        let mergedSettings = config;
        if (rawSettings) {
          try {
            mergedSettings = mergeRemoteSettingsJson(rawSettings, config);
          } catch (settingsError: unknown) {
            setSettings(config);
            return { error: errorMessage(settingsError), message: null };
          }
          try {
            await bridge.saveAppSettings(JSON.stringify(mergedSettings));
          } catch (saveError: unknown) {
            setSettings(config);
            return { error: `保存远端配置失败：${errorMessage(saveError)}`, message: null };
          }
        }

        setSettings(mergedSettings);
        lastSyncedSettingsRef.current = buildSyncSettingsJson(mergedSettings);
        if (!raw) {
          if (!rawSettings) {
            return { error: null, message: "远端仓库暂无任务数据，请先推送当前数据" };
          }
          return { error: null, message: "已从远端恢复配置，远端暂无任务数据" };
        }

        let next: TodoState | null = null;
        try {
          next = sanitizeState(JSON.parse(raw));
        } catch {
          next = null;
        }
        if (!next) return { error: "远端任务数据格式无法识别", message: null };

        lastSyncedJsonRef.current = JSON.stringify(next);
        replaceState(next);
        dismissUndo();
        pendingFocusRef.current = null;
        setSelectedTaskId(null);
        setQuery("");
        setSyncError(null);
        return {
          error: null,
          message: rawSettings ? "已从远端恢复任务与配置" : "已从远端恢复任务数据",
        };
      } catch (pullError: unknown) {
        setSettings(config);
        return { error: `拉取失败：${errorMessage(pullError)}`, message: null };
      }
    },
    [replaceState, dismissUndo, settings.dataDir, syncDataDir],
  );

  // 开启自动同步后，本地任务或配置变化时延迟推送
  useEffect(() => {
    if (!state || !settingsReady) return;
    if (!settings.gitRemoteUrl || !settings.autoSync) return;

    const stateJson = JSON.stringify(state);
    const settingsJson = buildSyncSettingsJson(settings);
    if (lastSyncedJsonRef.current === null || lastSyncedSettingsRef.current === null) {
      lastSyncedJsonRef.current = stateJson;
      lastSyncedSettingsRef.current = settingsJson;
      return;
    }
    if (stateJson === lastSyncedJsonRef.current && settingsJson === lastSyncedSettingsRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      pushState(settings, stateJson, settingsJson)
        .then(() => {
          lastSyncedJsonRef.current = stateJson;
          lastSyncedSettingsRef.current = settingsJson;
          setSyncError(null);
        })
        .catch((pushError: unknown) => {
          setSyncError(`自动同步失败：${errorMessage(pushError)}`);
        });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [state, settings, settingsReady, pushState]);

  // 团队清单变化后自动推送（本地改动防抖 1.5 秒）
  useEffect(() => {
    if (!state || !settingsReady) return;
    const teamLists = state.lists.filter((list) => list.team);
    const teamIds = new Set(teamLists.map((list) => list.id));
    for (const id of Array.from(teamBaselineRef.current.keys())) {
      if (!teamIds.has(id)) teamBaselineRef.current.delete(id);
    }

    const timers: number[] = [];
    for (const list of teamLists) {
      if (!list.team) continue;
      const payload = buildTeamPayload(list, state.tasks);
      const baseline = teamBaselineRef.current.get(list.id);
      if (baseline === undefined) {
        teamBaselineRef.current.set(list.id, payload);
        continue;
      }
      if (payload === baseline) continue;
      const team = list.team;
      timers.push(
        window.setTimeout(() => {
          void pushTeamPayload(list.id, team, payload);
        }, 1500),
      );
    }
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [state, settingsReady, pushTeamPayload]);

  const handleDeleteList = useCallback(() => {
    if (!viewId.startsWith("list:")) return;
    const listId = viewId.slice("list:".length);
    deleteList(listId);
    teamBaselineRef.current.delete(listId);
    setTeamStatus((prev) => {
      if (!(listId in prev)) return prev;
      const next = { ...prev };
      delete next[listId];
      return next;
    });
    setViewId("my-day");
    setSelectedTaskId(null);
  }, [viewId, deleteList]);

  const handleCreateList = useCallback(
    (name: string, color: string) => {
      const list = addList(name, color);
      if (!list) return;
      setNewListOpen(false);
      setViewId(`list:${list.id}`);
      setQuery("");
      setSelectedTaskId(null);
    },
    [addList],
  );

  const handleCreateTeam = useCallback(
    async (input: NewTeamInput): Promise<NewTeamResult> => {
      if (!state) return { error: "任务数据尚未加载" };
      const name = input.name.trim();
      if (!name) return { error: "请填写团队清单名称" };
      const configError = validateGitConfig(input.remoteUrl, input.branch);
      if (configError) return { error: configError };
      const remoteUrl = input.remoteUrl.trim();
      const branch = input.branch.trim() || "main";
      const key = teamConfigKey(remoteUrl, branch);
      if (
        state.lists.some(
          (list) => list.team && teamConfigKey(list.team.remoteUrl, list.team.branch) === key,
        )
      ) {
        return { error: "该 Git 仓库分支已添加到团队清单中" };
      }

      const id = createId();
      let groupId: string | undefined;
      if (input.groupId) {
        if (!state.teamGroups.some((group) => group.id === input.groupId)) {
          return { error: "分组不存在" };
        }
        groupId = input.groupId;
      }
      const team: TeamConfig = { remoteUrl, branch, ...(groupId ? { groupId } : {}) };
      try {
        const raw = await bridge.gitPullTeamState(remoteUrl, branch);
        let listName = name;
        let listColor = input.color;
        let initialTasks: TodoTask[] = [];
        if (raw) {
          const parsed = parseTeamPayload(raw, id, { name, color: input.color });
          if (!parsed) return { error: "远端团队清单文件格式无法识别" };
          listName = parsed.name;
          listColor = parsed.color;
          initialTasks = parsed.tasks;
        } else {
          const initialPayload = buildTeamPayload({ id, name, color: input.color, team }, []);
          await bridge.gitPushTeamState(remoteUrl, branch, initialPayload);
        }
        addList(listName, listColor, { id, team, tasks: initialTasks });
        teamBaselineRef.current.set(
          id,
          buildTeamPayload({ id, name: listName, color: listColor, team }, initialTasks),
        );
        setTeamStatus((prev) => ({
          ...prev,
          [id]: { syncing: false, lastSyncedAt: Date.now(), error: null },
        }));
        setNewTeamOpen(false);
        setNewTeamGroupId(null);
        setViewId(`list:${id}`);
        setQuery("");
        setSelectedTaskId(null);
        setSidebarOpen(false);
        setSettingsOpen(false);
        return { error: null };
      } catch (createError: unknown) {
        return { error: `连接团队仓库失败：${errorMessage(createError)}` };
      }
    },
    [state, addList],
  );

  const handlePullTeam = useCallback(
    async (listId: string) => {
      if (!state) return;
      const list = state.lists.find((item) => item.id === listId);
      if (!list?.team) return;
      const { team } = list;
      setTeamStatus((prev) => ({
        ...prev,
        [listId]: {
          syncing: true,
          lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
          error: null,
        },
      }));
      try {
        const raw = await bridge.gitPullTeamState(team.remoteUrl, team.branch);
        if (!raw) {
          setTeamStatus((prev) => ({
            ...prev,
            [listId]: {
              syncing: false,
              lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
              error: null,
            },
          }));
          await pushTeamPayload(listId, team, buildTeamPayload(list, state.tasks));
          return;
        }
        const parsed = parseTeamPayload(raw, listId, { name: list.name, color: list.color });
        if (!parsed) {
          setTeamStatus((prev) => ({
            ...prev,
            [listId]: {
              syncing: false,
              lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
              error: "远端团队清单文件格式无法识别",
            },
          }));
          return;
        }
        teamBaselineRef.current.set(
          listId,
          buildTeamPayload({ ...list, name: parsed.name, color: parsed.color }, parsed.tasks),
        );
        replaceTeamList(listId, parsed);
        dismissUndo();
        setSelectedTaskId((current) => {
          if (!current) return current;
          const selected = state.tasks.find((task) => task.id === current);
          if (!selected || selected.listId !== listId) return current;
          return parsed.tasks.some((task) => task.id === current) ? current : null;
        });
        setTeamStatus((prev) => ({
          ...prev,
          [listId]: { syncing: false, lastSyncedAt: Date.now(), error: null },
        }));
      } catch (pullError: unknown) {
        setTeamStatus((prev) => ({
          ...prev,
          [listId]: {
            syncing: false,
            lastSyncedAt: prev[listId]?.lastSyncedAt ?? null,
            error: errorMessage(pullError),
          },
        }));
      }
    },
    [state, replaceTeamList, dismissUndo, pushTeamPayload],
  );

  const handlePushTeam = useCallback(
    (listId: string) => {
      if (!state) return;
      const list = state.lists.find((item) => item.id === listId);
      if (!list?.team) return;
      void pushTeamPayload(listId, list.team, buildTeamPayload(list, state.tasks));
    },
    [state, pushTeamPayload],
  );

  const handleCloseNewList = useCallback(() => setNewListOpen(false), []);
  const handleCloseNewTeam = useCallback(() => {
    setNewTeamOpen(false);
    setNewTeamGroupId(null);
  }, []);
  const handleOpenNewTeam = useCallback(() => {
    setNewTeamGroupId(null);
    setNewTeamOpen(true);
    setSidebarOpen(false);
  }, []);
  const handleOpenNewTeamInGroup = useCallback(
    (groupId: string) => {
      if (!state?.teamGroups.some((group) => group.id === groupId)) return;
      setNewTeamGroupId(groupId);
      setNewTeamOpen(true);
      setSidebarOpen(false);
    },
    [state],
  );
  const openTeamGroupDialog = useCallback((dialog: TeamGroupDialogState) => {
    setTeamGroupDialog(dialog);
    setSidebarOpen(false);
  }, []);
  const handleCloseTeamGroupDialog = useCallback(() => setTeamGroupDialog(null), []);
  const handleNewTeamGroup = useCallback(
    () => openTeamGroupDialog({ mode: "create" }),
    [openTeamGroupDialog],
  );
  const handleRenameTeamGroup = useCallback(
    (group: TeamGroup) => openTeamGroupDialog({ mode: "rename", group }),
    [openTeamGroupDialog],
  );
  const handleDeleteTeamGroup = useCallback(
    (group: TeamGroup) => openTeamGroupDialog({ mode: "delete", group }),
    [openTeamGroupDialog],
  );
  const handleCreateTeamGroup = useCallback(
    (name: string): string | null => {
      if (!state) return "任务数据尚未加载";
      const trimmed = name.trim();
      if (!trimmed) return "请填写分组名称";
      if (state.teamGroups.some((group) => group.name === trimmed)) return "已存在同名分组";
      return addTeamGroup(trimmed) ? null : "创建分组失败";
    },
    [state, addTeamGroup],
  );
  const handleRenameTeamGroupSubmit = useCallback(
    (groupId: string, name: string): string | null => {
      if (!state) return "任务数据尚未加载";
      const trimmed = name.trim();
      if (!trimmed) return "请填写分组名称";
      if (!state.teamGroups.some((group) => group.id === groupId)) return "分组不存在";
      if (
        state.teamGroups.some((group) => group.id !== groupId && group.name === trimmed)
      ) {
        return "已存在同名分组";
      }
      renameTeamGroup(groupId, trimmed);
      return null;
    },
    [state, renameTeamGroup],
  );
  const handleDeleteTeamGroupConfirm = useCallback(
    (groupId: string) => {
      deleteTeamGroup(groupId);
    },
    [deleteTeamGroup],
  );
  const handleOpenSidebar = useCallback(() => setSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);

  if (!state || !counts) {
    return (
      <div className="boot" role="status">
        <span className="boot__spinner" aria-hidden="true" />
        正在加载任务…
      </div>
    );
  }

  const selectedTask = selectedTaskId
    ? (state.tasks.find((task) => task.id === selectedTaskId) ?? null)
    : null;
  const canDeleteList = viewId.startsWith("list:") && viewId !== `list:${DEFAULT_LIST_ID}`;
  const activeList = viewId.startsWith("list:")
    ? (state.lists.find((list) => list.id === viewId.slice("list:".length)) ?? null)
    : null;
  const activeTeam = activeList?.team ?? null;
  const activeTeamStatus = activeList ? teamStatus[activeList.id] : undefined;
  const teamView: TeamView | null =
    activeList && activeTeam
      ? {
          remoteUrl: activeTeam.remoteUrl,
          branch: activeTeam.branch,
          syncing: activeTeamStatus?.syncing ?? false,
          lastSyncedAt: activeTeamStatus?.lastSyncedAt ?? null,
          error: activeTeamStatus?.error ?? null,
          onPull: () => void handlePullTeam(activeList.id),
          onPush: () => handlePushTeam(activeList.id),
        }
      : null;
  const toastError = error ?? syncError;
  const dismissToastError = () => {
    if (error) clearError();
    if (syncError) setSyncError(null);
  };

  const themeColor = getThemeColor(settings.themeColor);
  const hasThemeImage = settings.themeMode === "image" && settings.themeImage.length > 0;
  const hasCustomSolid = settings.themeMode === "solid" && settings.themeColor !== "default";
  const themed = hasThemeImage || hasCustomSolid;
  const isDarkTheme = settings.themeMode === "solid" && settings.themeColor === DARK_THEME_COLOR_ID;
  const scrimRatio = settings.themeImageScrim / 80;
  const panelAlpha = 0.14 + scrimRatio * 0.68;
  const panelAlphaStrong = Math.min(0.94, panelAlpha + 0.14);
  const cardAlpha = 0.45 + scrimRatio * 0.45;
  const themeStyle = themed
    ? ({
        "--theme-bg": themeColor.value,
        "--theme-image": hasThemeImage ? `url("${settings.themeImage}")` : "none",
        "--theme-scrim": String(settings.themeImageScrim / 100),
        "--theme-panel-alpha": panelAlpha.toFixed(2),
        "--theme-panel-alpha-strong": panelAlphaStrong.toFixed(2),
        "--theme-panel-blur": `${(scrimRatio * 20).toFixed(1)}px`,
        "--theme-card-alpha": cardAlpha.toFixed(2),
      } as CSSProperties)
    : undefined;
  const fontBold = settings.fontBold === true;
  const appStyle = {
    ...(themeStyle ?? {}),
    "--app-font-family": buildFontStack(settings.fontFamily),
    "--font-scale": String(normalizeFontSize(settings.fontSize) / DEFAULT_FONT_SIZE),
    "--font-weight-normal": fontBold ? "600" : "400",
    "--font-weight-medium": fontBold ? "700" : "500",
    "--font-weight-semibold": fontBold ? "800" : "600",
    "--app-font-style": settings.fontItalic === true ? "italic" : "normal",
  } as CSSProperties;

  return (
    <div
      className={`app-shell${compactMode ? " app-shell--compact" : ""}${
        themed ? " app-shell--themed" : ""
      }${hasThemeImage ? " app-shell--image" : ""}${isDarkTheme ? " app-shell--dark" : ""}`}
      style={appStyle}
    >
      {!compactMode && (
        <Sidebar
          lists={state.lists}
          teamGroups={state.teamGroups}
          counts={counts}
          viewId={viewId}
          query={query}
          open={sidebarOpen}
          settingsActive={settingsOpen}
          profile={settings}
          gitBranch={settings.gitRemoteUrl ? settings.gitBranch : null}
          onSelectView={handleSelectView}
          onQueryChange={handleQueryChange}
          onNewList={() => setNewListOpen(true)}
          onNewTeam={handleOpenNewTeam}
          onNewTeamInGroup={handleOpenNewTeamInGroup}
          onNewTeamGroup={handleNewTeamGroup}
          onRenameTeamGroup={handleRenameTeamGroup}
          onDeleteTeamGroup={handleDeleteTeamGroup}
          onEditProfile={handleOpenProfile}
          onOpenSettings={handleOpenSettings}
          onClose={handleCloseSidebar}
        />
      )}

      <main className="main">
        {settingsOpen ? (
          <SettingsPage
            settings={settings}
            section={settingsSection}
            onSectionChange={setSettingsSection}
            onBack={handleCloseSettings}
            onSave={handleSaveSettings}
            onPush={handlePushRemote}
            onPull={handlePullRemote}
          />
        ) : compactMode ? (
          <CompactTaskList
            state={state}
            viewId={viewId}
            onToggleTask={toggleTask}
            onExit={handleExitCompact}
          />
        ) : (
          <>
            <TaskPane
              state={state}
              viewId={viewId}
              query={query}
              selectedTaskId={selectedTask?.id ?? null}
              canDeleteList={canDeleteList}
              teamView={teamView}
              onOpenSidebar={handleOpenSidebar}
              onSelectTask={setSelectedTaskId}
              onAddTask={handleAddTask}
              onToggleTask={toggleTask}
              onUpdateTask={updateTask}
              onDeleteTask={handleDeleteTask}
              onDeleteList={handleDeleteList}
              onReorderTask={reorderTask}
              onEnterCompact={handleEnterCompact}
            />

            {selectedTask && (
              <>
                <button
                  type="button"
                  className="detail-backdrop"
                  aria-label="关闭任务详情"
                  onClick={() => setSelectedTaskId(null)}
                />
                <TaskDetail
                  task={selectedTask}
                  lists={state.lists}
                  onClose={() => setSelectedTaskId(null)}
                  onUpdate={(patch) => updateTask(selectedTask.id, patch)}
                  onToggle={() => toggleTask(selectedTask.id)}
                  onDelete={() => handleDeleteTask(selectedTask.id)}
                  onAddStep={(title) => addStep(selectedTask.id, title)}
                  onUpdateStep={(stepId, patch) => updateStep(selectedTask.id, stepId, patch)}
                  onDeleteStep={(stepId) => deleteStep(selectedTask.id, stepId)}
                />
              </>
            )}
          </>
        )}
      </main>

      {newListOpen && (
        <NewListDialog open={newListOpen} onClose={handleCloseNewList} onCreate={handleCreateList} />
      )}

      {newTeamOpen && (
        <NewTeamDialog
          open={newTeamOpen}
          initialGroupId={newTeamGroupId}
          onClose={handleCloseNewTeam}
          onCreate={handleCreateTeam}
        />
      )}

      {teamGroupDialog && (
        <TeamGroupDialog
          mode={teamGroupDialog.mode}
          group={teamGroupDialog.mode === "create" ? null : teamGroupDialog.group}
          onClose={handleCloseTeamGroupDialog}
          onCreate={handleCreateTeamGroup}
          onRename={handleRenameTeamGroupSubmit}
          onDelete={handleDeleteTeamGroupConfirm}
        />
      )}

      {(undo || toastError) && (
        <div className="toast-region">
          {undo && (
            <div className="toast" role="status">
              <span className="toast__message">已删除“{undo.task.title}”</span>
              <button
                type="button"
                className="toast__action"
                onClick={handleUndoDelete}
                aria-keyshortcuts="Meta+Z Control+Z"
                title="撤销删除（⌘Z / Ctrl+Z）"
              >
                撤销
              </button>
              <button
                type="button"
                className="toast__close"
                onClick={dismissUndo}
                aria-label="关闭提示"
              >
                <CloseIcon size={14} />
              </button>
            </div>
          )}
          {toastError && (
            <div className="toast toast--error" role="alert">
              <span className="toast__message">{toastError}</span>
              <button
                type="button"
                className="toast__close"
                onClick={dismissToastError}
                aria-label="关闭提示"
              >
                <CloseIcon size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;
