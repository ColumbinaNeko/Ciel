import { isDesktop } from "../../app/capabilities";
import { useEffect, useRef, useState } from "react";
import { setAppLanguage, useAppLanguage } from "../../app/i18n";
import { isEditorDirty } from "../../editor/lib/dirtyGuard";
import { isFileStorageEnabled } from "../../app/storage";
import { getStorageLocationInfo, pickStorageBaseDir, relocateStorage, type StorageLocationInfo } from "../../app/storageLocation";
import {
  isRelayPort,
  ALT_WHEEL_ACTIONS,
  HOLD_CONFIRM_MAX,
  HOLD_CONFIRM_MIN,
  HOLD_CONFIRM_STEP,
  PARALLAX_MAX,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  type SettingsLanguage,
} from "./schema";
import {
  getLibraryBackground,
  LIBRARY_BACKGROUND_TYPES,
  removeLibraryBackground,
  resetCielSettings,
  setLibraryBackgroundFromFile,
} from "./store";
import {
  ActionButton,
  HoldButton,
  RangeSlider,
  Segmented,
  Select,
  SettingRow,
  SettingsSection,
  Toggle,
  type SectionProps,
} from "./controls";
import { altWheelLabel, translateSettings, type SettingsTextKey, type SettingsTextParams } from "./i18n";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
  return bytes + " B";
}

