/** 编辑器左侧栏：返回曲库、难度列表的标题与折叠、Rate / Note Tools 入口、底部检查与设置，整栏可收成 52px 窄条。
 *  只保留编辑器需要的部分，尺寸与交互节奏沿用既有设计。 */
import type { ReactNode } from "react";
import { useT } from "../state/index";

export type SidebarEditorData = {
  /** Difficulty list only (embedded DifficultySidebar). */
  tree: ReactNode;
  /** Whether the difficulty list is open. */
  panelOpen: boolean;
  onAdd: () => void;
  /** 只读预览下不提供「添加难度」，按钮保留她的禁用态样式。 */
  addDisabled?: boolean;
  onTogglePanel: () => void;
  /** The Rate tool: row state plus its expansion. */
  rateOpen: boolean;
  onToggleRate: () => void;
  ratePanel: ReactNode;
  /** Runs the existing AiMod check and jump flow. */
  onAiMod: () => void;
  /** Number of difficulties, for the list header. */
  count: number;
  /** Note Tools row + inline host (旧 state/noteToolsPanel 的非模态 store 收进 props). */
  noteToolsOpen: boolean;
  onToggleNoteTools: () => void;
  noteToolsPanel?: ReactNode;
  /** 「配置预设工具」开关：提供时在侧栏显示预设入口。 */
  onPresets?: () => void;
  /** 内部用：是否显示 Note Tools 入口（默认显示）。 */
  patternTools?: boolean;
};

export type AppSidebarProps = {
  /** Folded to the 52px icon strip. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** The existing way home: asks, saves, and reloads into the library. */
  onBackToLibrary: () => void;
  onSettings: () => void;
  /** Settings takes the workspace slot right now, so the rail marks it. */
  settingsOpen?: boolean;
  /** The editor's data, injected by EditorShell. */
  editor: SidebarEditorData;
  /** 侧栏顶端的小字标识，品牌只写 Ciel。 */
  wordmark?: string;
};

