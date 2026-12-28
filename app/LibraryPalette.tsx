/** 曲库主界面的命令面板：Ctrl+K 打开，搜索并执行动作。 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { translateApp, useAppLanguage } from "./i18n";
import { filterLibraryCommands, type LibraryCommand } from "./libraryCommands";
import { composing } from "../shared/keyboardScope";

export default function LibraryPalette({ commands, onClose }: { commands: readonly LibraryCommand[]; onClose: () => void }) {
  const lang = useAppLanguage();
  const tr = (key: Parameters<typeof translateApp>[1]) => translateApp(lang, key);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filtered = useMemo(() => filterLibraryCommands(commands, query), [commands, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  useEffect(() => {
    setActive(0);
  }, [query]);
  useEffect(() => {
    if (active >= filtered.length) setActive(Math.max(0, filtered.length - 1));
  }, [active, filtered.length]);
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>("[data-palette-active='true']");
    row?.scrollIntoView({ block: "nearest" });
  }, [active, filtered.length]);

  const runCommand = (cmd: LibraryCommand | undefined) => {
    if (!cmd) return;
    onClose();
    cmd.run();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (composing(event.nativeEvent)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length) setActive((i) => (i + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length) setActive((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      runCommand(filtered[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      className="cm-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tr("palette.title")}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={onKeyDown}
    >
      <div className="cm-palette">
        <div className="cm-palette-head">
          <span className="cm-palette-mark" aria-hidden="true">⌘</span>
          <input
            ref={inputRef}
            className="cm-palette-input"
            value={query}
            placeholder={tr("palette.placeholder")}
            aria-label={tr("palette.title")}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
          <kbd className="cm-palette-kbd">Esc</kbd>
        </div>
        <div className="cm-palette-list" ref={listRef} role="listbox" aria-label={tr("palette.title")}>
          {filtered.length === 0 ? (
            <div className="cm-palette-empty">{tr("palette.empty")}</div>
          ) : filtered.map((cmd, index) => {
            const isActive = index === active;
            return (
              <button
                key={cmd.id}
                type="button"
                role="option"
                aria-selected={isActive}
                data-palette-active={isActive ? "true" : "false"}
                className={isActive ? "cm-palette-row on" : "cm-palette-row"}
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onClick={() => runCommand(cmd)}
              >
                <span className="cm-palette-row-title">{cmd.title}</span>
                {cmd.hint ? <span className="cm-palette-row-hint">{cmd.hint}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="cm-palette-foot">{tr("palette.hint")}</div>
      </div>
    </div>
  );
}
