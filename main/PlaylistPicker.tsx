import { useEffect, useRef, useState } from "react";
import type { Playlist } from "./playlists";
import { translateApp, useAppLanguage } from "../app/i18n";

export type PickerAnchor = { left: number; top: number };

/** “加入歌单”小弹层：列出已有歌单（点按切换加入/移出）+ 新建歌单并加入。 */
export function PlaylistPicker({ folder, title, anchor, playlists, onToggle, onCreate, onClose }: {
  folder: string;
  title: string;
  anchor: PickerAnchor;
  playlists: readonly Playlist[];
  /** 点歌单：已在其中则移出，否则加入。 */
  onToggle: (playlistId: string) => void;
  /** 新建歌单并把当前曲目加入其中。 */
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const lang = useAppLanguage();
  const tr = (key: Parameters<typeof translateApp>[1], params?: Record<string, string | number>) => translateApp(lang, key, params);
  const [name, setName] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || typeof target.closest !== "function") return;
      if (rootRef.current && rootRef.current.contains(target)) return;
      // 触发按钮自己负责开关，不在这里关闭（否则 click 会立刻重新打开）。
      if (target.closest("[data-ciel-picker-trigger]")) return;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); }
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const trimmed = name.trim();
  const submit = () => {
    if (!trimmed) return;
    onCreate(trimmed);
    setName("");
    inputRef.current?.focus();
  };
  return (
    <div ref={rootRef} className="cm-picker" role="dialog" aria-label={tr("picker.title")} data-ciel-picker style={{ left: anchor.left, top: anchor.top }}>
      <div className="cm-picker-head">
        <b>{tr("picker.title")}</b>
        <button type="button" className="cm-picker-close" aria-label={tr("picker.close")} onClick={() => closeRef.current()}>✕</button>
      </div>
      <div className="cm-picker-sub" title={title}>{title}</div>
      <div className="cm-picker-list">
        {playlists.length === 0 ? (
          <div className="cm-picker-empty">{tr("picker.empty")}</div>
        ) : playlists.map((pl) => {
          const on = pl.folders.includes(folder);
          return (
            <button key={pl.id} type="button" className={on ? "cm-picker-item on" : "cm-picker-item"} aria-pressed={on} onClick={() => onToggle(pl.id)} title={on ? tr("picker.removeHint") : tr("picker.addHint")}>
              <span className="cm-picker-check" aria-hidden="true">{on ? "✓" : "＋"}</span>
              <span className="cm-picker-name">{pl.name}</span>
              <span className="cm-picker-count">{tr("picker.songCount", { count: pl.folders.length })}</span>
            </button>
          );
        })}
      </div>
      <form className="cm-picker-new" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input ref={inputRef} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={tr("picker.newName")} aria-label={tr("picker.newName")} />
        <button type="submit" className="cm-newpl" disabled={!trimmed}>{tr("picker.createAndAdd")}</button>
      </form>
    </div>
  );
}
