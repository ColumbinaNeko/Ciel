import {
  ACCENT_MODES,
  DEFAULT_ACCENT,
  DISPLAY_MODES,
  FRAME_LIMITS,
  WINDOW_SIZES,
  type AccentMode,
  type DisplayMode,
  type FrameLimit,
  type WindowSize,
} from "./schema";
import {
  ActionButton,
  RangeSlider,
  Segmented,
  Select,
  SettingRow,
  SettingsSection,
  type SectionProps,
} from "./controls";
import { useAppLanguage } from "../../app/i18n";
import { isDesktop } from "../../app/capabilities";
import {
  displayModeLabel,
  frameLimitLabel,
  translateSettings,
  windowSizeLabel,
  type SettingsTextKey,
  type SettingsTextParams,
} from "./i18n";

export default function GraphicsSection({ settings, update }: SectionProps) {
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  const accentHex = settings.accentColor.toUpperCase();
  const desktop = isDesktop();
  return (
    <>
      <SettingsSection title={ts("graphics.section.appearance")}>
        <SettingRow
          label={ts("graphics.panelOpacity.label")}
          hint={ts("graphics.panelOpacity.hint")}
          keywords={["panel opacity", "glass"]}
          htmlFor="cs-panel-opacity"
        >
          <RangeSlider
            id="cs-panel-opacity"
            label={ts("graphics.panelOpacity.label")}
            min={0}
            max={100}
            step={1}
            value={settings.panelOpacity}
            format={(value) => Math.round(value) + "%"}
            onChange={(panelOpacity) => update({ panelOpacity })}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.panelBlur.label")}
          hint={ts("graphics.panelBlur.hint")}
          keywords={["panel blur", "frosted"]}
          htmlFor="cs-panel-blur"
        >
          <RangeSlider
            id="cs-panel-blur"
            label={ts("graphics.panelBlur.label")}
            min={0}
            max={40}
            step={1}
            value={settings.panelBlur}
            format={(value) => Math.round(value) + " px"}
            onChange={(panelBlur) => update({ panelBlur })}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.wallpaperBlur.label")}
          hint={ts("graphics.wallpaperBlur.hint")}
          keywords={["wallpaper blur"]}
          htmlFor="cs-wallpaper-blur"
        >
          <RangeSlider
            id="cs-wallpaper-blur"
            label={ts("graphics.wallpaperBlur.label")}
            min={0}
            max={120}
            step={1}
            value={settings.wallpaperBlur}
            format={(value) => Math.round(value) + " px"}
            onChange={(wallpaperBlur) => update({ wallpaperBlur })}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.wallpaperBrightness.label")}
          hint={ts("graphics.wallpaperBrightness.hint")}
          keywords={["wallpaper brightness"]}
          htmlFor="cs-wallpaper-brightness"
        >
          <RangeSlider
            id="cs-wallpaper-brightness"
            label={ts("graphics.wallpaperBrightness.label")}
            min={40}
            max={100}
            step={1}
            value={settings.wallpaperBrightness}
            format={(value) => Math.round(value) + "%"}
            onChange={(wallpaperBrightness) => update({ wallpaperBrightness })}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.wallpaperVeil.label")}
          hint={ts("graphics.wallpaperVeil.hint")}
          keywords={["wallpaper veil", "dim"]}
          htmlFor="cs-wallpaper-veil"
        >
          <RangeSlider
            id="cs-wallpaper-veil"
            label={ts("graphics.wallpaperVeil.label")}
            min={0}
            max={100}
            step={1}
            value={settings.wallpaperVeil}
            format={(value) => Math.round(value) + "%"}
            onChange={(wallpaperVeil) => update({ wallpaperVeil })}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.accentMode.label")}
          hint={ts("graphics.accentMode.hint")}
          keywords={["accent", "color"]}
        >
          <Segmented<AccentMode>
            label={ts("graphics.accentMode.label")}
            value={settings.accentMode}
            options={[
              { value: "auto", label: ts("graphics.accentMode.auto") },
              { value: "manual", label: ts("graphics.accentMode.manual") },
            ]}
            onChange={(accentMode) => update({ accentMode })}
          />
        </SettingRow>

        {settings.accentMode === "manual" ? (
          <SettingRow
            label={ts("graphics.accentColor.label")}
            hint={ts("graphics.accentColor.hint")}
            keywords={["accent color", "hex"]}
            htmlFor="cs-accent-color"
          >
            <div className="cs-color-row">
              <input
                id="cs-accent-color"
                className="cs-color"
                type="color"
                value={settings.accentColor}
                aria-label={ts("graphics.accentColor.aria")}
                onChange={(event) => update({ accentColor: event.target.value.toLowerCase() })}
              />
              <code className="cs-hex">{accentHex}</code>
              <ActionButton
                ghost
                disabled={settings.accentColor.toLowerCase() === DEFAULT_ACCENT}
                onClick={() => update({ accentColor: DEFAULT_ACCENT })}
              >
                {ts("common.resetDefault")}
              </ActionButton>
            </div>
          </SettingRow>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title={ts("graphics.section.display")}
        badge={desktop ? undefined : ts("common.desktopOnly")}
        desktopOnly={!desktop}
      >
        <SettingRow
          label={ts("graphics.displayMode.label")}
          hint={ts("graphics.displayMode.hint")}
          keywords={["display mode", "fullscreen", "windowed"]}
          disabled={!desktop}
        >
          <Segmented<DisplayMode>
            label={ts("graphics.displayMode.label")}
            value={settings.displayMode}
            options={DISPLAY_MODES.map((value) => ({ value, label: displayModeLabel(lang, value) }))}
            onChange={(displayMode) => update({ displayMode })}
            disabled={!desktop}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.windowSize.label")}
          hint={ts("graphics.windowSize.hint")}
          keywords={["window size", "resolution"]}
          disabled={!desktop}
        >
          <Select<WindowSize>
            label={ts("graphics.windowSize.label")}
            value={settings.windowSize}
            options={WINDOW_SIZES.map((value) => ({ value, label: windowSizeLabel(lang, value) }))}
            onChange={(windowSize) => update({ windowSize })}
            disabled={!desktop}
          />
        </SettingRow>

        <SettingRow
          label={ts("graphics.frameLimit.label")}
          hint={ts("graphics.frameLimit.hint")}
          keywords={["fps", "frame limit", "vsync"]}
          disabled={!desktop}
        >
          <Select<FrameLimit>
            label={ts("graphics.frameLimit.label")}
            value={settings.frameLimit}
            options={FRAME_LIMITS.map((value) => ({ value, label: frameLimitLabel(lang, value) }))}
            onChange={(frameLimit) => update({ frameLimit })}
            disabled={!desktop}
          />
        </SettingRow>
      </SettingsSection>
    </>
  );
}
