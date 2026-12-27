/** 全局设置对共享播放器的副作用：主音量 / 失焦降量、preservesPitch，以及播放条音量滑杆回写主音量。
 *  设置 store 留在 shared/settings.ts 不碰 media，这里由 App 挂载一次。 */
import { media } from "../media";
import { getCielSettings, subscribeCielSettings, updateCielSettings } from "../shared/settings";
import type { CielSettings } from "../shared/settingsSchema";

let installed = false;
let windowFocused = true;
let documentHidden = false;
let lastAppliedVolume = -1;

function isFocused(): boolean {
  return windowFocused && !documentHidden;
}

function syncMedia(settings: CielSettings): void {
  const effective = isFocused() ? settings.masterVolume : settings.masterVolume * settings.unfocusedVolume;
  lastAppliedVolume = effective;
  media.setVolume(effective);
  media.setPreservesPitch(settings.keepPitchWhenSlowed);
}

/** 挂载全局设置对共享播放器的副作用（幂等）。 */
export function installSettingsMediaSync(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  documentHidden = typeof document !== "undefined" && document.hidden;
  window.addEventListener("blur", () => { windowFocused = false; syncMedia(getCielSettings()); });
  window.addEventListener("focus", () => { windowFocused = true; syncMedia(getCielSettings()); });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      documentHidden = document.hidden;
      if (!documentHidden) windowFocused = true;
      syncMedia(getCielSettings());
    });
  }
  // 播放条自带的音量滑杆直接改 media。聚焦期间若外部改了音量，把它认作新的主音量回写设置。
  media.subscribe(() => {
    if (!isFocused()) return;
    const volume = media.getSnapshot().volume;
    if (Math.abs(volume - lastAppliedVolume) < 0.0001) return;
    lastAppliedVolume = volume;
    updateCielSettings({ masterVolume: volume });
  });
  subscribeCielSettings(() => syncMedia(getCielSettings()));
  syncMedia(getCielSettings());
}
