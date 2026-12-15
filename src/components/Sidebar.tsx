import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { bridge } from "../bridge";
import { getAvatarColor } from "../settings";
import type { ProfileSettings } from "../settings";
import type { TeamGroup, TodoList, ViewId } from "../todo/types";
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EditIcon,
  FolderIcon,
  GitBranchIcon,
  ListIcon,
  MoreIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
  SunIcon,
  TasksIcon,
  TrashIcon,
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
  teamGroups: TeamGroup[];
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
  onNewTeam: () => void;
  onNewTeamInGroup: (groupId: string) => void;
  onNewTeamGroup: () => void;
  onRenameTeamGroup: (group: TeamGroup) => void;
  onDeleteTeamGroup: (group: TeamGroup) => void;
  onEditProfile: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

function menuPosition(trigger: HTMLElement, width: number, height: number) {
  const rect = trigger.getBoundingClientRect();
  return {
    x: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
    y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8)),
  };
}

export function Sidebar({
  lists,
  teamGroups,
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
  onNewTeam,
  onNewTeamInGroup,
  onNewTeamGroup,
  onRenameTeamGroup,
  onDeleteTeamGroup,
  onEditProfile,
  onOpenSettings,
  onClose,
}: SidebarProps) {
  const [createMenu, setCreateMenu] = useState<{ x: number; y: number } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ groupId: string; x: number; y: number } | null>(
    null,
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const menuRef = useRef<HTMLDivElement>(null);
  const searching = query.trim().length > 0;
  const navClass = (active: boolean) => `nav-item${active ? " nav-item--active" : ""}`;
  const avatar = getAvatarColor(profile.avatarColor);
  const personalLists = lists.filter((list) => !list.team);
  const teamLists = lists.filter((list) => list.team);
  const groupIds = new Set(teamGroups.map((group) => group.id));
  const ungroupedTeamLists = teamLists.filter(
    (list) => !list.team?.groupId || !groupIds.has(list.team.groupId),
  );

  useEffect(() => {
    if (!createMenu && !groupMenu) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (menuRef.current?.contains(target)) return;
      if (target?.closest("[data-team-menu-trigger]")) return;
      setCreateMenu(null);
      setGroupMenu(null);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setCreateMenu(null);
        setGroupMenu(null);
      }
    }
    function closeMenus() {
      setCreateMenu(null);
      setGroupMenu(null);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", closeMenus);
    window.addEventListener("scroll", closeMenus, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", closeMenus);
      window.removeEventListener("scroll", closeMenus, true);
    };
  }, [createMenu, groupMenu]);

  useEffect(() => {
    if (groupMenu && !teamGroups.some((group) => group.id === groupMenu.groupId)) {
      setGroupMenu(null);
    }
  }, [teamGroups, groupMenu]);

  function toggleCreateMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    if (createMenu) {
      setCreateMenu(null);
      return;
    }
    setGroupMenu(null);
    setCreateMenu(menuPosition(event.currentTarget, 228, 132));
  }

  function toggleGroupMenu(groupId: string, event: ReactMouseEvent<HTMLButtonElement>) {
    if (groupMenu?.groupId === groupId) {
      setGroupMenu(null);
      return;
    }
    setCreateMenu(null);
    setGroupMenu({ groupId, ...menuPosition(event.currentTarget, 176, 96) });
  }

  function renderTeamList(list: TodoList) {
    const active = !searching && viewId === `list:${list.id}`;
    const count = counts.byList[list.id] ?? 0;
    const team = list.team;
    return (
      <button
        key={list.id}
        type="button"
        className={navClass(active)}
        onClick={() => onSelectView(`list:${list.id}`)}
        aria-current={active ? "page" : undefined}
        title={team ? `Git：${team.remoteUrl} · ${team.branch}` : undefined}
      >
        <span className="nav-item__list-icon" style={{ color: list.color }}>
          <GitBranchIcon size={18} />
        </span>
        <span className="nav-item__label">{list.name}</span>
        {count > 0 && <span className="nav-item__count">{count}</span>}
      </button>
    );
  }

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
          {personalLists.map((list) => {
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

        <div className="sidebar__section-header">
          <span>团队</span>
          <button
            type="button"
            className={`icon-button icon-button--small${createMenu ? " icon-button--active" : ""}`}
            data-team-menu-trigger="create"
            onClick={toggleCreateMenu}
            aria-label="新建团队清单或分组"
            title="新建团队清单或分组"
            aria-haspopup="menu"
            aria-expanded={createMenu !== null}
          >
            <PlusIcon size={16} />
          </button>
        </div>

        {teamGroups.length === 0 && teamLists.length === 0 ? (
          <button type="button" className="sidebar__team-empty" onClick={onNewTeam}>
            <GitBranchIcon size={15} />
            <span>通过 Git 创建团队清单</span>
          </button>
        ) : (
          <>
            {teamGroups.map((group) => {
              const listsInGroup = teamLists.filter((list) => list.team?.groupId === group.id);
              const collapsed = collapsedGroups.has(group.id);
              const taskCount = listsInGroup.reduce(
                (total, list) => total + (counts.byList[list.id] ?? 0),
                0,
              );
              return (
                <div key={group.id} className="team-group">
                  <div className="team-group__header">
                    <button
                      type="button"
                      className="team-group__toggle"
                      onClick={() =>
                        setCollapsedGroups((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                      aria-expanded={!collapsed}
                      title={collapsed ? `展开分组 ${group.name}` : `收起分组 ${group.name}`}
                    >
                      <span className="team-group__chevron" aria-hidden="true">
                        {collapsed ? (
                          <ChevronRightIcon size={14} />
                        ) : (
                          <ChevronDownIcon size={14} />
                        )}
                      </span>
                      <FolderIcon size={16} className="team-group__icon" />
                      <span className="team-group__name">{group.name}</span>
                      {taskCount > 0 && <span className="team-group__count">{taskCount}</span>}
                    </button>
                    <div className="team-group__actions">
                      <button
                        type="button"
                        className="icon-button icon-button--small"
                        onClick={() => onNewTeamInGroup(group.id)}
                        aria-label={`在“${group.name}”分组中创建团队清单`}
                        title="在此分组中创建团队清单"
                      >
                        <PlusIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className={`icon-button icon-button--small${
                          groupMenu?.groupId === group.id ? " icon-button--active" : ""
                        }`}
                        data-team-menu-trigger="group"
                        onClick={(event) => toggleGroupMenu(group.id, event)}
                        aria-label={`${group.name} 分组操作`}
                        title="分组操作"
                        aria-haspopup="menu"
                        aria-expanded={groupMenu?.groupId === group.id}
                      >
                        <MoreIcon size={15} />
                      </button>
                    </div>
                  </div>
                  {!collapsed &&
                    (listsInGroup.length > 0 ? (
                      <nav
                        className="sidebar__nav sidebar__nav--nested"
                        aria-label={`${group.name} 分组任务清单`}
                      >
                        {listsInGroup.map((list) => renderTeamList(list))}
                      </nav>
                    ) : (
                      <button
                        type="button"
                        className="team-group__empty"
                        onClick={() => onNewTeamInGroup(group.id)}
                      >
                        <PlusIcon size={13} />
                        <span>在此分组中添加清单</span>
                      </button>
                    ))}
                </div>
              );
            })}
            {ungroupedTeamLists.length > 0 && (
              <>
                {teamGroups.length > 0 && (
                  <div className="team-group__ungrouped-label">未分组</div>
                )}
                <nav className="sidebar__nav" aria-label="团队任务清单">
                  {ungroupedTeamLists.map((list) => renderTeamList(list))}
                </nav>
              </>
            )}
          </>
        )}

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

      {createMenu && (
        <div
          ref={menuRef}
          className="sidebar-create-menu"
          role="menu"
          aria-label="新建团队项目"
          style={{ top: createMenu.y, left: createMenu.x }}
        >
          <button
            type="button"
            role="menuitem"
            className="sidebar-create-menu__item"
            onClick={() => {
              setCreateMenu(null);
              onNewTeam();
            }}
          >
            <span className="sidebar-create-menu__icon" aria-hidden="true">
              <GitBranchIcon size={16} />
            </span>
            <span className="sidebar-create-menu__text">
              <span className="sidebar-create-menu__label">创建团队清单</span>
              <span className="sidebar-create-menu__hint">通过 Git 仓库同步任务</span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="sidebar-create-menu__item"
            onClick={() => {
              setCreateMenu(null);
              onNewTeamGroup();
            }}
          >
            <span className="sidebar-create-menu__icon" aria-hidden="true">
              <FolderIcon size={16} />
            </span>
            <span className="sidebar-create-menu__text">
              <span className="sidebar-create-menu__label">创建分组</span>
              <span className="sidebar-create-menu__hint">归类多个团队清单</span>
            </span>
          </button>
        </div>
      )}

      {groupMenu &&
        (() => {
          const group = teamGroups.find((item) => item.id === groupMenu.groupId);
          if (!group) return null;
          return (
            <div
              ref={menuRef}
              className="sidebar-create-menu sidebar-create-menu--group"
              role="menu"
              aria-label={`${group.name} 分组操作`}
              style={{ top: groupMenu.y, left: groupMenu.x }}
            >
              <button
                type="button"
                role="menuitem"
                className="sidebar-create-menu__item"
                onClick={() => {
                  setGroupMenu(null);
                  onRenameTeamGroup(group);
                }}
              >
                <span className="sidebar-create-menu__icon" aria-hidden="true">
                  <EditIcon size={16} />
                </span>
                <span className="sidebar-create-menu__text">
                  <span className="sidebar-create-menu__label">重命名分组</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="sidebar-create-menu__item sidebar-create-menu__item--danger"
                onClick={() => {
                  setGroupMenu(null);
                  onDeleteTeamGroup(group);
                }}
              >
                <span className="sidebar-create-menu__icon" aria-hidden="true">
                  <TrashIcon size={16} />
                </span>
                <span className="sidebar-create-menu__text">
                  <span className="sidebar-create-menu__label">删除分组</span>
                </span>
              </button>
            </div>
          );
        })()}
    </>
  );
}
