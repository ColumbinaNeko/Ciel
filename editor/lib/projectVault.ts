/** 版本历史（旧桌面版快照）在浏览器只读编辑器里没有存储后端：返回空列表。 */
export async function projectHistory(_storageKey: string): Promise<{ stamp: string; label?: string; savedAt?: number }[]> {
  return [];
}
