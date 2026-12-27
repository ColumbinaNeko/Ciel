/**
 * 不可变播放队列与环形步进纯函数。
 *
 * PlayQueue 在创建时一次遍历建立 items + indexByKey（key -> 下标），
 * 之后的 next/previous 只需一次 Map 查找与取模，O(1)。
 * 所有修改函数都返回新队列，不修改传入的队列；无变化时返回原引用。
 */
export type QueueDirection = "next" | "previous";

export type PlayQueue<T extends { id: string }> = {
  /** 去重后的曲目顺序；同一引用即表示顺序与成员未变。 */
  readonly items: readonly T[];
  /** key -> items 下标；key 由 keyOf 生成（默认取 id）。与 items 一一对应。 */
  readonly indexByKey: ReadonlyMap<string, number>;
  /** 当前曲目的 key；null 表示未定位（或当前曲目不在队列中）。 */
  readonly currentKey: string | null;
  /** 生成稳定 key 的函数；默认取 item.id。与队列绑定，后续纯函数都复用它。 */
  readonly keyOf: (item: T) => string;
};

/** 步进结果：item 为落点曲目（空队列时为 null），queue 的 currentKey 已指向它。 */
export type QueueStep<T extends { id: string }> = {
  item: T | null;
  queue: PlayQueue<T>;
};

function idOf<T extends { id: string }>(item: T): string {
  return item.id;
}

/**
 * 创建队列：单次遍历去重（同 key 保留首次出现的条目），并建好 indexByKey。
 * 不修改输入数组。初始 currentKey 为 null，用 withQueueCurrent 定位。
 */
export function createPlayQueue<T extends { id: string }>(
  items: readonly T[] = [],
  keyOf: (item: T) => string = idOf,
): PlayQueue<T> {
  const unique: T[] = [];
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const key = keyOf(item);
    if (indexByKey.has(key)) continue;
    indexByKey.set(key, unique.length);
    unique.push(item);
  }
  return { items: unique, indexByKey, currentKey: null, keyOf };
}

/** 返回把 currentKey 设为 key 的新队列；key 为 null 或不在队列时 currentKey 归 null。无变化时返回原引用。 */
export function withQueueCurrent<T extends { id: string }>(queue: PlayQueue<T>, key: string | null): PlayQueue<T> {
  const nextKey = key !== null && queue.indexByKey.has(key) ? key : null;
  return nextKey === queue.currentKey ? queue : { ...queue, currentKey: nextKey };
}

/** O(1) 读取当前曲目；未定位时为 null。 */
export function getQueueCurrent<T extends { id: string }>(queue: PlayQueue<T>): T | null {
  if (queue.currentKey === null) return null;
  const index = queue.indexByKey.get(queue.currentKey);
  return index === undefined ? null : queue.items[index];
}

/**
 * 环形步进（不修改原队列）：
 * - currentKey 有效时 next 取后一项、previous 取前一项；队首的 previous 是队尾，队尾的 next 是队首；单元素队列回到自身。
 * - currentKey 为 null 或不在队列时：next 从队首开始，previous 从队尾开始。
 * - 空队列返回 { item: null, queue }（原引用）。
 * 复杂度 O(1)：一次 Map.get + 取模 + 一次数组下标访问；仅当前项改变时新建一个浅包装对象。
 */
export function stepQueueItem<T extends { id: string }>(queue: PlayQueue<T>, direction: QueueDirection): QueueStep<T> {
  const length = queue.items.length;
  if (length === 0) return { item: null, queue };
  const currentIndex = queue.currentKey === null ? -1 : (queue.indexByKey.get(queue.currentKey) ?? -1);
  const index =
    currentIndex === -1
      ? direction === "next"
        ? 0
        : length - 1
      : (currentIndex + (direction === "next" ? 1 : -1) + length) % length;
  const item = queue.items[index];
  const nextKey = queue.keyOf(item);
  return { item, queue: nextKey === queue.currentKey ? queue : { ...queue, currentKey: nextKey } };
}

/**
 * 去重加队首：把 item 放到队首；同 key 的旧条目（若有）从原位置移除。
 * currentKey 不变（若被移动的正是当前曲目，它仍以同一 key 指向现在位于队首的条目）。
 * item 已在队首且是同一对象引用时返回原队列。复杂度 O(n)（顺序变了，必须重建下标）。
 */
export function pushQueueFront<T extends { id: string }>(queue: PlayQueue<T>, item: T): PlayQueue<T> {
  const key = queue.keyOf(item);
  const existing = queue.indexByKey.get(key);
  if (existing === 0 && queue.items[0] === item) return queue;

  const items: T[] = [item];
  const indexByKey = new Map<string, number>([[key, 0]]);
  for (let i = 0; i < queue.items.length; i++) {
    if (i === existing) continue;
    const old = queue.items[i];
    indexByKey.set(queue.keyOf(old), items.length);
    items.push(old);
  }
  return { items, indexByKey, currentKey: queue.currentKey, keyOf: queue.keyOf };
}

/**
 * 就地替换同 key 的条目（保持位置与 currentKey）；key 不在队列或对象引用相同时返回原队列。
 * 用于在「从队列播放」时把条目的元数据刷新为最新传入的 track。复杂度 O(n)（复制数组以保持不可变）。
 */
export function updateQueueItem<T extends { id: string }>(queue: PlayQueue<T>, item: T): PlayQueue<T> {
  const index = queue.indexByKey.get(queue.keyOf(item));
  if (index === undefined || queue.items[index] === item) return queue;
  const items = queue.items.slice();
  items[index] = item;
  return { ...queue, items };
}