export default function GeneralSection({ settings, update, embedded = false, onBusyChange }: SectionProps & { embedded?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  const [portDraft, setPortDraft] = useState<string | null>(null);
  const portValue = portDraft ?? String(settings.relayPort);
  const validPort = /^[0-9]+$/.test(portValue) && isRelayPort(Number(portValue));
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const handleBackupExport = async () => {
    if (backupBusy) return;
    setBackupBusy(true); setBackupMessage(null);
    try { await (await import("../../shared/backup")).exportBackup(); } catch { setBackupMessage(ts("general.backup.failed")); }
    setBackupBusy(false);
  };
  const handleBackupImport = async (file: File | undefined) => {
    if (!file || backupBusy) return;
    // 编辑器内嵌设置：恢复备份会重载页面，先拦下未保存的编辑（C9）。
    if (embedded && isEditorDirty() && !window.confirm(ts("general.editorDirtyConfirm"))) return;
    setBackupBusy(true); setBackupMessage(null);
    try {
      await (await import("../../shared/backup")).restoreBackup(file);
      setBackupMessage(ts("general.backup.restored"));
      window.setTimeout(() => window.location.reload(), 600);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setBackupMessage(ts(msg.startsWith("restore failed") || msg.includes("flush") ? "general.backup.saveFailed" : "general.backup.invalid"));
      setBackupBusy(false);
    }
  };
  const [storageInfo, setStorageInfo] = useState<StorageLocationInfo | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getStorageLocationInfo().then((info) => { if (alive) setStorageInfo(info); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const moveStorage = async (baseDir: string | null) => {
    if (storageBusy) return;
    // 编辑器内嵌设置：迁移会搬走当前数据，先拦下未保存的编辑（C9）；取消时保持原位置。
    if (embedded && isEditorDirty() && !window.confirm(ts("general.editorDirtyConfirm"))) return;
    setStorageBusy(true);
    setStorageMessage(null);
    const result = await relocateStorage(baseDir);
    if (result.ok && result.info) {
      setStorageInfo(result.info);
      setStorageMessage(ts("general.storage.moved"));
    } else {
      setStorageMessage(result.error === "target-exists" ? ts("general.storage.targetExists") : ts("general.storage.failed"));
    }
    setStorageBusy(false);
  };
  const changeStorageLocation = async () => {
    if (storageBusy) return;
    const picked = await pickStorageBaseDir(ts("general.storage.pickTitle"));
    if (picked) await moveStorage(picked);
  };
  const [background, setBackground] = useState(() => getLibraryBackground());
  const [busy, setBusy] = useState(false);
  // G11：备份导入/存储迁移/背景图处理任一进行中，都把忙状态提升到设置页级（禁导航/返回与重复操作）。
  const busyAny = backupBusy || storageBusy || busy;
  useEffect(() => {
    onBusyChange?.(busyAny);
  }, [busyAny, onBusyChange]);
  useEffect(() => () => { onBusyChange?.(false); }, [onBusyChange]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    };
  }, []);

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setImageError(null);
    try {
      const result = await setLibraryBackgroundFromFile(file, ts);
      if (result.ok) setBackground(getLibraryBackground());
      else setImageError(result.error);
    } catch {
      setImageError(ts("general.backgroundImage.saveFallback"));
    } finally {
      setBusy(false);
    }
  };

  const changeBackgroundMode = (mode: "none" | "custom") => {
    setImageError(null);
    if (mode === "custom" && !background) {
      fileInput.current?.click();
      return;
    }
    update({ libraryBackgroundMode: mode });
  };

  const dropBackground = () => {
    removeLibraryBackground();
    setBackground(null);
    setImageError(null);
  };

  const restoreDefaults = () => {
    const result = resetCielSettings();
    setImageError(null);
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    if (!result.ok) {
      // 存储只读/发布失败：内存与界面都保留旧设置和背景，只提示失败。
      setBackground(getLibraryBackground());
      setResetDone(false);
      setResetFailed(true);
      resetTimer.current = window.setTimeout(() => setResetFailed(false), 3600);
      return;
    }
    setBackground(null);
    setResetFailed(false);
    setResetDone(true);
    resetTimer.current = window.setTimeout(() => setResetDone(false), 3600);
  };

  const wheelHint =
    settings.altWheelAction === "timelineZoom"
      ? ts("general.altWheel.hint.timelineZoom")
      : ts("general.altWheel.hint.current", { action: altWheelLabel(lang, settings.altWheelAction) });

  return (
    <>
      <SettingsSection title={ts("general.section.interface")}>
        <SettingRow
          label={ts("general.language.label")}
          hint={ts("general.language.hint")}
          keywords={["language"]}
        >
          <Select
            label={ts("general.language.label")}
            value={lang}
            options={[{ value: "zh-CN", label: ts("general.language.zh") }, { value: "en", label: ts("general.language.en") }]}
            onChange={(value) => {
              const next = value as SettingsLanguage;
              setAppLanguage(next);
              update({ language: next });
            }}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.uiScale.label")}
          hint={ts("general.uiScale.hint")}
          keywords={["uiScale", "zoom", "scale"]}
          htmlFor="cs-ui-scale"
        >
          <RangeSlider
            id="cs-ui-scale"
            label={ts("general.uiScale.label")}
            min={UI_SCALE_MIN}
            max={UI_SCALE_MAX}
            step={UI_SCALE_STEP}
            value={settings.uiScale}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(uiScale) => update({ uiScale })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.parallax.label")}
          hint={ts("general.parallax.hint")}
          keywords={["parallax"]}
          htmlFor="cs-parallax"
        >
          <RangeSlider
            id="cs-parallax"
            label={ts("general.parallax.label")}
            min={0}
            max={PARALLAX_MAX}
            step={0.05}
            value={settings.parallaxStrength}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(parallaxStrength) => update({ parallaxStrength })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("general.section.library")}>
        <SettingRow
          label={ts("general.preferOriginalMetadata.label")}
          hint={ts("general.preferOriginalMetadata.hint")}
          keywords={["metadata", "original title"]}
        >
          <Toggle
            label={ts("general.preferOriginalMetadata.label")}
            checked={settings.preferOriginalMetadata}
            onChange={(preferOriginalMetadata) => update({ preferOriginalMetadata })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.autoRandom.label")}
          hint={ts("general.autoRandom.hint")}
          keywords={["random", "autoplay", "menu music"]}
        >
          <Toggle
            label={ts("general.autoRandom.label")}
            checked={settings.autoRandom}
            onChange={(autoRandom) => update({ autoRandom })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.showDiffs.label")}
          hint={ts("general.showDiffs.hint")}
          keywords={["difficulty", "expand"]}
        >
          <Toggle
            label={ts("general.showDiffs.label")}
            checked={settings.showDiffs}
            onChange={(showDiffs) => update({ showDiffs })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.libraryBackground.label")}
          hint={ts("general.libraryBackground.hint")}
          keywords={["background", "library"]}
        >
          <Segmented
            label={ts("general.libraryBackground.label")}
            value={settings.libraryBackgroundMode}
            options={[
              { value: "none", label: ts("general.libraryBackground.none") },
              { value: "custom", label: ts("general.libraryBackground.custom") },
            ]}
            onChange={changeBackgroundMode}
          />
        </SettingRow>

        <SettingRow
          stacked
          label={ts("general.backgroundImage.label")}
          hint={ts("general.backgroundImage.hint")}
          keywords={["background image", "upload"]}
        >
          <div className="cs-bg-picker">
            <div className="cs-bg-thumb" data-empty={background ? undefined : "true"}>
              {background ? <img src={background.dataUrl} alt="" draggable={false} /> : <span aria-hidden="true">◌</span>}
            </div>
            <div className="cs-bg-copy">
              {background ? (
                <>
                  <div className="cs-bg-name" title={background.name}>{background.name}</div>
                  <div className="cs-bg-meta">
                    {background.width} × {background.height} · {formatBytes(background.bytes)}
                    {settings.libraryBackgroundMode === "none" ? " · " + ts("general.backgroundImage.disabled") : ""}
                  </div>
                </>
              ) : (
                <div className="cs-bg-meta">{ts("general.backgroundImage.empty")}</div>
              )}
              {imageError ? <p className="cs-error" role="alert">{imageError}</p> : null}
            </div>
            <div className="cs-bg-actions">
              <input
                ref={fileInput}
                className="cs-visually-hidden"
                type="file"
                accept={LIBRARY_BACKGROUND_TYPES.join(",")}
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void chooseFile(file);
                }}
              />
              <ActionButton
                disabled={busy}
                onClick={() => {
                  setImageError(null);
                  fileInput.current?.click();
                }}
              >
                {busy ? ts("general.backgroundImage.processing") : background ? ts("general.backgroundImage.replace") : ts("general.backgroundImage.choose")}
              </ActionButton>
              {background ? (
                <ActionButton ghost disabled={busy} onClick={dropBackground}>{ts("general.backgroundImage.remove")}</ActionButton>
              ) : null}
            </div>
          </div>
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("general.section.behavior")}>
        <SettingRow
          label={ts("general.altWheel.label")}
          hint={wheelHint}
          keywords={["wheel", "zoom"]}
          htmlFor="cs-alt-wheel"
        >
          <Select
            id="cs-alt-wheel"
            label={ts("general.altWheel.label")}
            value={settings.altWheelAction}
            options={ALT_WHEEL_ACTIONS.map((value) => ({ value, label: altWheelLabel(lang, value) }))}
            onChange={(altWheelAction) => update({ altWheelAction })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.shortcutNotices.label")}
          hint={ts("general.shortcutNotices.hint")}
          keywords={["shortcut notice"]}
        >
          <Toggle
            label={ts("general.shortcutNotices.label")}
            checked={settings.shortcutNoticesEnabled}
            onChange={(shortcutNoticesEnabled) => update({ shortcutNoticesEnabled })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.holdConfirm.label")}
          hint={ts("general.holdConfirm.hint")}
          keywords={["hold", "confirm"]}
          htmlFor="cs-hold-confirm"
        >
          <RangeSlider
            id="cs-hold-confirm"
            label={ts("general.holdConfirm.label")}
            min={HOLD_CONFIRM_MIN}
            max={HOLD_CONFIRM_MAX}
            step={HOLD_CONFIRM_STEP}
            value={settings.holdConfirmMs}
            format={(value) => Math.round(value) + " ms"}
            onChange={(value) => update({ holdConfirmMs: Math.round(value) })}
          />
        </SettingRow>

        <SettingRow
          label={ts("general.performanceMode.label")}
          hint={ts("general.performanceMode.hint")}
          keywords={["performance", "low end"]}
        >
          <Toggle
            label={ts("general.performanceMode.label")}
            checked={settings.performanceMode}
            onChange={(performanceMode) => update({ performanceMode })}
          />
        </SettingRow>
        <SettingRow
          label={ts("general.localAutosave.label")}
          hint={ts("general.localAutosave.hint")}
          keywords={["autosave", "local save"]}
        >
          <Toggle
            label={ts("general.localAutosave.label")}
            checked={settings.localAutosaveEnabled}
            onChange={(localAutosaveEnabled) => update({ localAutosaveEnabled })}
          />
        </SettingRow>
      </SettingsSection>

      {isDesktop() && (
        <SettingsSection title="Ciel Relay" description={ts("relay.description")}>
          <SettingRow label={ts("relay.autoStart")} keywords={["Relay", "tosu", "MMA"]}>
            <Toggle label={ts("relay.autoStart")} checked={settings.relayAutoStart}
              onChange={(relayAutoStart) => update({ relayAutoStart })} />
          </SettingRow>
          <SettingRow label={ts("relay.port")} keywords={["Relay", "tosu", "MMA"]}
            hint={validPort ? undefined : ts("relay.invalid")}>
            <input className="cs-relay-port" type="text" inputMode="numeric"
              aria-label={ts("relay.port")} aria-invalid={!validPort} value={portValue}
              onChange={(event) => setPortDraft(event.target.value)}
              onBlur={() => {
                if (portDraft !== null && validPort && Number(portValue) !== settings.relayPort) update({ relayPort: Number(portValue) });
                setPortDraft(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  event.preventDefault();
                  setPortDraft(null);
                } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (validPort) event.currentTarget.blur();
                }
              }}
            />
          </SettingRow>
        </SettingsSection>
      )}

      <SettingsSection title={ts("general.section.export")}>
        <SettingRow
          label={ts("general.exportPngAsJpeg.label")}
          hint={ts("general.exportPngAsJpeg.hint")}
          keywords={["png", "jpeg", "compress"]}
        >
          <Toggle
            label={ts("general.exportPngAsJpeg.label")}
            checked={settings.exportPngBackgroundsAsJpeg}
            onChange={(exportPngBackgroundsAsJpeg) => update({ exportPngBackgroundsAsJpeg })}
          />
        </SettingRow>
        <SettingRow
          indent
          label={ts("general.jpegQuality.label")}
          hint={ts("general.jpegQuality.hint")}
          keywords={["jpeg quality"]}
          htmlFor="cs-jpeg-quality"
          disabled={!settings.exportPngBackgroundsAsJpeg}
        >
          <RangeSlider
            id="cs-jpeg-quality"
            label={ts("general.jpegQuality.label")}
            min={0.5}
            max={1}
            step={0.01}
            value={settings.exportJpegQuality}
            format={(value) => Math.round(value * 100) + "%"}
            disabled={!settings.exportPngBackgroundsAsJpeg}
            onChange={(exportJpegQuality) => update({ exportJpegQuality })}
          />
        </SettingRow>
        <SettingRow
          label={ts("general.addCielTag.label")}
          hint={ts("general.addCielTag.hint")}
          keywords={["tag"]}
        >
          <Toggle
            label={ts("general.addCielTag.label")}
            checked={settings.addCascadeTag}
            onChange={(addCascadeTag) => update({ addCascadeTag })}
          />
        </SettingRow>
        <SettingRow
          label={ts("general.offerMapCard.label")}
          hint={ts("general.offerMapCard.hint")}
          keywords={["map card"]}
        >
          <Toggle
            label={ts("general.offerMapCard.label")}
            checked={settings.offerMapCardAfterExport}
            onChange={(offerMapCardAfterExport) => update({ offerMapCardAfterExport })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("general.section.storage")}>
        <SettingRow
          label={ts("general.backup.label")}
          hint={backupMessage ?? ts("general.backup.hint")}
          keywords={["backup", "zip", "restore"]}
        >
          <div className="cs-btn-row">
            <ActionButton disabled={backupBusy} onClick={() => void handleBackupExport()}>{ts("general.backup.export")}</ActionButton>
            <ActionButton disabled={backupBusy} onClick={() => backupInputRef.current?.click()}>{ts("general.backup.import")}</ActionButton>
            <input ref={backupInputRef} type="file" accept=".zip" hidden onChange={(event) => { void handleBackupImport(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
          </div>
        </SettingRow>
        <SettingRow
          stacked
          label={ts("general.storage.label")}
          hint={storageInfo ? storageInfo.root + " · " + ts("general.storage.hint") : ts("general.storage.hint")}
          keywords={["storage", "data", "folder", "ciel_data", "path", "存储", "数据", "目录"]}
        >
          {storageInfo?.locked ? (
            <span className="cs-reset-ms">{isFileStorageEnabled() ? ts("general.storage.locked") : ts("general.storage.webLocked")}</span>
          ) : (
            <div className="cs-btn-row">
              <ActionButton disabled={storageBusy || !storageInfo} onClick={() => void changeStorageLocation()}>{ts("general.storage.change")}</ActionButton>
              {storageInfo?.custom ? (
                <ActionButton disabled={storageBusy} onClick={() => void moveStorage(null)}>{ts("general.storage.reset")}</ActionButton>
              ) : null}
            </div>
          )}
          {storageMessage ? <span className="cs-reset-ms" role="status">{storageMessage}</span> : null}
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("general.section.reset")}>
        <SettingRow
          stacked
          label={ts("general.reset.label")}
          hint={ts("general.reset.hint")}
          keywords={["reset", "restore", "default"]}
        >
          <div className="cs-reset-row">
            <HoldButton label={ts("general.reset.hold")} holdMs={settings.holdConfirmMs} onConfirm={restoreDefaults} />
            <span className="cs-reset-ms">{ts("general.reset.seconds", { seconds: (settings.holdConfirmMs / 1000).toFixed(2) })}</span>
            {resetFailed ? <span className="cs-reset-ms" role="alert">{ts("general.reset.failed")}</span> : resetDone ? <span className="cs-ok" role="status">{ts("general.reset.done")}</span> : null}
          </div>
        </SettingRow>
      </SettingsSection>
    </>
  );
}