export function AppSidebar({
  collapsed: railCollapsed,
  onToggleCollapsed,
  onBackToLibrary,
  onSettings,
  settingsOpen = false,
  editor,
  wordmark = "Ciel",
}: AppSidebarProps) {
  const t = useT();
  const editorSlot = editor;
  const patternToolsOn = editorSlot.patternTools !== false;
  const toolsOpen = patternToolsOn && editorSlot.noteToolsOpen;
  const inlineTools = patternToolsOn && toolsOpen && !!editorSlot.noteToolsPanel;
  const collapsed = railCollapsed && !inlineTools;
  const showWordmark = !collapsed;

  return (
    <nav
      aria-label={t("nav.main")}
      className={[
        "app-card-rail relative flex h-full shrink-0 flex-col px-2 py-3",
        "transition-[width] duration-200 ease-[var(--ce-ease-standard)]",
        collapsed ? "w-[52px]" : "w-64",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!collapsed}
        aria-label={collapsed ? t("rail.expand") : t("rail.collapse")}
        title={collapsed ? t("rail.expand") : t("rail.collapse")}
        className="absolute right-[-10px] top-1/2 z-20 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full border border-white/[0.1] bg-ink-700 text-slate-400 shadow-[var(--ce-shadow-float)] transition-colors duration-[var(--ce-motion-quick)] hover:bg-ink-600 hover:text-slate-100"
      >
        <svg
          viewBox="0 0 20 20"
          className={`h-3 w-3 transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 5 7 10l5 5" />
        </svg>
      </button>

      {showWordmark && (
        <div className="px-2.5 pb-3 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">
          {wordmark}
        </div>
      )}

      <div className="flex shrink-0 flex-col gap-0.5">
        <Row
          label={t("palette.openLibrary")}
          collapsed={collapsed}
          onClick={() => onBackToLibrary?.()}
          icon={<BackIcon />}
        />
      </div>

      <div className="mt-1 flex min-h-0 flex-1 flex-col gap-0.5 border-t border-white/[0.06] pt-1">
        {collapsed ? (
          <div className="shrink-0">
            <Row
              label={t("diffSidebar.title")}
              collapsed
              onClick={() => {
                if (!editorSlot.panelOpen) editorSlot.onTogglePanel();
                onToggleCollapsed();
              }}
              icon={<ListIcon />}
            />
          </div>
        ) : (
          <div className="shrink-0 px-1.5">
            <DifficultyHeader
              label={t("diffSidebar.title")}
              count={editorSlot.count}
              open={editorSlot.panelOpen}
              onAdd={editorSlot.onAdd}
              addDisabled={editorSlot.addDisabled}
              onToggleOpen={editorSlot.onTogglePanel}
            />
          </div>
        )}

        <div
          data-sidebar-scroll=""
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden"
        >
          {!collapsed && editorSlot.panelOpen ? editorSlot.tree : null}

          <div className={collapsed ? "shrink-0" : "shrink-0 px-1.5"}>
            {!collapsed && editorSlot.panelOpen && (
              <div className="mb-1.5 mt-1 border-t border-white/[0.07]" />
            )}
            <Row
              label={t("nav.rate")}
              collapsed={collapsed}
              expanded={collapsed ? undefined : editorSlot.rateOpen}
              onClick={() => {
                if (collapsed) onToggleCollapsed();
                editorSlot.onToggleRate();
              }}
              icon={<RateIcon />}
            />
            {!collapsed && editorSlot.ratePanel}
            {editorSlot.onPresets && (
              <Row
                label={t("nav.presets")}
                collapsed={collapsed}
                onClick={editorSlot.onPresets}
                icon={<PresetIcon />}
              />
            )}
            {patternToolsOn && (
              <>
                <Row
                  label={t("editor.noteTools")}
                  collapsed={collapsed}
                  onClick={editorSlot.onToggleNoteTools}
                  expanded={collapsed ? undefined : toolsOpen}
                  controls="note-tools-panel"
                  icon={<NoteToolsIcon />}
                />
                {inlineTools && (
                  <div data-note-tools-host="sidebar">{editorSlot.noteToolsPanel}</div>
                )}
              </>
            )}
          </div>
        </div>

        <div
          className={[
            "flex shrink-0 flex-col gap-0.5 border-t border-white/[0.06] pt-1",
            collapsed ? "" : "px-1.5",
          ].join(" ")}
        >
          <Row
            label={t("nav.mapCheck")}
            collapsed={collapsed}
            onClick={editorSlot.onAiMod}
            icon={<CheckIcon />}
          />
        </div>
      </div>

      <div className="mt-1 flex shrink-0 flex-col gap-0.5 border-t border-white/[0.06] pt-1">
        <Row
          label={t("nav.settings")}
          collapsed={collapsed}
          active={settingsOpen}
          onClick={onSettings}
          icon={<SettingsIcon />}
        />
      </div>
    </nav>
  );
}

/** The difficulty list header: fold the list, or add a difficulty. */
function DifficultyHeader({
  label,
  count,
  open,
  onAdd,
  addDisabled = false,
  onToggleOpen,
}: {
  label: string;
  count: number;
  open: boolean;
  onAdd: () => void;
  addDisabled?: boolean;
  onToggleOpen: () => void;
}) {
  const t = useT();
  return (
    <div className="relative flex h-8 w-full shrink-0 items-center rounded-md text-[12.5px] text-slate-400 transition-colors duration-[var(--ce-motion-quick)] hover:text-slate-200">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        title={label}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
      >
        <span aria-hidden="true" className="shrink-0 text-slate-500">
          <ListIcon />
        </span>
        <span className="truncate">{label}</span>
        <span className="shrink-0 text-2xs tabular-nums text-slate-600">{count}</span>
      </button>
      <button
        type="button"
        onClick={onAdd}
        disabled={addDisabled}
        title={t("diffSidebar.addDifficulty")}
        aria-label={t("diffSidebar.addDifficulty")}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.07] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
          <path d="M8 3v10M3 8h10" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-label={open ? t("diffSidebar.collapse") : t("diffSidebar.expand")}
        title={open ? t("diffSidebar.collapse") : t("diffSidebar.expand")}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.07] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
      >
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          className={`h-3 w-3 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m8 5 5 5-5 5" />
        </svg>
      </button>
    </div>
  );
}

function Row({
  label,
  icon,
  active = false,
  disabled = false,
  collapsed = false,
  expanded,
  controls,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active?: boolean;
  disabled?: boolean;
  collapsed?: boolean;
  /** Opens a group below the row; undefined keeps the row a plain button. */
  expanded?: boolean;
  controls?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      aria-expanded={expanded}
      aria-controls={controls}
      className={[
        "relative flex h-8 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-[12.5px]",
        "transition-colors duration-[var(--ce-motion-quick)]",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25",
        collapsed ? "justify-center px-0" : "",
        active || expanded
          ? "bg-white/[0.08] font-medium text-slate-100"
          : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200",
        disabled ? "cursor-not-allowed opacity-40 hover:bg-transparent hover:text-slate-400" : "",
      ].join(" ")}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-r-full bg-accent"
        />
      )}
      <span aria-hidden="true" className={active ? "shrink-0 text-slate-100" : "shrink-0 text-slate-500"}>
        {icon}
      </span>
      {collapsed ? null : <span className="truncate">{label}</span>}
      {collapsed === false && expanded !== undefined && (
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          className={`ml-auto h-3 w-3 shrink-0 text-slate-500 transition-transform duration-150 ${expanded ? "rotate-90" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m8 5 5 5-5 5" />
        </svg>
      )}
    </button>
  );
}

function iconClass(children: ReactNode) {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function BackIcon() {
  return iconClass(
    <>
      <path d="M9.5 4.5 4.5 10l5 5.5" />
      <path d="M4.5 10h11" />
    </>,
  );
}

function ListIcon() {
  return iconClass(
    <>
      <path d="M4 5.5h12M4 10h12M4 14.5h12" />
    </>,
  );
}

function RateIcon() {
  return iconClass(
    <>
      <path d="M4.5 15.5a8 8 0 1 1 11 0" />
      <path d="M10 10.5 13.5 7" />
      <circle cx="10" cy="10.5" r="1" />
    </>,
  );
}

function PresetIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.2" y="2.2" width="4.2" height="4.2" rx="1" />
      <rect x="9.6" y="2.2" width="4.2" height="4.2" rx="1" />
      <rect x="2.2" y="9.6" width="4.2" height="4.2" rx="1" />
      <rect x="9.6" y="9.6" width="4.2" height="4.2" rx="1" />
    </svg>
  );
}

function NoteToolsIcon() {
  return iconClass(
    <>
      <path d="M3 6h14v11H3zM7 6V3h6v3M3 10h14M10 10v2" />
    </>,
  );
}

function CheckIcon() {
  return iconClass(
    <>
      <path d="M4 10.5 8.5 15 16 6" />
    </>,
  );
}

function SettingsIcon() {
  return iconClass(
    <>
      <path d="M4 6.5h5M12.5 6.5H16" />
      <circle cx="10.8" cy="6.5" r="1.8" />
      <path d="M4 13.5h3.5M9.5 13.5H16" />
      <circle cx="7.6" cy="13.5" r="1.8" />
    </>,
  );
}