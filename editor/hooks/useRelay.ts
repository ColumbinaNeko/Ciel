import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** Relay 的发布源：曲库时由 App 写入选中的难度，编辑器挂载期间由 EditorShell 覆盖为当前编辑文档。 */
export type RelayInput = {
  id: string;
  serialize: () => string | null;
  background: string;
  time: () => number;
  length: number;
  playing: boolean;
};
export type RelaySource = { current: RelayInput };

// Only publish a raster preview of an already accessible local editor image.
async function preview(url: string, signal: AbortSignal): Promise<string> {
  if (!url || !/^(blob:|data:image\/|ciel:|https?:\/\/ciel\.localhost\/)/i.test(url)) return "";
  const response = await fetch(url, { signal });
  if (!response.ok) return "";
  const blob = await response.blob();
  signal.throwIfAborted();
  const image = await createImageBitmap(blob);
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / image.width, 720 / image.height);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    try { return canvas.toDataURL("image/jpeg", 0.85).split(",")[1]; }
    finally { canvas.width = canvas.height = 0; }
  } finally { image.close(); }
}

export function useRelay(source: RelaySource, autoStart: boolean, port: number, onFail: (message: string) => void) {
  const [enabled, setEnabled] = useState(autoStart);
  // D10：设置页切换 autoStart 后即时生效，而不只是当首次挂载的初始值。
  useEffect(() => { setEnabled(autoStart); }, [autoStart]);
  const changed = useRef(0);
  const failRef = useRef(onFail);
  useEffect(() => { failRef.current = onFail; });
  useEffect(() => {
    if (!enabled) return;
    let alive = true, busy = false, lastId: string | undefined, lastText = "";
    let sent = -1, lastUrl: string | undefined, pendingImage: string | undefined;
    let previewing = false;
    let loader: AbortController | undefined;
    const publish = async () => {
      if (busy || !alive) return;
      busy = true;
      try {
        const current = source.current;
        const clear = lastId !== current.id;
        if (clear) { lastId = current.id; sent = -1; lastText = ""; lastUrl = undefined; }
        const url = current.id ? current.background : "";
        if (lastUrl !== url) {
          lastUrl = url;
          loader?.abort();
          loader = undefined;
          pendingImage = "";
          previewing = false;
          if (url) {
            const controller = new AbortController();
            loader = controller;
            previewing = true;
            const signal = controller.signal;
            void preview(url, signal).then((data) => {
              if (signal.aborted) return;
              previewing = false;
              pendingImage = data || "";
            }).catch(() => {
              if (signal.aborted) return;
              previewing = false;
              pendingImage = "";
            });
          }
        }
        let text: string | undefined;
        // 背景图转码完成前先不发新谱面的文本：MMA 只在谱面身份变化时抓一次背景，
        // 若谱面先到、图片后到，它会拿到 404 且不再重试（看起来就是随机丢 bg）。
        if (!previewing && current.id && (clear || (sent !== changed.current && Date.now() - changed.current >= 350))) {
          const next = current.serialize();
          if (next !== null) {
            sent = changed.current;
            if (lastText !== next) { text = next; lastText = next; }
          }
        }
        // rate 恒 1：发布的文本与 live/length 都是已按 Rate 难度缩放好的谱面时间，
        // 若把编辑器试听倍率（25/50/75%）当 DT/HT 发给 MMA，MMA 会再除一次速率并
        // 按 HT/DT 重算谱面，BPM/时长/估算与进度都会错。
        const update = { port, clear, text, image: pendingImage, live: Math.max(0, Math.round(current.time())),
          length: Math.max(0, Math.round(current.length)), playing: current.playing, rate: 1 };
        pendingImage = undefined;
        await invoke("ciel_relay", { update });
      } catch (error) {
        if (alive) { setEnabled(false); failRef.current(String(error)); }
      } finally { busy = false; }
    };
    void publish();
    const timer = window.setInterval(publish, 100);
    return () => {
      alive = false;
      loader?.abort();
      clearInterval(timer);
      void invoke("ciel_relay", { update: null }).catch(console.error);
    };
  }, [enabled, source, port]);
  return { enabled, toggle: () => setEnabled(v => !v), changed };
}
