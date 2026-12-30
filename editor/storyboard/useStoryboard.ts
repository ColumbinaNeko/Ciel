import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { assetUrl, isDesktop, loadLibraryInfo } from "../../app/capabilities";
import { hashLibraryRoot } from "../../app/setIdentity";
import { parseStoryboard } from "./script";
import { Storyboard } from "./scene";

async function load(folder: string, id: string, signal: AbortSignal) {
  if (isDesktop()) {
    const { root } = await loadLibraryInfo();
    if (!root || (id && hashLibraryRoot(root) !== id)) throw Error("library changed");
    const text = await invoke<string | null>("ciel_load_storyboard", { folder }).catch(() => undefined);
    return { text, url: (path: string) => assetUrl([root.replace(/[\\/]+$/, ""), folder, path].join("/")) };
  }
  const text = await fetch("/api/storyboard?folder=" + encodeURIComponent(folder), { signal })
    .then(async response => response.ok ? await response.json() as string | null : undefined)
    .catch(() => undefined);
  return {
    text,
    url: (path: string) => "/api/assets/" + [folder, ...path.split("/")].map(encodeURIComponent).join("/"),
  };
}

export function useStoryboard(folder: string, id: string, source: string | null) {
  const key = useMemo(() => ({ folder, id }), [folder, id]);
  const [external, setExternal] = useState<{
    key: typeof key;
    result: Awaited<ReturnType<typeof load>> | null;
  }>();
  const [enabled, setEnabled] = useState(true);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!folder) return;
    const controller = new AbortController();
    void load(folder, id, controller.signal)
      .catch(() => null)
      .then((result) => {
        if (!controller.signal.aborted) setExternal({ key, result });
      });
    return () => controller.abort();
  }, [key]);
  const resource = external?.key === key ? external.result : undefined;
  const script = useMemo(
    () => (source && resource ? parseStoryboard(resource.text ?? "", source) : null),
    [source, resource],
  );
  const scene = useMemo(
    () =>
      enabled && script?.objects.length && resource
        ? new Storyboard(script.objects, resource.url, () => setMissing(true))
        : null,
    [enabled, script, resource],
  );
  useEffect(() => {
    setMissing(false);
    return () => scene?.clear();
  }, [scene]);
  return {
    scene: enabled ? scene : null,
    enabled,
    setEnabled,
    count: script?.objects.length ?? 0,
    partial: missing || (resource !== undefined && resource?.text === undefined) || !!script?.skipped,
  };
}
