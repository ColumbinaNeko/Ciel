/** The slice of song time currently visible in the playfield, shared without a React render per frame. */
export type EditorViewport = { from: number; to: number; time: number };

export type EditorViewportChannel = {
  current: EditorViewport | null;
  listeners: Set<() => void>;
};

export function createEditorViewportChannel(): EditorViewportChannel {
  return { current: null, listeners: new Set<() => void>() };
}

/** Record the visible range and wake subscribers; an identical range is a no-op. */
export function publishEditorViewport(channel: EditorViewportChannel, from: number, to: number, time: number): void {
  if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(time)) return;
  const previous = channel.current;
  if (previous) {
    if (previous.from === from && previous.to === to && previous.time === time) return;
    previous.from = from;
    previous.to = to;
    previous.time = time;
  } else {
    channel.current = { from, to, time };
  }
  for (const listener of channel.listeners) listener();
}

export function subscribeEditorViewport(channel: EditorViewportChannel, listener: () => void): () => void {
  channel.listeners.add(listener);
  return () => {
    channel.listeners.delete(listener);
  };
}
