/** 编辑器右侧的 setup rail：收起时是 52px 宽的四图标竖条（滑块 / 书签 / 时钟 / SV 曲线），展开为 23.5rem 面板，
 *  含谱面设置 / 书签 / 版本 / SV 四个标签页。挂在舞台右上方，展开状态由 useSetupRailOpen 在 localStorage 里记住。 */
import { useState, type ReactNode } from "react";
import { useSetupRailOpen } from "../hooks/useSetupRail";
import { useT } from "../state/index";

export type SetupRailTab = "settings" | "bookmarks" | "versions" | "sv";

export function SetupRail({ settings, bookmarks, versions, sv }: {
  settings: ReactNode;
  bookmarks: ReactNode;
  versions: ReactNode;
  sv: ReactNode;
}) {
  const t = useT();
  const [railOpen, setRailOpen] = useSetupRailOpen();
  const [railTab, setRailTab] = useState<SetupRailTab>("settings");
  const closeSetup = () => setRailOpen(false);
  return (
    <div id="map-settings-host" className="absolute right-0 top-0 z-50 flex h-full">
      <aside className={`app-card-rail relative z-20 flex h-full shrink-0 flex-col overflow-hidden transition-[width] duration-200 ease-[var(--ce-ease-standard)] ${railOpen ? "w-[23.5rem]" : "w-[52px]"}`}>
        {railOpen ? (<>
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.07] pl-4 pr-2">
            <div className="flex items-center gap-1">
              {(["settings", "bookmarks", "versions", "sv"] as const).map((id) => (
                <button key={id} type="button" onClick={() => setRailTab(id)} className={`relative px-2 py-1 text-[12px] transition-colors ${railTab === id ? "font-medium text-slate-50" : "text-slate-400 hover:text-slate-200"}`}>
                  <span className="flex items-center gap-1.5">
                    {id === "settings" ? (
                      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h7M14 6h3M3 14h2M9 14h8" /><circle cx="12" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></svg>
                    ) : id === "bookmarks" ? (
                      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M5 3.5h10v13l-5-3.2-5 3.2z" /></svg>
                    ) : id === "versions" ? (
                      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="10" cy="10" r="7" /><path d="M10 6v4.5l3 1.8" /></svg>
                    ) : (
                      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 14c2.3-7 4.6 4 6.9-3s4.6-1.5 8.1-5" /></svg>
                    )}
                    {t("rail." + id)}
                  </span>
                  <span aria-hidden className={`pointer-events-none absolute inset-x-2 bottom-0 h-[2px] rounded-t-sm ${railTab === id ? "bg-white" : "bg-transparent"}`} />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={closeSetup}
              aria-label={t("mapSettings.collapse")}
              title={t("mapSettings.collapse")}
              className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.08] hover:text-slate-100"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.5 4.5 13 10l-5.5 5.5" />
              </svg>
            </button>
          </div>
          {railTab === "settings" && settings}
          {railTab === "bookmarks" && (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {bookmarks}
            </div>
          )}
          {railTab === "versions" && (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {versions}
            </div>
          )}
          {railTab === "sv" && (
            <div className="min-h-0 flex-1 overflow-hidden">
              {sv}
            </div>
          )}
        </>) : (
          <div className="flex h-full w-full flex-col items-center gap-2 py-3">
            <button type="button" onClick={() => { setRailTab("settings"); setRailOpen(true); }} aria-label={t("rail.settings")} title={t("rail.settings")} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.08] hover:text-slate-100">
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h7M14 6h3M3 14h2M9 14h8" /><circle cx="12" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></svg>
            </button>
            <button type="button" onClick={() => { setRailTab("bookmarks"); setRailOpen(true); }} aria-label={t("rail.bookmarks")} title={t("rail.bookmarks")} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.08] hover:text-slate-100">
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M5 3.5h10v13l-5-3.2-5 3.2z" /></svg>
            </button>
            <button type="button" onClick={() => { setRailTab("versions"); setRailOpen(true); }} aria-label={t("rail.versions")} title={t("rail.versions")} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.08] hover:text-slate-100">
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="10" cy="10" r="7" /><path d="M10 6v4.5l3 1.8" /></svg>
            </button>
            <button type="button" onClick={() => { setRailTab("sv"); setRailOpen(true); }} aria-label={t("rail.sv")} title={t("rail.sv")} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-white/[0.08] hover:text-slate-100">
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 14c2.3-7 4.6 4 6.9-3s4.6-1.5 8.1-5" /></svg>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
