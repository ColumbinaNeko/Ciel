import { useContext, useEffect, useState } from "react";
import {
  EDITOR_ACTION_DEFAULTS,
  EDITOR_ACTIONS,
  EDITOR_KEYBIND_META,
  FIXED_SHORTCUTS,
  LIBRARY_ACTION_DEFAULTS,
  LIBRARY_ACTIONS,
  LIBRARY_KEYBIND_META,
  defaultEditorKeybinds,
  defaultLibraryKeybinds,
  findKeybindConflicts,
  findLibraryKeybindConflicts,
  isModifierCode,
  type EditorAction,
  type KeybindGroup,
  type LibraryAction,
} from "./schema";
import { useAppLanguage } from "../../app/i18n";
import {
  editorActionLabel,
  fixedShortcutGesture,
  fixedShortcutLabel,
  keyLabel,
  keyTokenLabel,
  keybindGroupText,
  libraryActionLabel,
  translateSettings,
  type SettingsTextKey,
  type SettingsTextParams,
} from "./i18n";
import { playUiFeedback } from "./store";
import {
  ActionButton,
  SettingRow,
  SettingsSection,
  SettingsQueryContext,
  matchesSetting,
  type SectionProps,
} from "./controls";

const GROUP_ORDER: readonly KeybindGroup[] = ["library", "global", "playfield", "timeline"];
type CaptureState = { kind: "editor"; action: EditorAction } | { kind: "library"; action: LibraryAction };

