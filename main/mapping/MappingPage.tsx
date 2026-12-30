import { useState } from "react";
import type { SongSet } from "../../app/contracts/model";
import { translateApp, useAppLanguage, type AppMessageKey } from "../../app/i18n";
import { MergePackPanel, type MergedPackInput } from "./MergePackPanel";
import { MarathonPanel, type MarathonEntry, type MarathonMeta } from "./MarathonPanel";
import "./mergePack.css";

type Section = "new" | "merge" | "convert" | "marathon";
const SECTIONS: Section[] = ["new", "merge", "convert", "marathon"];

/** Projects hub: creation, merging, conversion and marathon workflows live here. */
export default function MappingPage({ onCreateProject, sets = [], onCreateMergedPack, onConcatMarathon, onImportFormat }: { onCreateProject?: () => void; sets?: readonly SongSet[]; onCreateMergedPack?: (pack: MergedPackInput) => boolean | void | Promise<boolean | void>; onConcatMarathon?: (entries: MarathonEntry[], gapMs: number, meta: MarathonMeta, signal?: AbortSignal) => void | Promise<void>; onImportFormat?: (file: File) => void | Promise<void> }) {
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(lang, key, params);
  const [section, setSection] = useState<Section>("new");
  const [pickA, setPickA] = useState(0);
  const [pickB, setPickB] = useState(1);
  const [gapSec, setGapSec] = useState(1.5);
  const [pickC, setPickC] = useState(-1);
  const [marathonList, setMarathonList] = useState<number[]>([]);
  const [marathonPick, setMarathonPick] = useState(0);
  const cardTitle = (id: Section) => tr(("mapping.cards." + id + ".title") as AppMessageKey);
  const cardDesc = (id: Section) => tr(("mapping.cards." + id + ".desc") as AppMessageKey);
  const optionLabel = (s: SongSet) => tr("mapping.option", { title: s.title, count: s.diffs.length });
  const isMergeLike: boolean = section === "merge" || section === "marathon";
  const marathonMode: boolean = section === "marathon";
  return (
    <div className="cm-mapping">
      <div className="cm-head"><h1>{tr("mapping.title")}</h1><span className="cm-path">Mapping</span></div>
      <nav className="cm-tabs" aria-label={tr("mapping.navAria")}>
        {SECTIONS.map((id) => (
          <button key={id} className={section === id ? "cm-tab on" : "cm-tab"} onClick={() => setSection(id)}>{cardTitle(id)}</button>
        ))}
      </nav>
      <div className="cm-mapping-body">
        <section className="cm-map-card">
          <h2>{cardTitle(section)}</h2>
          <p>{cardDesc(section)}</p>
          {section === "convert" ? (
            <div className="cmp-panel" style={{ maxWidth: 520 }}>
              <label className="cmp-file-btn">
                <span>{tr("mapping.importPick")}</span>
                <input type="file" accept=".osz,.sm,.mcz,.qp,.zip" className="cmp-file-input" onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ""; if (f && onImportFormat) void onImportFormat(f); }} />
              </label>
              <p className="cmp-empty">{tr("mapping.importFormats")}</p>
            </div>
          ) : section === "new" && onCreateProject ? (
            <button className="cm-map-action" onClick={onCreateProject}>{tr("mapping.newBlank")}</button>
          ) : section === "merge" ? (
            <MergePackPanel sets={sets} onCreate={onCreateMergedPack} />
          ) : section === "marathon" && onConcatMarathon ? (
            <MarathonPanel sets={sets} onCreate={(entries, gapMs, meta, signal) => onConcatMarathon?.(entries, gapMs, meta, signal)} />
          ) : (
            <button className="cm-map-action" disabled title={tr("mapping.comingSoon")}>{tr("mapping.comingSoon")}</button>
          )}
        </section>
      </div>
    </div>
  );
}