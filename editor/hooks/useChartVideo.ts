import { useEffect, useMemo, useState } from "react";
import { assetUrl, isDesktop, loadLibraryInfo } from "../../app/capabilities";
import { hashLibraryRoot } from "../../app/setIdentity";
import { chartVideo } from "../lib/chartVideo";

type Clip = { name: string; url: string; offsetMs: number };

export function useChartVideo(text: string | null, folder: string, libraryId: string, override: Clip | null) {
  const [enabled, setEnabled] = useState(true);
  const event = useMemo(() => chartVideo(text), [text]);
  const name = override?.name ?? event?.name;
  const key = useMemo(() => ({ name, folder, libraryId, url: override?.url }), [name, folder, libraryId, override?.url]);
  const [state, setState] = useState<{ key: typeof key; url: string; video: HTMLVideoElement; failed: boolean }>();
  useEffect(() => {
    if (!key.name) { setState(undefined); return; }
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.hidden = true;
    let disposed = false, url = "", objectUrl = "";
    let worker: Worker | undefined;
    const publish = (failed: boolean) => {
      if (!disposed) setState({ key, url, video, failed });
    };
    const fail = () => { worker?.terminate(); publish(true); };
    video.onerror = () => {
      if (disposed) return;
      if (!key.name?.toLowerCase().endsWith(".avi") || worker) return fail();
      try {
        worker = new Worker(new URL("../lib/aviPreview.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }) => {
          worker?.terminate();
          if (disposed || !data) return fail();
          objectUrl = URL.createObjectURL(data);
          video.src = objectUrl;
        };
        worker.onerror = fail;
        worker.postMessage(url);
      } catch { fail(); }
    };
    void (async () => {
      if (key.url) url = key.url;
      else if (isDesktop()) {
        const { root } = await loadLibraryInfo();
        if (disposed) return;
        if (!root || (key.libraryId && hashLibraryRoot(root) !== key.libraryId)) return fail();
        url = assetUrl([root.replace(/[\\/]+$/, ""), folder, key.name].join("/"));
      } else {
        url = "/api/assets/" + [folder, ...key.name!.split("/")].map(encodeURIComponent).join("/");
      }
      // Keep the original URL for export even when preview is off.
      if (enabled) video.src = url;
      publish(false);
    })().catch(fail);
    return () => {
      disposed = true;
      worker?.terminate();
      video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key, enabled]);
  const current = state?.key === key ? state : null;
  return {
    clip: override ?? (event ? { ...event, url: current?.url ?? "" } : null),
    enabled, setEnabled,
    element: enabled && current && !current.failed ? current.video : null,
    failed: enabled && !!current?.failed,
  };
}
