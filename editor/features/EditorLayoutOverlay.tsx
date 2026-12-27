import { useState } from "react";
import {
  LayoutPanel,
  PlayfieldHandles,
  SliderRow,
  type LayoutGroup,
} from "./LayoutPanel";
import type { PlayfieldBounds } from "../lib/playfieldGeometry";
import { MAX_HIT_POSITION, MIN_HIT_POSITION } from "../lib/playfieldGeometry";
import { MAX_SCROLL_SPEED, MIN_SCROLL_SPEED, type AppSettings } from "../types/index";
import { useT } from "../state/index";
import { accentRgbCss } from "../lib/accentColor";

type IconKind = "scroll" | "playfield" | "receptor" | "notes";

const percent = (value: number) => Math.round(value * 100) + "%";

/** 布局浮层：轨道上的可拖拽句柄 + 左侧面板。 */
export function EditorLayoutOverlay({
  settings,
  scrollSpeed,
  playfieldBoundsRef,
  onPatch,
  onScrollSpeed,
  onDone,
}: {
  settings: AppSettings;
  scrollSpeed: number;
  playfieldBoundsRef: { current: PlayfieldBounds | null };
  onPatch: (patch: Partial<AppSettings>) => void;
  onScrollSpeed: (value: number) => void;
  onDone: () => void;
}) {
  const t = useT();
  const [selected, setSelected] = useState<string | null>(null);

  const speedSlider = () => (
    <SliderRow
      label={t("settings.scrollSpeed")}
      value={scrollSpeed}
      min={MIN_SCROLL_SPEED}
      max={MAX_SCROLL_SPEED}
      step={1}
      display={String(scrollSpeed)}
      onChange={onScrollSpeed}
    />
  );

  const playfieldControls = () => (
    <>
      <SliderRow
        label={t("settings.zoom")}
        value={settings.playfieldScale}
        min={0.5}
        max={3}
        step={0.05}
        display={percent(settings.playfieldScale)}
        onChange={(playfieldScale) => onPatch({ playfieldScale })}
      />
      <SliderRow
        label={t("settings.backgroundDim")}
        value={settings.dimBackground}
        min={0}
        max={100}
        step={1}
        display={Math.round(settings.dimBackground) + "%"}
        onChange={(dimBackground) => onPatch({ dimBackground })}
      />
    </>
  );

  const noteControls = () => (
    <>
      <SliderRow
        label={t("settings.noteHeight")}
        value={settings.noteHeightScale}
        min={0.5}
        max={2}
        step={0.05}
        display={percent(settings.noteHeightScale)}
        onChange={(noteHeightScale) => onPatch({ noteHeightScale })}
      />
      <SliderRow
        label={t("settings.bodyWidth")}
        value={settings.longNoteBodyScale}
        min={0.5}
        max={1.5}
        step={0.05}
        display={percent(settings.longNoteBodyScale)}
        onChange={(longNoteBodyScale) => onPatch({ longNoteBodyScale })}
      />
    </>
  );

  const groups: LayoutGroup[] = [
    {
      label: t("hud.groupGameplay"),
      targets: [
        {
          id: "scroll",
          name: t("settings.scrollSpeed"),
          description: t("hud.scrollDesc"),
          illustration: <PlayfieldIcon kind="scroll" />,
          summary: String(scrollSpeed),
          controls: speedSlider,
        },
      ],
    },
    {
      label: t("hud.groupPlayfield"),
      targets: [
        {
          id: "playfield",
          name: t("settings.zoom"),
          description: t("hud.playfieldDesc"),
          illustration: <PlayfieldIcon kind="playfield" />,
          summary: percent(settings.playfieldScale),
          controls: playfieldControls,
        },
        {
          id: "receptor",
          name: t("hud.receptor"),
          description: t("hud.receptorDesc"),
          dragHint: t("hud.receptorDrag"),
          illustration: <PlayfieldIcon kind="receptor" />,
          summary: settings.playfieldHitPosition + " px",
          controls: () => (
            <SliderRow
              label={t("settings.hitPosition")}
              value={settings.playfieldHitPosition}
              min={MIN_HIT_POSITION}
              max={MAX_HIT_POSITION}
              step={1}
              display={settings.playfieldHitPosition + " px"}
              onChange={(playfieldHitPosition) => onPatch({ playfieldHitPosition })}
            />
          ),
        },
        {
          id: "notes",
          name: t("settings.noteHeight"),
          description: t("settings.noteHeightHint"),
          illustration: <PlayfieldIcon kind="notes" />,
          summary: percent(settings.noteHeightScale),
          controls: noteControls,
        },
      ],
    },
  ];

  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-30">
        <PlayfieldHandles
          boundsRef={playfieldBoundsRef}
          hitPosition={settings.playfieldHitPosition}
          upscroll={settings.upscroll}
          selected={selected}
          onSelect={setSelected}
          onHitPosition={(playfieldHitPosition) => onPatch({ playfieldHitPosition })}
        />
      </div>
      <LayoutPanel
        title={t("layout.editor")}
        overline={t("layout.overline")}
        groups={groups}
        selected={selected}
        onSelect={setSelected}
        onDone={onDone}
        hint={t("hud.hint")}
      />
    </>
  );
}

const ICON_TINT: Record<IconKind, () => string> = {
  scroll: accentRgbCss,
  playfield: () => "#8b93ff",
  receptor: accentRgbCss,
  notes: () => "#5eead4",
};

const GUIDE_COLUMNS = [34, 47, 60, 73, 86];

/** 面板折叠行里的小示意图：几种布局调节项的简笔图。 */
function PlayfieldIcon({ kind }: { kind: IconKind }) {
  const tint = ICON_TINT[kind]();
  let glyph;
  if (kind === "receptor") {
    glyph = <line x1={32} y1={46} x2={88} y2={46} stroke={tint} strokeWidth={3} />;
  } else if (kind === "scroll") {
    glyph = (
      <g stroke={tint} strokeWidth={3}>
        <line x1={60} y1={12} x2={60} y2={40} />
        <path d="M54 34l6 8 6-8" fill="none" />
      </g>
    );
  } else if (kind === "notes") {
    glyph = (
      <g fill={tint}>
        <rect x={36} y={22} width={10} height={7} rx={2} />
        <rect x={62} y={36} width={10} height={7} rx={2} />
      </g>
    );
  } else {
    glyph = (
      <rect
        x={32}
        y={6}
        width={56}
        height={52}
        rx={3}
        fill="none"
        stroke={tint}
        strokeWidth={3}
      />
    );
  }
  return (
    <svg viewBox="0 0 120 64" className="h-full w-full" aria-hidden>
      <g stroke="rgba(255,255,255,0.12)">
        {GUIDE_COLUMNS.map((x) => (
          <line key={x} x1={x} y1={4} x2={x} y2={60} />
        ))}
      </g>
      {glyph}
    </svg>
  );
}
