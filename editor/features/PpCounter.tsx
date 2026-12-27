/** Speed & max-PP plate: playback-rate chips (25/50/75/100%) and the max achievable pp for the live chart. */
import { useDeferredValue, useMemo } from "react";
import type { ManiaNote } from "../types";
import { computeStarRating } from "../lib/starRating";
import { maniaMaxPP } from "../lib/performance";
import { t } from "../i18n/core";

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1] as const;

export type PpCounterProps = {
  notes: readonly ManiaNote[];
  keyCount: number;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  rightOffset?: number;
  /** 放进传输条同一行（不绝对定位）。 */
  embedded?: boolean;
  /** 变速面板试听期间禁用底部速度选择（两者互斥）。 */
  disabled?: boolean;
};

export function PpCounter({ notes, keyCount, playbackRate, onPlaybackRateChange, rightOffset, embedded = false, disabled = false }: PpCounterProps) {
  const deferredNotes = useDeferredValue(notes);
  const pp = useMemo(() => {
    const star = computeStarRating(deferredNotes as ManiaNote[], keyCount);
    return maniaMaxPP(star, deferredNotes);
  }, [deferredNotes, keyCount]);
  return (
    <div className={embedded ? "ce-pp-counter ce-pp-counter-embedded" : "ce-pp-counter"} style={!embedded && rightOffset !== undefined ? { right: rightOffset, left: "auto" } : undefined} data-pp-counter="">
      <div className="ce-pp-chip">
        <span className="ce-pp-label">{t("pp.speed")}</span>
        <div className="ce-pp-rates">
          {PLAYBACK_RATES.map((rate) => {
            const on = Math.abs(playbackRate - rate) < 0.001;
            return (
              <button
                key={rate}
                type="button"
                disabled={disabled}
                onClick={() => onPlaybackRateChange(rate)}
                aria-pressed={on}
                className={"ce-pp-rate" + (on ? (rate < 1 ? " is-slow" : " is-on") : "")}
              >
                {Math.round(rate * 100)}%
              </button>
            );
          })}
        </div>
      </div>
      <div className="ce-pp-chip ce-pp-value-chip">
        <div className="ce-pp-value-row">
          <span className="ce-pp-number">{Math.round(pp)}</span>
          <span className="ce-pp-unit">pp</span>
        </div>
        <span className="ce-pp-caption">{t("pp.maxSs")}</span>
      </div>
    </div>
  );
}
