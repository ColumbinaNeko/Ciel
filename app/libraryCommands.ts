/** 曲库命令面板的数据与纯过滤逻辑（不依赖 React，便于单测）。 */
export type LibraryCommand = {
  id: string;
  title: string;
  hint?: string;
  keywords?: string[];
  run: () => void;
};

export function filterLibraryCommands(commands: readonly LibraryCommand[], query: string): LibraryCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands.slice();
  return commands.filter((cmd) =>
    (cmd.title + " " + (cmd.hint ?? "") + " " + (cmd.keywords ?? []).join(" ")).toLowerCase().includes(q),
  );
}
