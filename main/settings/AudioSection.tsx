import {
  ActionButton,
  RangeSlider,
  SettingRow,
  SettingsSection,
  Toggle,
  type SectionProps,
} from "./controls";
import { useAppLanguage } from "../../app/i18n";
import { translateSettings, type SettingsTextKey, type SettingsTextParams } from "./i18n";

export default function AudioSection({ settings, update }: SectionProps) {
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  return (
    <>
      <SettingsSection title={ts("audio.section.volume")}>
        <SettingRow
          label={ts("audio.masterVolume.label")}
          hint={ts("audio.masterVolume.hint")}
          keywords={["master volume"]}
          htmlFor="cs-master-volume"
        >
          <RangeSlider
            id="cs-master-volume"
            label={ts("audio.masterVolume.label")}
            min={0}
            max={1}
            step={0.01}
            value={settings.masterVolume}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(masterVolume) => update({ masterVolume })}
          />
        </SettingRow>

        <SettingRow
          label={ts("audio.musicVolume.label")}
          hint={ts("audio.musicVolume.hint")}
          keywords={["music volume"]}
          htmlFor="cs-music-volume"
        >
          <RangeSlider
            id="cs-music-volume"
            label={ts("audio.musicVolume.label")}
            min={0}
            max={1}
            step={0.01}
            value={settings.musicVolume}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(musicVolume) => update({ musicVolume })}
          />
        </SettingRow>

        <SettingRow
          label={ts("audio.hitsoundVolume.label")}
          hint={ts("audio.hitsoundVolume.hint")}
          keywords={["hitsound volume", "effects volume"]}
          htmlFor="cs-hitsound-volume"
        >
          <RangeSlider
            id="cs-hitsound-volume"
            label={ts("audio.hitsoundVolume.label")}
            min={0}
            max={1}
            step={0.01}
            value={settings.hitsoundVolume}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(hitsoundVolume) => update({ hitsoundVolume })}
          />
        </SettingRow>

        <SettingRow
          label={ts("audio.unfocusedVolume.label")}
          hint={ts("audio.unfocusedVolume.hint")}
          keywords={["unfocused volume", "background volume"]}
          htmlFor="cs-unfocused-volume"
        >
          <RangeSlider
            id="cs-unfocused-volume"
            label={ts("audio.unfocusedVolume.slider")}
            min={0}
            max={1}
            step={0.01}
            value={settings.unfocusedVolume}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(unfocusedVolume) => update({ unfocusedVolume })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("audio.section.playback")}>
        <SettingRow
          label={ts("audio.keepPitch.label")}
          hint={ts("audio.keepPitch.hint")}
          keywords={["keep pitch", "tempo"]}
        >
          <Toggle
            label={ts("audio.keepPitch.label")}
            checked={settings.keepPitchWhenSlowed}
            onChange={(keepPitchWhenSlowed) => update({ keepPitchWhenSlowed })}
          />
        </SettingRow>

        <SettingRow
          label={ts("audio.hitsoundsEnabled.label")}
          hint={ts("audio.hitsoundsEnabled.hint")}
          keywords={["hitsounds", "play hitsounds"]}
        >
          <Toggle
            label={ts("audio.hitsoundsEnabled.label")}
            checked={settings.hitsoundsEnabled}
            onChange={(hitsoundsEnabled) => update({ hitsoundsEnabled })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("audio.section.uiSounds")}>
        <SettingRow
          label={ts("audio.uiSounds.label")}
          hint={ts("audio.uiSounds.hint")}
          keywords={["ui sounds", "feedback"]}
        >
          <Toggle
            label={ts("audio.uiSounds.label")}
            checked={settings.uiSoundsEnabled}
            onChange={(uiSoundsEnabled) => update({ uiSoundsEnabled })}
          />
        </SettingRow>

        <SettingRow
          indent
          label={ts("audio.uiSounds.volumeLabel")}
          hint={ts("audio.uiSounds.volumeHint")}
          keywords={["ui sound volume"]}
          htmlFor="cs-ui-sound-volume"
          disabled={!settings.uiSoundsEnabled}
        >
          <RangeSlider
            id="cs-ui-sound-volume"
            label={ts("audio.uiSounds.volumeLabel")}
            min={0}
            max={1}
            step={0.01}
            value={settings.uiSoundVolume}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(uiSoundVolume) => update({ uiSoundVolume })}
            tickFeedback
            disabled={!settings.uiSoundsEnabled}
          />
        </SettingRow>
      </SettingsSection>
    </>
  );
}
