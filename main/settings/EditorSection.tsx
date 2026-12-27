import { timelineStyleOf } from "./schema";
import { useAppLanguage } from "../../app/i18n";
import { translateSettings, type SettingsTextKey, type SettingsTextParams } from "./i18n";
import {
  ActionButton,
  RangeSlider,
  Segmented,
  SettingRow,
  SettingsSection,
  Toggle,
  type SectionProps,
} from "./controls";

export default function EditorSection({ settings, update }: SectionProps) {
  const lang = useAppLanguage();
  const ts = (key: SettingsTextKey, params?: SettingsTextParams) => translateSettings(lang, key, params);
  const style = timelineStyleOf(settings);
  return (
    <>
      <SettingsSection title={ts("editor.section.layout")}>
        <SettingRow
          label={ts("editor.difficultyPanel.label")}
          hint={ts("editor.difficultyPanel.hint")}
          keywords={["difficulty panel", "stats"]}
        >
          <Toggle
            label={ts("editor.difficultyPanel.label")}
            checked={settings.difficultyPanelOpen}
            onChange={(difficultyPanelOpen) => update({ difficultyPanelOpen })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.bottomTimeline.label")}
          hint={ts("editor.bottomTimeline.hint")}
          keywords={["timeline"]}
        >
          <Toggle
            label={ts("editor.bottomTimeline.label")}
            checked={settings.showBottomTimeline}
            onChange={(showBottomTimeline) => update({ showBottomTimeline })}
          />
        </SettingRow>

        <SettingRow
          indent
          label={ts("editor.timelineStyle.label")}
          hint={ts("editor.timelineStyle.hint")}
          keywords={["timeline style", "waveform", "compact"]}
          disabled={!settings.showBottomTimeline}
        >
          <Segmented<"full" | "compact">
            label={ts("editor.timelineStyle.label")}
            value={style}
            options={[
              { value: "full", label: ts("editor.timelineStyle.full") },
              { value: "compact", label: ts("editor.timelineStyle.compact") },
            ]}
            onChange={(next) =>
              update({ showTimelineWaveform: next === "full", simplifyBottomTimeline: false })
            }
            disabled={!settings.showBottomTimeline}
          />
        </SettingRow>

        <SettingRow
          indent
          label={ts("editor.skillsetGraph.label")}
          hint={ts("editor.skillsetGraph.hint")}
          keywords={["skillset", "mina"]}
          disabled={!settings.showBottomTimeline}
        >
          <Toggle
            label={ts("editor.skillsetGraph.label")}
            checked={settings.showSkillsetGraph}
            onChange={(showSkillsetGraph) => update({ showSkillsetGraph })}
            disabled={!settings.showBottomTimeline}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.mapOverview.label")}
          hint={ts("editor.mapOverview.hint")}
          keywords={["map overview", "minimap"]}
        >
          <Toggle
            label={ts("editor.mapOverview.label")}
            checked={settings.showMapOverview}
            onChange={(showMapOverview) => update({ showMapOverview })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.ppCounter.label")}
          hint={ts("editor.ppCounter.hint")}
          keywords={["pp", "speed"]}
        >
          <Toggle
            label={ts("editor.ppCounter.label")}
            checked={settings.showPpCounter}
            onChange={(showPpCounter) => update({ showPpCounter })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.patternTools.label")}
          hint={ts("editor.patternTools.hint")}
          keywords={["pattern tools", "preset"]}
        >
          <Toggle
            label={ts("editor.patternTools.label")}
            checked={settings.showPatternTools}
            onChange={(showPatternTools) => update({ showPatternTools })}
          />
        </SettingRow>

      </SettingsSection>

      <SettingsSection title={ts("editor.section.notes")}>
        <SettingRow
          label={ts("editor.colourblindLanes.label")}
          hint={ts("editor.colourblindLanes.hint")}
          keywords={["colourblind", "colorblind", "lanes"]}
        >
          <Toggle
            label={ts("editor.colourblindLanes.label")}
            checked={settings.colourblindLanes}
            onChange={(colourblindLanes) => update({ colourblindLanes })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.snapColouredNotes.label")}
          hint={ts("editor.snapColouredNotes.hint")}
          keywords={["snap colour", "note color"]}
        >
          <Toggle
            label={ts("editor.snapColouredNotes.label")}
            checked={settings.snapColouredNotes}
            onChange={(snapColouredNotes) => update({ snapColouredNotes })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.dimBackground.label")}
          hint={ts("editor.dimBackground.hint")}
          keywords={["dim background"]}
          htmlFor="cs-dim-background"
        >
          <RangeSlider
            id="cs-dim-background"
            label={ts("editor.dimBackground.label")}
            min={0}
            max={100}
            step={1}
            value={settings.dimBackground}
            format={(value) => Math.round(value) + "%"}
            onChange={(dimBackground) => update({ dimBackground })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.playfieldBlur.label")}
          hint={ts("editor.playfieldBlur.hint")}
          keywords={["playfield background blur"]}
          htmlFor="cs-playfield-bg-blur"
        >
          <RangeSlider
            id="cs-playfield-bg-blur"
            label={ts("editor.playfieldBlur.slider")}
            min={0}
            max={40}
            step={1}
            value={settings.backgroundBlur}
            format={(value) => Math.round(value) + " px"}
            onChange={(backgroundBlur) => update({ backgroundBlur })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.playfieldScale.label")}
          hint={ts("editor.playfieldScale.hint")}
          keywords={["playfield scale", "zoom"]}
          htmlFor="cs-playfield-scale"
        >
          <RangeSlider
            id="cs-playfield-scale"
            label={ts("editor.playfieldScale.slider")}
            min={0.5}
            max={2.5}
            step={0.05}
            value={settings.playfieldScale}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(playfieldScale) => update({ playfieldScale })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.noteHeight.label")}
          hint={ts("editor.noteHeight.hint")}
          keywords={["note height"]}
          htmlFor="cs-note-height"
        >
          <RangeSlider
            id="cs-note-height"
            label={ts("editor.noteHeight.label")}
            min={0.75}
            max={2}
            step={0.05}
            value={settings.noteHeightScale}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(noteHeightScale) => update({ noteHeightScale })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.waveformOnLanes.label")}
          hint={ts("editor.waveformOnLanes.hint")}
          keywords={["waveform overlay"]}
        >
          <Toggle
            label={ts("editor.waveformOnLanes.label")}
            checked={settings.showWaveform}
            onChange={(showWaveform) => update({ showWaveform })}
          />
        </SettingRow>

        <SettingRow
          indent
          label={ts("editor.waveformTransparency.label")}
          hint={ts("editor.waveformTransparency.hint")}
          keywords={["waveform transparency"]}
          htmlFor="cs-waveform-transparency"
          disabled={!settings.showWaveform}
        >
          <RangeSlider
            id="cs-waveform-transparency"
            label={ts("editor.waveformTransparency.label")}
            min={0}
            max={100}
            step={1}
            value={settings.waveformTransparency}
            format={(value) => Math.round(value) + "%"}
            onChange={(waveformTransparency) => update({ waveformTransparency })}
            disabled={!settings.showWaveform}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.timingLines.label")}
          hint={ts("editor.timingLines.hint")}
          keywords={["timing lines", "bookmarks"]}
        >
          <Toggle
            label={ts("editor.timingLines.label")}
            checked={settings.showTimingLines}
            onChange={(showTimingLines) => update({ showTimingLines })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("editor.section.scroll")}>
        <SettingRow
          label={ts("editor.scrollDirection.label")}
          hint={ts("editor.scrollDirection.hint")}
          keywords={["upscroll", "downscroll", "scroll direction"]}
        >
          <Segmented<"down" | "up">
            label={ts("editor.scrollDirection.label")}
            value={settings.upscroll ? "up" : "down"}
            options={[
              { value: "down", label: ts("editor.scrollDirection.down") },
              { value: "up", label: ts("editor.scrollDirection.up") },
            ]}
            onChange={(direction) => update({ upscroll: direction === "up" })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.smoothScrolling.label")}
          hint={ts("editor.smoothScrolling.hint")}
          keywords={["smooth scrolling"]}
        >
          <Toggle
            label={ts("editor.smoothScrolling.label")}
            checked={settings.smoothScrolling}
            onChange={(smoothScrolling) => update({ smoothScrolling })}
          />
        </SettingRow>

        <SettingRow
          label={ts("editor.svPreview.label")}
          hint={ts("editor.svPreview.hint")}
          keywords={["sv preview"]}
        >
          <Toggle
            label={ts("editor.svPreview.label")}
            checked={settings.svPreviewPlayback}
            onChange={(svPreviewPlayback) => update({ svPreviewPlayback })}
          />
        </SettingRow>

      </SettingsSection>

      <SettingsSection title={ts("editor.section.timing")}>
        <SettingRow
          label={ts("editor.moveNotesWithTiming.label")}
          hint={ts("editor.moveNotesWithTiming.hint")}
          keywords={["timing", "move notes"]}
        >
          <Toggle
            label={ts("editor.moveNotesWithTiming.label")}
            checked={settings.moveNotesWithTiming}
            onChange={(moveNotesWithTiming) => update({ moveNotesWithTiming })}
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title={ts("editor.section.longNote")}>
        <SettingRow
          label={ts("editor.longNoteBody.label")}
          hint={ts("editor.longNoteBody.hint")}
          keywords={["long note", "body width"]}
          htmlFor="cs-long-note-body"
        >
          <RangeSlider
            id="cs-long-note-body"
            label={ts("editor.longNoteBody.label")}
            min={0.5}
            max={1.5}
            step={0.05}
            value={settings.longNoteBodyScale}
            format={(value) => Math.round(value * 100) + "%"}
            onChange={(longNoteBodyScale) => update({ longNoteBodyScale })}
          />
        </SettingRow>
      </SettingsSection>
    </>
  );
}
