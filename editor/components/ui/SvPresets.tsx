/** SV 常用值一键预设。 */
import { SV_PRESETS } from "../../lib/sv";
import { formatUiNumber } from "../../lib/formatUiNumber";

export function SvPresets({ value, onPick }: { value: number; onPick: (sv: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {SV_PRESETS.map((sv) => {
        const active = Math.abs(value - sv) < 1e-6;
        return (
          <button
            key={sv}
            type="button"
            aria-pressed={active}
            onClick={() => onPick(sv)}
            className={"h-7 rounded-md border px-2 text-[11px] tabular-nums transition duration-[var(--ce-motion-quick)] " + (active ? "border-accent/50 bg-accent/15 text-slate-50" : "border-white/[0.07] bg-white/[0.03] text-slate-300 hover:border-white/[0.12] hover:bg-white/[0.06] hover:text-slate-100")}
          >
            {formatUiNumber(sv)}×
          </button>
        );
      })}
    </div>
  );
}
