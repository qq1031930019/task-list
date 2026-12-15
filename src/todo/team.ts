import { sanitizeTask } from "./store";
import type { TodoList, TodoTask } from "./types";

/** 团队任务清单在 Git 仓库中保存的文件名 */
export const TEAM_STATE_FILE = "team-task-list.json";

export interface TeamListPayload {
  name: string;
  color: string;
  tasks: TodoTask[];
}

type TeamTaskDto = Omit<TodoTask, "listId"> & { listId?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function clampText(value: string, maxLength: number): string {
  return Array.from(value.trim()).slice(0, maxLength).join("");
}

/** 生成团队清单在远端仓库中的唯一标识，用于避免重复添加同一仓库分支 */
export function teamConfigKey(remoteUrl: string, branch: string): string {
  return `${remoteUrl.trim()}#${branch.trim()}`;
}

/** 将团队清单序列化为远端文件内容（任务不带本地 listId，便于不同成员映射到各自列表） */
export function buildTeamPayload(list: TodoList, tasks: TodoTask[]): string {
  const teamTasks: TeamTaskDto[] = tasks
    .filter((task) => task.listId === list.id)
    .map(({ listId: _listId, ...task }) => task);
  return JSON.stringify({
    version: 1,
    list: { name: list.name, color: list.color },
    tasks: teamTasks,
  });
}

/** 解析远端团队清单文件；任务 listId 统一映射为本地团队列表 id */
export function parseTeamPayload(
  raw: string,
  listId: string,
  fallback: { name: string; color: string },
): TeamListPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const listMeta = isRecord(parsed.list) ? parsed.list : {};
  const rawName =
    typeof listMeta.name === "string" ? clampText(listMeta.name, 30) : "";
  const rawColor = typeof listMeta.color === "string" ? listMeta.color.trim() : "";
  const name = rawName || fallback.name;
  const color = rawColor || fallback.color;
  if (!Array.isArray(parsed.tasks)) return null;

  const tasks: TodoTask[] = [];
  for (const item of parsed.tasks) {
    if (!isRecord(item)) continue;
    const task = sanitizeTask({ ...item, listId });
    if (task) tasks.push(task);
    if (tasks.length >= 5000) break;
  }
  return { name, color, tasks };
}