export default function ShortcutsSection({ settings, update }: SectionProps) {
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  const query = useContext(SettingsQueryContext);
  const searching = query.trim() !== "";
  const [rejected, setRejected] = useState(false);
  const [capturing, setCapturing] = useState<CaptureState | null>(null);
  const binds = settings.editorKeybinds;
  const libBinds = settings.libraryKeybinds;

  useEffect(() => {
    if (!capturing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.key === "Process") return;
      if (event.key === "Tab") { setCapturing(null); return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat || isModifierCode(event.code)) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !event.code || event.code === "Unidentified"
        || (capturing.kind === "editor" && (event.code.startsWith("Arrow") || event.code === "KeyQ" || (event.code === "KeyE" && capturing.action !== "finishAdd")))) {
        setRejected(true);
        return;
      }
      if (event.key === "Escape") {
        setCapturing(null);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        if (capturing.kind === "editor") {
          update({ editorKeybinds: { ...binds, [capturing.action]: EDITOR_ACTION_DEFAULTS[capturing.action] } });
        } else {
          update({ libraryKeybinds: { ...libBinds, [capturing.action]: LIBRARY_ACTION_DEFAULTS[capturing.action] } });
        }
        setCapturing(null);
        return;
      }
      if (event.code) {
        if (capturing.kind === "editor") {
          update({ editorKeybinds: { ...binds, [capturing.action]: event.code } });
        } else {
          update({ libraryKeybinds: { ...libBinds, [capturing.action]: event.code } });
        }
        playUiFeedback("tap");
      }
      setCapturing(null);
    };
    const cancel = () => setCapturing(null);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", cancel);
    };
  }, [capturing, binds, libBinds, update]);

  const conflicts = findKeybindConflicts(binds);
  const libraryConflicts = findLibraryKeybindConflicts(libBinds);
  const clashCodes = new Set(conflicts.flatMap(c => c.actions.map(action => binds[action])));
  const libraryClashCodes = new Set(libraryConflicts.flatMap(c => c.actions.map(action => libBinds[action])));
  const conflictLines = [
    ...conflicts.map((conflict) => ({
      id: "editor:" + conflict.code,
      code: conflict.code,
      actions: conflict.actions.map((action) => editorActionLabel(lang, action)).join(" / "),
    })),
    ...libraryConflicts.map((conflict) => ({
      id: "library:" + conflict.code,
      code: conflict.code,
      actions: conflict.actions.map((action) => libraryActionLabel(lang, action)).join(" / "),
    })),
  ];
  const customized =
    EDITOR_ACTIONS.some((action) => binds[action] !== EDITOR_ACTION_DEFAULTS[action]) ||
    LIBRARY_ACTIONS.some((action) => libBinds[action] !== LIBRARY_ACTION_DEFAULTS[action]);

  const renderBindRow = (
    key: string,
    kind: "editor" | "library",
    action: EditorAction | LibraryAction,
    current: string,
    factory: string,
    active: boolean,
    clash: boolean,
    actionLabel: string,
  ) => (
    <SettingRow
      key={key}
      label={actionLabel}
      keywords={[current, factory, keyLabel(current, lang), keyLabel(factory, lang), action, "shortcut", "keybind"]}
    >
      <div className="cs-key-cell">
        {current !== factory && !active ? (
          <span className="cs-key-default" title={ts("shortcuts.factoryTitle", { key: keyLabel(factory, lang) })}>
            {keyLabel(factory, lang)} →
          </span>
        ) : null}
        {clash ? <span className="cs-key-clash">{ts("shortcuts.clash")}</span> : null}
        <button
          type="button"
          className={"cs-keybtn" + (active ? " is-capturing" : "") + (clash ? " is-clash" : "")}
          aria-label={ts("shortcuts.keyAria", { action: actionLabel, key: keyLabel(current, lang) })}
          aria-pressed={active}
          title={active ? ts("shortcuts.keyTitle.active") : ts("shortcuts.keyTitle.idle")}
          onClick={() => {
            setRejected(false);
            setCapturing(active ? null : kind === "library"
              ? { kind: "library", action: action as LibraryAction }
              : { kind: "editor", action: action as EditorAction });
            playUiFeedback("tap");
          }}
          onBlur={() => {
            if (active) setCapturing(null);
          }}
        >
          {active ? ts(rejected ? "shortcuts.rejected" : "shortcuts.keyCapturing") : keyLabel(current, lang)}
        </button>
      </div>
    </SettingRow>
  );

  return (
    <>
      {!searching ? (
        <div className="cs-keys-top">
          <p className="cs-keys-tip">
            {ts("shortcuts.tip")}
          </p>
          <ActionButton
            disabled={!customized}
            title={customized ? ts("shortcuts.restoreAll.title.enabled") : ts("shortcuts.restoreAll.title.disabled")}
            onClick={() => {
              setCapturing(null);
              update({ editorKeybinds: defaultEditorKeybinds(), libraryKeybinds: defaultLibraryKeybinds() });
            }}
          >
            {ts("shortcuts.restoreAll")}
          </ActionButton>
        </div>
      ) : null}

      {conflictLines.length > 0 ? (
        <div className="cs-warn" role="alert">
          <strong>{ts("shortcuts.conflict.heading")}</strong>
          {conflictLines.map((conflict) => (
            <p key={conflict.id}>
              {ts("shortcuts.conflict.line", {
                key: keyLabel(conflict.code, lang),
                actions: conflict.actions,
              })}
            </p>
          ))}
        </div>
      ) : null}

      {GROUP_ORDER.map((group) => {
        const bindsOfGroup = EDITOR_KEYBIND_META.filter((meta) => meta.group === group);
        const libraryOfGroup = group === "library" ? LIBRARY_KEYBIND_META : [];
        const fixedOfGroup = FIXED_SHORTCUTS.filter((item) => item.group === group);
        const text = keybindGroupText(lang, group);
        return (
          <SettingsSection key={group} title={text.title} description={text.blurb}>
            <div className="cs-keys-grid">
              {libraryOfGroup.map((meta) => {
                const current = libBinds[meta.action];
                const factory = LIBRARY_ACTION_DEFAULTS[meta.action];
                const active = capturing?.kind === "library" && capturing.action === meta.action;
                const clash = !active && libraryClashCodes.has(current);
                return renderBindRow("library:" + meta.action, "library", meta.action, current, factory, active, clash, libraryActionLabel(lang, meta.action));
              })}
              {bindsOfGroup.map((meta) => {
                const current = binds[meta.action];
                const factory = EDITOR_ACTION_DEFAULTS[meta.action];
                const active = capturing?.kind === "editor" && capturing.action === meta.action;
                const clash = !active && clashCodes.has(current);
                return renderBindRow("editor:" + meta.action, "editor", meta.action, current, factory, active, clash, editorActionLabel(lang, meta.action));
              })}

              {fixedOfGroup.map((item) => {
                const keys = item.keys ?? [];
                const actionLabel = fixedShortcutLabel(lang, item.id);
                const gestureText = item.gesture ? fixedShortcutGesture(lang, item.id) : "";
                const keyTexts = keys.map((key) => keyTokenLabel(lang, key));
                const searchable = [actionLabel, gestureText, ...keyTexts, ...keys];
                if (!matchesSetting(query, searchable)) return null;
                return (
                  <SettingRow key={item.id} label={actionLabel} keywords={searchable}>
                    {item.gesture ? (
                      <span className="cs-gesture">{gestureText}</span>
                    ) : (
                      <span className="cs-keycaps" aria-label={keyTexts.join(" + ")}>
                        {keys.map((key, index) => (
                          <span key={key + "-" + index} className="cs-keycap-unit">
                            {index > 0 ? <span className="cs-keyplus" aria-hidden="true">+</span> : null}
                            <kbd className="cs-kbd">{keyTexts[index]}</kbd>
                          </span>
                        ))}
                      </span>
                    )}
                  </SettingRow>
                );
              })}
            </div>
          </SettingsSection>
        );
      })}
    </>
  );
}
