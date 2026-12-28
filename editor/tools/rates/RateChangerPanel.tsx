/** Rate 工具面板：0.5–2.0x 可调，换算目标 BPM；
 *  音频引擎没有 playbackRate 接口时明确标注试听保持原速；「创建难度」交给外层在内存中生成新难度并返回提示。
 *  视觉外壳：卡片 / 滑块 / 输入框 / 按钮的组合。 */
import { useEffect, useState } from "react";
import type { KeyboardEvent } from "react";
import { Slider, Toggle, Button } from "../../components/ui/Controls";
import { useT } from "../../state/index";
import type { RatePreview } from "../base";
import { rateDifficultyName } from "../../osuEdit";

const fieldClass =
  "min-w-0 h-7 rounded-md ce-tool-field px-1.5 text-center text-sm tabular-nums text-slate-100 ring-1 ring-inset outline-none transition ring-white/[0.08]";
const MIN_RATE = 0.5;
const MAX_RATE = 2;
const RATE_STEP = 0.05;

/** 仅滑条分档吸附到 0.05；手动输入倍率/目标 BPM 用精确倍率（只做 0.5–2 范围钳制）。 */
const clampRange = (value: number): number => Math.min(MAX_RATE, Math.max(MIN_RATE, value));
const formatRate = (value: number): string => value.toFixed(2);

export type RateChangerPanelProps = {
  open: boolean;
  difficultyName: string;
  bpm: number | null;
  /** 当前难度的累计倍率（在 1.20x 上再乘 1.25x 时预览名应为 1.50x）。 */
  rateScale?: number;
  existingNames?: readonly string[];
  /** 创建一份仅存在内存中的变速难度；返回给面板显示的结果提示。 */
  onCreate?: (rate: number) => string | null;
  /** 试听只通过编辑器接管播放，不直接写 media；关闭/卸载时传 null 归还底部速度控件。 */
  onPreviewChange?: (preview: RatePreview | null) => void;
  /** 共享音频引擎是否提供倍率接口；目前 Ciel media 未提供，默认 false 并在 UI 标注。 */
  audioRateSupported?: boolean;
};

