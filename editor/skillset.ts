/** 技能分布图使用的六个流派键，顺序与 SkillsetGraph 的图例一致。 */
export type SkillsetKey = "stream" | "jumpstream" | "handstream" | "jackspeed" | "chordjack" | "technical";
export const SKILLSET_KEYS: SkillsetKey[] = ["stream", "jumpstream", "handstream", "jackspeed", "chordjack", "technical"];
export type SkillsetPoint = { startSec: number; endSec: number; values: Record<SkillsetKey, number> };

/** 流派显示名；键数多于 4 时用更通用的叫法。 */
export function skillsetLabel(key: SkillsetKey, keyCount: number): string {
  const labels: Record<SkillsetKey, string> = { stream: "Stream", jumpstream: "Jumpstream", handstream: "Handstream", jackspeed: "Jackspeed", chordjack: "Chordjack", technical: "Technical" };
  if (keyCount > 4 && key === "jumpstream") return "Chordstream";
  if (keyCount > 4 && key === "handstream") return "Brackets";
  return labels[key];
}
