import type { ReactNode } from "react";
import { translateApp, useAppLanguage } from "../../app/i18n";

function SideGroup({ label, children }: { label: string; children: ReactNode }) {
  return <div className="cm-side-group"><div className="cm-group-label">{label}</div>{children}</div>;
}

export function SideNav({ allActive, likedActive, projectsActive, favCount, setCount, onAll, onLiked, onProjects, onSettings }: {
  allActive: boolean; likedActive: boolean; projectsActive: boolean; favCount: number; setCount: number;
  onAll: () => void; onLiked: () => void; onProjects: () => void; onSettings: () => void;
}) {
  const lang = useAppLanguage();
  const tr = (key: Parameters<typeof translateApp>[1]) => translateApp(lang, key);
  return (
        <aside className="cm-side">
        <div className="cm-side-group">
          <div className="cm-group-label">{tr("nav.library")}</div>
          <button className={allActive ? "cm-nav on" : "cm-nav"} onClick={onAll}><span>▦</span>{tr("nav.allSongs")}<span className="cm-count">{setCount}</span></button>
          <button className={likedActive ? "cm-nav on" : "cm-nav"} onClick={onLiked}><span>♡</span>{tr("nav.liked")}<span className="cm-count">{favCount}</span></button>
          <button className={projectsActive ? "cm-nav on" : "cm-nav"} onClick={onProjects}><span>＋</span>{tr("nav.projects")}</button>
        </div>
        <div className="cm-side-foot">
          <button className="cm-nav" onClick={onSettings}><span>⚙</span>{tr("nav.settings")}</button>
        </div>
      </aside>
  );
}
