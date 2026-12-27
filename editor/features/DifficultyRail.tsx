/** 桌面版难度列表（嵌在左侧栏里）：每行是星数（按星色着色）+ 难度名 + Rate 尾缀 + 键数，当前行用高亮和强调色竖线标出。
 *  列表最多显示约五行，超出滚动，下面的工具入口不会被挤出视野。
 *  Ciel 里这里只读：没有重命名 / 复制 / 删除菜单与多选，只保留单选切换。 */
import { useEffect, useRef } from "react";
import { useT } from "../state/index";
import { starColor } from "../lib/starRating";
import { railDifficultyLabelParts } from "../difficultyRail";

export type DifficultyRailItem = {
  id: string;
  name: string;
  keyCount: number;
  /** 计算完成前的 undefined 显示为占位短横。 */
  star?: number;
};

export function DifficultyRail({ items, activeId, onSelect }: {
  items: readonly DifficultyRailItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  // 旧 DifficultySidebar：当前难度的行始终滚进视野（短窗口/排序变化后也如此）。
  const activeRowRef = useRef<HTMLButtonElement | null>(null);
  const orderKey = items.map((item) => item.id).join(",");
  const entryCount = items.length;
  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, entryCount, orderKey]);
  return (
    <div className="ce-difficulty-list shrink-0 px-1.5 pb-1">
      <div
        role="listbox"
        aria-label={t("diffSidebar.title")}
        className="flex max-h-[calc(10rem+4px)] flex-col gap-px overflow-y-auto overflow-x-hidden"
      >
        {items.map(({ id, name, keyCount, star }) => {
          const on = id === activeId;
          const fullName = name || t("diffSidebar.unnamed");
          const parts = railDifficultyLabelParts(fullName);
          return (
            <div
              key={id}
              role="presentation"
              className={`group relative flex h-8 min-w-0 shrink-0 items-center rounded-md transition ${
                on ? "bg-white/[0.07]" : "hover:bg-white/[0.045]"
              }`}
            >
              {on && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-full bg-accent"
                />
              )}
              <button
                ref={on ? activeRowRef : undefined}
                type="button"
                role="option"
                aria-selected={on}
                title={fullName}
                onClick={() => onSelect(id)}
                className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
              >
                <span
                  className="w-8 shrink-0 text-[11px] font-bold tabular-nums"
                  style={{ color: `color-mix(in srgb, ${starColor(star ?? 0)} 45%, white)` }}
                >
                  {star === undefined ? "–" : star.toFixed(2)}
                </span>
                <span className="flex min-w-0 flex-1 items-baseline gap-1 text-xs">
                  {parts.name && (
                    <span className={`min-w-0 truncate ${on ? "font-medium text-slate-50" : "text-slate-300"}`}>
                      {parts.name}
                    </span>
                  )}
                  {parts.suffix && (
                    <span className={`shrink-0 whitespace-nowrap ${on ? "font-medium text-slate-200" : "text-slate-400"}`}>
                      {parts.suffix}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-2xs tabular-nums text-slate-500">{keyCount}K</span>
              </button>
              {/* 旧行尾的 ··· 操作按钮在只读预览没有动作可做：保留同宽的占位，列宽与她的一致。 */}
              <span aria-hidden="true" className="h-6 w-6 shrink-0" />
            </div>
          );
        })}
      </div>
    </div>
  );
}