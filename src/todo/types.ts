/**
 * 任务清单数据模型。
 *
 * 整体状态会被序列化成 JSON，通过 bridge 保存到本地：
 * - Tauri 中写入应用数据目录的 todo-state.json
 * - 浏览器中写入 localStorage
 */

export interface TodoStep {
  id: string;
  title: string;
  done: boolean;
}

export interface TodoTask {
  id: string;
  listId: string;
  title: string;
  notes: string;
  steps: TodoStep[];
  /** 标记为重要（星标） */
  important: boolean;
  /** 加入“我的一天” */
  myDay: boolean;
  completed: boolean;
  /** 到期日期，格式 YYYY-MM-DD（本地日期）；null 表示未设置 */
  dueDate: string | null;
  createdAt: number;
  completedAt: number | null;
}

export interface TeamGroup {
  id: string;
  name: string;
}

export interface TeamConfig {
  /** 团队任务清单对应的 Git 仓库地址 */
  remoteUrl: string;
  /** 团队任务清单所在分支 */
  branch: string;
  /** 所属团队分组 id；未设置表示未分组 */
  groupId?: string;
  /** 该团队清单独立的定时检查间隔（分钟）；未设置时跟随全局同步间隔 */
  syncIntervalMinutes?: number;
}

export interface TodoList {
  id: string;
  name: string;
  /** 列表主题色（十六进制） */
  color: string;
  /** 团队任务清单的 Git 仓库配置；个人列表不设置 */
  team?: TeamConfig;
}

export interface TodoState {
  lists: TodoList[];
  tasks: TodoTask[];
  /** 团队任务清单分组 */
  teamGroups: TeamGroup[];
}

export type SmartViewId = "my-day" | "important" | "planned" | "all";

/** 智能列表直接用 id，自定义列表用 `list:<listId>` */
export type ViewId = SmartViewId | `list:${string}`;
