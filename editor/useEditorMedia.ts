import { useSyncExternalStore } from "react";
import { media } from "../media";
import type { MediaSnapshot } from "../media";

/** Editor-local subscription to the shared media state (no main/ imports). */
export function useEditorMedia(): MediaSnapshot {
  return useSyncExternalStore((cb) => media.subscribe(cb), () => media.getSnapshot());
}
