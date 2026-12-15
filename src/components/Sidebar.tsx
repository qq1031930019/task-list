import { bridge } from "../bridge";
import { getAvatarColor } from "../settings";
import type { ProfileSettings } from "../settings";
import type { TodoList, ViewId } from "../todo/types";
import {
  CalendarIcon,
  ListIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
  SunIcon,
  TasksIcon,
} from "./icons";

export interface TaskCounts {
  myDay: number;
  important: number;
  planned: number;
  all: number;
  byList: Record<string, number>;
}

interface SidebarProps {
  lists: TodoList[];
  counts: TaskCounts;
  viewId: ViewId;
  query: string;
  open: boolean;
  /** 是否处于设置页 */
  settingsActive: boolean;
  /** 侧边栏顶部显示的个人资料 */
  profile: ProfileSettings;
  /** 已配置的 Git 分支；未配置时为 null */
  gitBranch: string | null;
  onSelectView: (viewId: ViewId) => void;
  onQueryChange: (value: string) => void;
  onNewList: () => void;
  onEditProfile: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function Sidebar({
  lists,
  counts,
  viewId,
  query,
  open,
  settingsActive,
  profile,
  gitBranch,
  onSelectView,
  onQueryChange,
  onNewList,
  onEditProfile,
  onOpenSettings,
  onClose,
}: SidebarProps) {
  const searching = query.trim().length > 0;
  const navClass = (active: boolean) => `nav-item${active ? " nav-item--active" : ""}`;
  const avatar = getAvatarColor(profile.avatarColor);

  return (
    <>
      {open && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="关闭侧边栏"
          onClick={onClose}
        />
      )}
      <aside className={`sidebar${open ? " sidebar--open" : ""}`} aria-label="导航">
        <button
          type="button"
          className="sidebar__profile"
          onClick={onEditProfile}
          aria-label={`编辑个人资料：${profile.displayName}`}
          title="编辑个人资料"
        >
          <span
            className="avatar"
            style={{
              background: `linear-gradient(135deg, ${avatar.from}, ${avatar.to})`,
              boxShadow: `0 2px 6px ${avatar.to}40`,
            }}
            aria-hidden="true"
          >
            {profile.avatarText}
          </span>
          <span className="sidebar__profile-text">
            <span className="sidebar__name">{profile.displayName}</span>
            {profile.subtitle && <span className="sidebar__sub">{profile.subtitle}</span>}
          </span>
        </button>

        <label className="search-box">
          <SearchIcon size={16} className="search-box__icon" />
          <input
            type="search"
            className="search-box__input"
            placeholder="搜索"
            value={query}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
            aria-label="搜索任务"
          />
        </label>

        <nav className="sidebar__nav" aria-label="智能列表">
          <button
            type="button"
            className={navClass(!searching && viewId === "my-day")}
            onClick={() => onSelectView("my-day")}
            aria-current={!searching && viewId === "my-day" ? "page" : undefined}
          >
            <SunIcon size={18} className="nav-item__icon" />
            <span className="nav-item__label">我的一天</span>
            {counts.myDay > 0 && <span className="nav-item__count">{counts.myDay}</span>}
          </button>

          <button
            type="button"
            className={navClass(!searching && viewId === "important")}
            onClick={() => onSelectView("important")}
            aria-current={!searching && viewId === "important" ? "page" : undefined}
          >
            <StarIcon size={18} className="nav-item__icon" />
            <span className="nav-item__label">重要</span>
            {counts.important > 0 && <span className="nav-item__count">{counts.important}</span>}
          </button>

          <button
            type="button"
            className={navClass(!searching && viewId === "planned")}
            onClick={() => onSelectView("planned")}
            aria-current={!searching && viewId === "planned" ? "page" : undefined}
          >
            <CalendarIcon size={18} className="nav-item__icon" />
            <span className="nav-item__label">已计划</span>
            {counts.planned > 0 && <span className="nav-item__count">{counts.planned}</span>}
          </button>

          <button
            type="button"
            className={navClass(!searching && viewId === "all")}
            onClick={() => onSelectView("all")}
            aria-current={!searching && viewId === "all" ? "page" : undefined}
          >
            <ListIcon size={18} className="nav-item__icon" />
            <span className="nav-item__label">所有</span>
            {counts.all > 0 && <span className="nav-item__count">{counts.all}</span>}
          </button>
        </nav>

        <div className="sidebar__section-header">
          <span>列表</span>
          <button
            type="button"
            className="icon-button icon-button--small"
            onClick={onNewList}
            aria-label="新建列表"
            title="新建列表"
          >
            <PlusIcon size={16} />
          </button>
        </div>

        <nav className="sidebar__nav" aria-label="我的列表">
          {lists.map((list) => {
            const active = !searching && viewId === `list:${list.id}`;
            const count = counts.byList[list.id] ?? 0;
            return (
              <button
                key={list.id}
                type="button"
                className={navClass(active)}
                onClick={() => onSelectView(`list:${list.id}`)}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav-item__list-icon" style={{ color: list.color }}>
                  <TasksIcon size={18} />
                </span>
                <span className="nav-item__label">{list.name}</span>
                {count > 0 && <span className="nav-item__count">{count}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar__footer">
          <span className="sidebar__footer-status">
            <span
              className={`status-dot${bridge.isTauri ? " status-dot--native" : ""}`}
              aria-hidden="true"
            />
            <span className="sidebar__footer-text">
              {gitBranch
                ? `Git 同步 · ${gitBranch}`
                : bridge.isTauri
                  ? "已连接本地存储"
                  : "浏览器模拟存储"}
            </span>
          </span>
          <button
            type="button"
            className={`icon-button icon-button--small${settingsActive ? " icon-button--active" : ""}`}
            onClick={onOpenSettings}
            aria-label="设置"
            aria-current={settingsActive ? "page" : undefined}
            title="设置"
          >
            <SettingsIcon size={16} />
          </button>
        </div>
      </aside>
    </>
  );
}
