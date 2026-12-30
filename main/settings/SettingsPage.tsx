import { composing } from "../../shared/keyboardScope";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CIEL_TABS, altWheelPatch, type CielSettings, type CielTab } from "./schema";
import { loadCielSettings, updateCielSettings, useCielSettings } from "./store";
import { useAppLanguage } from "../../app/i18n";
import { settingsTabText, translateSettings, type SettingsTextKey, type SettingsTextParams } from "./i18n";
import { SettingsQueryContext } from "./controls";
import GeneralSection from "./GeneralSection";
import GraphicsSection from "./GraphicsSection";
import EditorSection from "./EditorSection";
import ShortcutsSection from "./ShortcutsSection";
import AudioSection from "./AudioSection";
import "./settings.css";

export type SettingsPageProps = { onBack: () => void; backLabel?: string; /** 嵌在编辑器工作区里：不画自己的环境背景，直接用编辑器当前的封面/壁纸。 */ embedded?: boolean };

type PageTab = CielTab | "debug";
const tabs: readonly PageTab[] = import.meta.env.DEV ? [...CIEL_TABS, "debug"] : CIEL_TABS;
const DebugSection = import.meta.env.DEV ? lazy(() => import("./DebugSection")) : null;

function TabIcon({ tab }: { tab: PageTab }) {
  const common = {
    viewBox: "0 0 16 16",
    className: "cs-tab-icon",
    "aria-hidden": true,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  if (tab === "debug") {
    return <svg {...common}><rect x="1" y="2" width="14" height="12" rx="2" /><path d="m4 6 2 2-2 2m4 0h4" /></svg>;
  }
  if (tab === "general") {
    return (
      <svg {...common}>
        <path d="M2.5 4.5h11M2.5 11.5h11" />
        <circle cx="6" cy="4.5" r="1.6" fill="var(--cs-icon-hole, #11141c)" />
        <circle cx="10" cy="11.5" r="1.6" fill="var(--cs-icon-hole, #11141c)" />
      </svg>
    );
  }
  if (tab === "graphics") {
    return (
      <svg {...common}>
        <rect x="2.3" y="3.2" width="11.4" height="9.6" rx="2" />
        <circle cx="6" cy="6.6" r="1.1" />
        <path d="M3.4 11.4l3-2.4 2.3 1.9 2-1.5 2 1.6" />
      </svg>
    );
  }
  if (tab === "editor") {
    return (
      <svg {...common}>
        <path d="M10.9 2.8l2.3 2.3-6.9 6.9-3 .7.7-3z" />
        <path d="M9.4 4.3l2.3 2.3M2.5 14h11" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M2.4 6.2h2.4L7.9 3.7v8.6L4.8 9.8H2.4z" />
      <path d="M10.3 6.1a2.8 2.8 0 010 3.8M12.1 4.3a5.3 5.3 0 010 7.4" />
    </svg>
  );
}

/**
 * Ciel 的设置内容区：顶部返回条、左侧分类导航、右侧卡片式设置项。
 * 状态来自 ./store，所有改动即时写入 localStorage 并应用（音量、主题变量、长按时长等）。
 */
export default function SettingsPage({ onBack, backLabel, embedded = false }: SettingsPageProps) {
  const settings = useCielSettings();
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  const [tab, setTab] = useState<PageTab>("general");
  const [query, setQuery] = useState("");
  /** G11：设置页级忙状态（由 GeneralSection 的存储/备份/背景图操作上报）：期间禁止返回、切页签与 Esc 退出。 */
  const [pageBusy, setPageBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searching = query.trim() !== "";

  const update = useCallback((patch: Partial<CielSettings>) => {
    updateCielSettings(patch);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || composing(event) || pageBusy) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        if (document.querySelector('[role="dialog"][aria-modal="true"],[role="menu"],[role="listbox"][style*="position: fixed"]')) return;
        event.preventDefault();
        if (event.repeat) return;
        const input = searchRef.current;
        if (query !== "" || (input !== null && document.activeElement === input)) {
          event.preventDefault();
          setQuery("");
          input?.blur();
        } else onBack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query, onBack, pageBusy]);

  // Alt + 滚轮：按通用里选定的目标增减数值。编辑器视图里的时间轴缩放不在这里落盘。
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.altKey || event.deltaY === 0) return;
      const current = loadCielSettings();
      if (current.altWheelAction === "timelineZoom") return;
      const patch = altWheelPatch(current, event.deltaY);
      if (Object.keys(patch).length === 0) return;
      event.preventDefault();
      updateCielSettings(patch);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = rootRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
    node.style.setProperty("--cs-px", x.toFixed(3));
    node.style.setProperty("--cs-py", y.toFixed(3));
  };

  const handlePointerLeave = () => {
    const node = rootRef.current;
    if (!node) return;
    node.style.setProperty("--cs-px", "0");
    node.style.setProperty("--cs-py", "0");
  };

  const pickTab = (next: PageTab) => {
    if (pageBusy) return;
    setTab(next);
    setQuery("");
    contentRef.current?.scrollTo({ top: 0 });
    if (searchRef.current !== null && document.activeElement === searchRef.current) searchRef.current.blur();
  };

  const groups = useMemo(() => {
    const visible = searching ? tabs : [tab];
    return visible.map((id) => ({ id, text: settingsTabText(lang, id) }));
  }, [searching, tab, lang]);

  const activeText = settingsTabText(lang, tab);

  return (
    <SettingsQueryContext.Provider value={query}>
      <div
        ref={rootRef}
        className={embedded ? "cs-root cs-embedded" : "cs-root"}
        data-performance={settings.performanceMode ? "on" : "off"}
        data-searching={searching ? "true" : undefined}
        aria-busy={pageBusy}
        data-page-busy={pageBusy ? "true" : undefined}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <div className="cs-ambient" aria-hidden="true">
          <div className="cs-ambient-photo" />
          <div className="cs-ambient-glow" />
          <div className="cs-ambient-veil" />
        </div>

        <div className="cs-shell">
          <header className="cs-topbar">
            <button type="button" className="cs-back" disabled={pageBusy} onClick={onBack} title={backLabel ?? ts("page.back")} aria-label={backLabel ?? ts("page.back")}>
              <span className="cs-back-arrow" aria-hidden="true">←</span>
              <span>{backLabel ?? ts("page.back")}</span>
            </button>
            <div className="cs-heading">
              <h1 className="cs-title">{ts("page.title")}</h1>
              <span className="cs-crumb">{searching ? ts("page.searchAll") : activeText.label}</span>
            </div>
            <div className="cs-topbar-spacer" />
            <div className={"cs-search" + (query !== "" ? " has-value" : "")}>
              <svg className="cs-search-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <circle cx="7" cy="7" r="4.3" />
                <path d="M10.3 10.3l3.1 3.1" />
              </svg>
              <input
                ref={searchRef}
                className="cs-search-input"
                type="search"
                value={query}
                placeholder={ts("page.searchPlaceholder")}
                aria-label={ts("page.searchAria")}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !event.nativeEvent.isComposing && query !== "") {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery("");
                  }
                }}
              />
              {query !== "" ? (
                <button type="button" className="cs-search-clear" aria-label={ts("page.clearSearch")} title={ts("page.clearSearch")} onClick={() => { setQuery(""); searchRef.current?.focus(); }}>
                  ✕
                </button>
              ) : (
                <kbd className="cs-search-hint">Ctrl F</kbd>
              )}
            </div>
          </header>

          <div className="cs-body">
            <nav className="cs-nav" role="tablist" aria-label={ts("page.navAria")} aria-orientation="vertical">
              {tabs.map((id) => {
                const active = !searching && id === tab;
                return (
                  <button
                    key={id}
                    id={"cs-tab-" + id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls={"cs-panel-" + id}
                    tabIndex={active || (searching && id === tab) ? 0 : -1}
                    className={"cs-nav-item" + (active ? " is-on" : "")}
                    disabled={pageBusy}
                    onClick={() => pickTab(id)}
                  >
                    <TabIcon tab={id} />
                    <span className="cs-nav-label">{settingsTabText(lang, id).label}</span>
                  </button>
                );
              })}
              <div className="cs-nav-foot" aria-hidden="true">
                <span className="cs-nav-dot" />
                {ts("page.navFoot")}
              </div>
            </nav>

            <div ref={contentRef} className="cs-content" role="tabpanel" id={"cs-panel-" + tab} aria-labelledby={searching ? undefined : "cs-tab-" + tab}>
              <div className="cs-column">
                {!searching ? (
                  <header className="cs-cat-head">
                    <h2 className="cs-cat-title">{activeText.label}</h2>
                    <p className="cs-cat-blurb">{activeText.blurb}</p>
                  </header>
                ) : (
                  <header className="cs-cat-head cs-cat-head-search">
                    <h2 className="cs-cat-title">{ts("page.resultsTitle")}</h2>
                    <p className="cs-cat-blurb">{ts("page.resultsBlurb", { query: query.trim() })}</p>
                  </header>
                )}

                {groups.map(({ id, text }) => (
                  <div key={id} className="cs-group" data-category={id}>
                    {searching ? <div className="cs-search-cat">{text.label}</div> : null}
                    {id === "general" && <GeneralSection settings={settings} update={update} embedded={embedded} onBusyChange={setPageBusy} />}
                    {id === "graphics" && <GraphicsSection settings={settings} update={update} />}
                    {id === "editor" && (
                      <>
                        <EditorSection settings={settings} update={update} />
                        <ShortcutsSection settings={settings} update={update} />
                      </>
                    )}
                    {id === "audio" && <AudioSection settings={settings} update={update} />}
                    {id === "debug" && DebugSection && <Suspense fallback={null}><DebugSection /></Suspense>}
                  </div>
                ))}

                {searching ? (
                  <div className="cs-empty">
                    <div className="cs-empty-mark" aria-hidden="true">⌕</div>
                    <p className="cs-empty-title">{ts("page.emptyTitle", { query: query.trim() })}</p>
                    <p className="cs-empty-hint">{ts("page.emptyHint")}</p>
                  </div>
                ) : null}

              </div>
            </div>
          </div>
        </div>
      </div>
    </SettingsQueryContext.Provider>
  );
}
