/** 时序页：只做时间点 / BPM 校准的单一工作台；SV 编辑已从时序拆出，后续独立成 SV Lab。 */
import type { ComponentProps } from "react";
import { TimingModal } from "./TimingModal";
import { CoverBackdrop } from "./CoverBackdrop";
import { useT } from "../state/index";

type TimingProps = Omit<ComponentProps<typeof TimingModal>, "open" | "onClose" | "inline">;

export function TimingView({ onClose, timing, setupOpen = false, backgroundUrl, dimBackground = 0, backgroundBlur = 0 }: {
  /** 保留旧调用方的页签参数（SV 面板不再随展示）。 */
  tab?: "timing" | "sv";
  onTab?: (tab: "timing" | "sv") => void;
  onClose: () => void;
  timing: TimingProps;
  /** 右侧谱面设置栏展开时给它让出宽度。 */
  setupOpen?: boolean;
  backgroundUrl?: string | null;
  dimBackground?: number;
  backgroundBlur?: number;
}) {
  const t = useT();
  return (
    <div className="timing-view view-enter absolute inset-0 z-40 flex overflow-hidden bg-ink-950 text-slate-100">
      {/* 和编辑器 / 设计页用同一个 dimBackground 值、同样不叠 extraDim，三处背景暗度一致。 */}
      {backgroundUrl && <CoverBackdrop url={backgroundUrl} dimBackground={dimBackground} backgroundBlur={backgroundBlur} extraDim={0} className="pointer-events-none absolute inset-0 h-full w-full" />}
      <div className={"relative flex h-full min-h-0 w-full justify-center overflow-hidden p-3 " + (setupOpen ? "pr-[24.5rem]" : "")}>
        <section className="timing-sheet app-card-rail relative z-10 flex h-full flex-col overflow-hidden">
          <header className="flex shrink-0 items-center gap-3 border-b border-white/[0.06] px-6 py-4">
            <span className="h-2 w-2 rounded-full bg-accent"></span>
            <h2 className="text-[17px] font-semibold tracking-wide text-slate-50">{t("timing.viewTitle")}</h2>
          </header>
          <div className="min-h-0 flex-1">
            <TimingModal open inline split onClose={onClose} {...timing} />
          </div>
        </section>
      </div>
    </div>
  );
}