export function RateChangerPanel({ open, difficultyName, bpm, rateScale = 1, existingNames, onCreate, onPreviewChange, audioRateSupported = false }: RateChangerPanelProps) {
  const t = useT();
  const [keepPitch, setKeepPitch] = useState(true);
  const [rate, setRate] = useState(1);
  const [rateText, setRateText] = useState("1.00");
  const [bpmText, setBpmText] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  useEffect(() => {
    setRate(1);
    setRateText("1.00");
    setBpmText(bpm && bpm > 0 ? String(Math.round(bpm * 100) / 100) : "");
  }, [difficultyName, bpm]);
  useEffect(() => {
    if (open) setFeedback(null);
  }, [open]);
  useEffect(() => {
    if (!audioRateSupported || !open) { onPreviewChange?.(null); return; }
    onPreviewChange?.({ rate, keepPitch });
  }, [rate, keepPitch, open, audioRateSupported, onPreviewChange]);
  useEffect(() => () => { onPreviewChange?.(null); }, [onPreviewChange]);
  if (!open) return null;
  const baseBpm = bpm && bpm > 0 ? Math.round(bpm * 100) / 100 : 0;
  const targetBpm = baseBpm > 0 ? Math.round(baseBpm * rate * 100) / 100 : 0;
  const scale = Number.isFinite(rateScale) && rateScale > 0 ? rateScale : 1;
  const effectiveRate = Math.round(rate * scale * 1e6) / 1e6;
  // 预览名与实际创建共用 rateDifficultyName（输入倍率 × 当前累计倍率），不再只显示单次倍率。
  const namePreview = rateDifficultyName(difficultyName, effectiveRate, existingNames);
  const outsideLimit = effectiveRate < MIN_RATE || effectiveRate > MAX_RATE;
  const neutral = Math.abs(rate - 1) < 1e-9;
  const applyRate = (next: number, snap: boolean): void => {
    const clamped = clampRange(snap ? Math.round(next / RATE_STEP) * RATE_STEP : next);
    setRate(clamped);
    setRateText(formatRate(clamped));
    setBpmText(baseBpm > 0 ? String(Math.round(baseBpm * clamped * 100) / 100) : "");
    setFeedback(null);
  };
  const onRateInput = (raw: string): void => {
    setRateText(raw);
    setFeedback(null);
    const value = Number(raw);
    if (raw.trim() !== "" && Number.isFinite(value) && value >= MIN_RATE && value <= MAX_RATE) {
      setRate(clampRange(value));
      setBpmText(baseBpm > 0 ? String(Math.round(baseBpm * value * 100) / 100) : "");
    }
  };
  const applyBpm = (): void => {
    const value = Number(bpmText);
    if (!(baseBpm > 0) || bpmText.trim() === "" || !Number.isFinite(value) || value <= 0) { setBpmText(targetBpm > 0 ? String(targetBpm) : ""); return; }
    // 输入目标 BPM 按精确倍率换算（如 250/244），不吸附到 0.05。
    applyRate(value / baseBpm, false);
  };
  const normalizeInput = (): void => {
    const value = Number(rateText);
    if (rateText.trim() !== "" && Number.isFinite(value)) applyRate(clampRange(value), false);
    else { setRate(1); setRateText("1.00"); setBpmText(baseBpm > 0 ? String(baseBpm) : ""); }
  };
  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") { event.preventDefault(); normalizeInput(); }
  };
  return (
    <div className="rate-panel-reveal shrink-0" data-open={open}>
      <div className="mx-1.5 mb-2 rounded-lg bg-white/[0.04] p-3 ring-1 ring-inset ring-white/[0.08] rate-panel-in">
        <div className="mb-2.5 flex items-baseline justify-between">
          <span className="text-xs font-semibold text-slate-300">{t("rate.title")}</span>
          <span className="font-display text-lg font-bold tabular-nums leading-none text-slate-50">{formatRate(rate)}x</span>
        </div>

        <Slider
          min={MIN_RATE}
          max={MAX_RATE}
          step={RATE_STEP}
          value={rate}
          onChange={(next) => applyRate(next, true)}
          aria-label={t("rate.rate")}
          aria-valuetext={formatRate(rate) + "x"}
        />

        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="text-sm font-medium text-slate-500">×</span>
          <input
            value={rateText}
            inputMode="decimal"
            aria-label={t("rate.rateValue")}
            onChange={(event) => onRateInput(event.target.value)}
            onBlur={normalizeInput}
            onKeyDown={onInputKeyDown}
            className={`w-[3.5rem] ${fieldClass}`}
          />
          <input
            value={baseBpm > 0 ? bpmText : ""}
            readOnly={baseBpm <= 0}
            inputMode="decimal"
            aria-label={t("rate.targetBpm")}
            onChange={(event) => { setBpmText(event.target.value); setFeedback(null); }}
            onBlur={applyBpm}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyBpm(); } }}
            className={`flex-1 ${fieldClass}`}
          />
          <span className="text-2xs font-medium text-slate-500">BPM</span>
        </div>

        <label
          title={t("rate.preservePitch")}
          className="mt-2 flex min-h-7 cursor-pointer items-center justify-between gap-2 text-xs text-slate-400"
        >
          {t("rate.preservePitch")}
          <Toggle size="sm" checked={keepPitch} onChange={setKeepPitch} aria-label={t("rate.preservePitch")} />
        </label>

        <div className="mt-2.5 flex flex-col gap-1 border-t border-white/[0.06] pt-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap text-slate-400">{t("rate.source")}</span>
            <span className="min-w-0 truncate font-medium text-slate-200" title={difficultyName}>{difficultyName}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap text-slate-400">BPM</span>
            <span className="min-w-0 truncate tabular-nums text-slate-400">{baseBpm > 0 ? baseBpm : "—"} <span className="text-slate-600">→</span> <span className="font-medium text-slate-200">{targetBpm > 0 ? targetBpm : "—"}</span></span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap text-slate-400">{t("common.name")}</span>
            <span className="min-w-0 truncate font-medium text-slate-200" title={namePreview}>{namePreview}</span>
          </div>
        </div>

        <Button
          variant="accent"
          size="sm"
          disabled={!onCreate || neutral || outsideLimit}
          onClick={() => setFeedback(onCreate ? onCreate(rate) : null)}
          title={outsideLimit ? t("shell.rateLimit") : !onCreate ? t("rate.createUnavailable") : neutral ? t("rate.neutralDisabled") : t("rate.createTitle")}
          className="mt-2.5 w-full disabled:bg-white/[0.06] disabled:text-slate-400"
        >
          {t("rate.create")}
        </Button>

        {outsideLimit && <p role="status" className="mt-1.5 text-center text-xs text-amber-300">{t("shell.rateLimit")}</p>}
        {!outsideLimit && feedback && <p role="status" className="mt-1.5 break-words text-center text-[10.5px] leading-relaxed text-emerald-300">{feedback}</p>}
        <p className="mt-2 px-0.5 text-[10.5px] leading-relaxed text-slate-500">{t("rate.audioWarning")}</p>
      </div>
    </div>
  );
}
