import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import JSZip from "jszip";
const require = createRequire(import.meta.url);
const esbuild = require("esbuild");
const dir = mkdtempSync(join(tmpdir(), "ciel-audit-check-"));
const root = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
esbuild.buildSync({ entryPoints: [root + "editor/render/chartImage.ts", root + "editor/render/timeline.ts", root + "editor/noteCheck.ts", root + "editor/lib/designReaders.ts", root + "editor/lib/editorClock.ts", root + "editor/lib/seekVisualClock.ts", root + "editor/useSetRatings.ts", root + "media/waveform.ts", root + "editor/lib/avcOrder.ts", root + "editor/storyboard/script.ts", root + "editor/lib/chartVideo.ts", root + "editor/lib/bookmarks.ts", root + "editor/lib/timelineKeys.ts", root + "editor/difficultyRail.ts", root + "editor/osuEdit.ts", root + "editor/osu.ts", root + "shared/backup.ts", root + "shared/chartFile.ts", root + "main/library/import.ts", root + "editor/lib/saveEditedSet.ts", root + "shared/convert.ts", root + "editor/lib/rateId.ts", root + "editor/versionStore.ts", root + "app/capabilities.ts", root + "app/setIdentity.ts", root + "app/libraryRoot.ts", root + "app/recentActivity.ts", root + "app/storage.ts", root + "app/projectRepository.ts", root + "editor/lib/documentHistory.ts", root + "editor/lib/documentCollect.ts", root + "editor/editStore.ts", root + "editor/lib/keyMapping.ts", root + "editor/lib/chartExport.ts", root + "main/mapping/zipGuards.ts", root + "shared/settingsSchema.ts", root + "app/libraryKeybinds.ts", root + "app/libraryCommands.ts", root + "app/storageLayout.ts", root + "editor/lib/sv.ts", root + "editor/lib/snapState.ts", root + "editor/lib/snapPresets.ts", root + "editor/lib/referenceSnapshot.ts", root + "editor/lib/referenceDifficulty.ts", root + "editor/lib/projectSnapshot.ts", root + "editor/lib/editorKeybinds.ts", root + "shared/keyboardScope.ts", root + "editor/lib/playbackRate.ts", root + "editor/lib/timing.ts"], bundle: true, format: "esm", platform: "node", outdir: dir, entryNames: "[name]", logLevel: "silent" });
const railLabels = await import(pathToFileURL(join(dir, "difficultyRail.js")).href);
const oe = await import(pathToFileURL(join(dir, "osuEdit.js")).href);
const os = await import(pathToFileURL(join(dir, "osu.js")).href);
const bk = await import(pathToFileURL(join(dir, "backup.js")).href);
const im = await import(pathToFileURL(join(dir, "import.js")).href);
const sv = await import(pathToFileURL(join(dir, "saveEditedSet.js")).href);
const identity = await import(pathToFileURL(join(dir, "setIdentity.js")).href);
const cv = await import(pathToFileURL(join(dir, "convert.js")).href);
const libSettings = await import(pathToFileURL(join(dir, "settingsSchema.js")).href);
const libKeys = await import(pathToFileURL(join(dir, "libraryKeybinds.js")).href);
const libCmdsMod = await import(pathToFileURL(join(dir, "libraryCommands.js")).href);
const storeLayout = await import(pathToFileURL(join(dir, "storageLayout.js")).href);
const playbackRateMod = await import(pathToFileURL(join(dir, "playbackRate.js")).href);
const timingLib = await import(pathToFileURL(join(dir, "timing.js")).href);
let pass = 0, fail = 0; const ok = (c, name) => { if (c) pass++; else { fail++; console.error("FAIL", name); } };
esbuild.buildSync({ entryPoints: [root + "app/releaseCheck.ts"], format: "esm", outdir: dir });
const { newerRelease, checkRelease } = await import(pathToFileURL(join(dir, "releaseCheck.js")).href);
{
  esbuild.buildSync({ entryPoints: [root + "app/devDiagnostics.ts"], bundle: true, platform: "node", format: "esm", outdir: dir });
  const debug = await import(pathToFileURL(join(dir, "devDiagnostics.js")).href);
  const originalWindow = globalThis.window;
  const originalWarn = console.warn;
  globalThis.window = new EventTarget();
  const stop = debug.installDiagnostics();
  try {
    debug.installDiagnostics();
    const emit = (type, props) => window.dispatchEvent(Object.assign(new Event(type), props));
    const error = new TypeError("private chart");
    error.stack = "TypeError: private chart\n at http://localhost:5174/editor/EditorShell.tsx?token=private:18:7";
    emit("error", { error });
    emit("unhandledrejection", { reason: "private folder" });
    emit("ciel:dev-seek", { detail: 1234.5 });
    const data = JSON.stringify(debug.diagnostics());
    ok(!data.includes("private") && data.includes("EditorShell.tsx:18:7"), "dev diagnostics retain code locations without arbitrary messages or queries");
    ok(debug.diagnostics().events.length === 4 && data.includes("1235 ms"), "dev listeners register once and log seek targets");
    for (let i = 0; i < 103; ++i) debug.markEvent();
    ok(debug.diagnostics().events.length === 100 && debug.diagnostics().events.every(e => e.event === "marker"), "dev event history evicts old entries");
    const debugIds = debug.diagnostics().events.map(e => e.id);
    ok(debugIds.length === 100 && debugIds.every((v, i) => typeof v === "number" && (i === 0 || v === debugIds[i - 1] + 1)), "G6: debug events keep consecutive unique monotonic ids after eviction");
    debug.clearEvents();
    stop();
    emit("error", { error });
    ok(!debug.diagnostics().events.length && console.warn === originalWarn, "dev logger clears and releases listeners and console hooks");
  } finally {
    stop();
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
}
const releaseAsset = tag_name => ({ tag_name, assets: [{ name: "Ciel.exe" }] });
ok(newerRelease("1.0.0-alpha.2", [{tag_name: "v1.0.0-alpha.3", assets: [{name:"Ciel-Setup.exe"}]}]) === "v1.0.0-alpha.3", "recognise installer-only test releases");
ok(newerRelease("1.0.0-alpha.2", ["v1.0.0-alpha.10", "v1.0.0-alpha.9"].map(releaseAsset)) === "v1.0.0-alpha.10", "release comparison uses numeric prerelease order");
ok(newerRelease("1.0.0-beta.9", [releaseAsset("v1.0.0"),releaseAsset("v1.0.0-rc.2")]) === "v1.0.0", "stable release wins over rc");
ok(newerRelease("1.0.0", [releaseAsset("v1.0.0"), { ...releaseAsset("v2.0.0"), draft: true }, { tag_name: "v3.0.0" }, releaseAsset("invalid")]) === null, "skip drafts, unsupported tags and missing executables");
// G10：更新检查区分“确实无更新”与“全部过滤 / 无法解析”，并宽容匹配资产名。
ok(checkRelease("1.0.0", [releaseAsset("v1.0.0")])?.status === "current", "G10: checkRelease reports current when a valid parsed release is not newer");
ok(checkRelease("1.0.0", [{ ...releaseAsset("v2.0.0"), draft: true }, { tag_name: "v2.1.0", assets: [] }, releaseAsset("not-a-version")])?.status === "unparsed", "G10: all-filtered releases report unparsed instead of looking like no update");
ok(checkRelease("1.0.0", { message: "garbage" })?.status === "unparsed" && checkRelease("1.0.0", [])?.status === "unparsed", "G10: malformed or empty release payloads report unparsed");
ok(checkRelease("1.0.0", [{ tag_name: "v2.0.0", assets: [{ name: " cIeL-sEtUp.ExE " }] }])?.tag === "v2.0.0" && checkRelease("1.0.0", [{ tag_name: "v2.0.0", assets: [{ name: "ciel.exe" }] }])?.tag === "v2.0.0" && checkRelease("1.0.0", [{ tag_name: "v2.0.0", assets: [{ name: "Ciel-Setup.msi" }] }])?.status === "unparsed", "G10: release assets match Ciel-Setup.exe/Ciel.exe case-insensitively and ignore surrounding whitespace");
ok(readFileSync(root + "app/AboutDialog.tsx", "utf8").includes("checkRelease(pkg.version") && readFileSync(root + "app/AboutDialog.tsx", "utf8").includes('"unparsed"') && readFileSync(root + "app/AboutDialog.tsx", "utf8").includes("about.releaseUnparsed") && readFileSync(root + "app/i18n.ts", "utf8").includes('"about.releaseUnparsed"'), "G10: AboutDialog distinguishes unparsed release info from a true no-update result and shows a dedicated message");
const src = ["osu file format v14", "", "[General]", "AudioFilename: a.mp3", "PreviewTime: 2000", "Mode: 3", "", "[Metadata]", "Title:Test Song", "Artist:Test Artist", "Creator:Mapper", "Version:Hard", "", "[Difficulty]", "CircleSize:4", "OverallDifficulty:8", "HPDrainRate:8", "", "[TimingPoints]", "1328.614,500,4,1,0,100,1,8", "2000,-50,4,1,0,100,0,0", "", "[HitObjects]", "64,192,2000,1,0,0:0:0:0:", "448,192,2000,1,0,0:0:0:0:"].join("\n");
const chart = os.parseOsu(src);
ok(Math.abs(chart.timingPoints[0].time - 1328.614) < 1e-9, "parse keeps fractional timing time");
ok(chart.timingPoints[0].effects === 8 && chart.timingPoints[0].rawTokens?.length === 8, "parse keeps raw tokens/effects bits");
const tp = chart.timingPoints.map((p, i) => ({ id: "tp" + i, time: p.time, uninherited: p.uninherited, bpm: p.bpm ?? 120, sv: p.sv ?? 1, meter: p.meter, sampleSet: p.sampleSet ?? 1, sampleIndex: p.sampleIndex ?? 0, volume: p.volume ?? 100, kiai: p.kiai, effects: p.effects, rawTokens: p.rawTokens }));
const srcC = src.replace("[TimingPoints]", "[TimingPoints]\n// keep-me-comment");
const keptC = oe.serializeOsuText(srcC, [], 4, { timingPoints: tp });
ok(keptC.includes("// keep-me-comment"), "comments in [TimingPoints] are preserved");
const kept = oe.serializeOsuText(src, [], 4, { timingPoints: tp });
ok(kept.includes("1328.614,500,4,1,0,100,1,8"), "untouched timing row keeps fractional time and effects=8");
const kiai = oe.serializeOsuText(src, [], 4, { timingPoints: tp.map((p) => ({ ...p, kiai: true })) });
ok(kiai.includes("1328.614,500,4,1,0,100,1,9"), "kiai toggle changes only low bit (8->9)");
// 滚动速度固定按 osu!mania 规则 BPM×SV；不再有只按 SV 的分支。
const svCore = await import(pathToFileURL(join(dir, "sv.js")).href);
// 吸附控制改版：slider 固定档位、none 只隐藏网格、自由只关自动吸附，自定义 1..48。
const snapState = await import(pathToFileURL(join(dir, "snapState.js")).href);
// 参考模式增强：只读内存快照（含未保存编辑）、候选约束、主/参考交换判定与静态接线。
const refSnap = await import(pathToFileURL(join(dir, "referenceSnapshot.js")).href);
const refDiffLib = await import(pathToFileURL(join(dir, "referenceDifficulty.js")).href);
const refBase = { file: "B.osu", name: "Hard", notes: [{ id: "n1", column: 0, startTime: 1000, isHold: false }], timing: [{ id: "t1", time: 0, uninherited: true, bpm: 180, sv: 1, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100, kiai: false }], preview: 2000, keys: 4 };
const refMerged = refSnap.mergeReferenceSnapshot(refBase, { name: "Hard (edited)", keys: 7, notes: [{ id: "n2", column: 2, startTime: 1500, isHold: true, endTime: 1800 }], preview: -1, timing: [{ ...refBase.timing[0], bpm: 190 }] });
ok(refMerged.file === "B.osu" && refMerged.name === "Hard (edited)" && refMerged.keys === 7 && refMerged.notes[0].id === "n2" && refMerged.timing[0].bpm === 190 && refMerged.preview === -1 && refBase.notes.length === 1 && refBase.keys === 4, "reference snapshot overlays unsaved note/timing/preview/meta/key edits without mutating the disk base");
ok(refSnap.mergeReferenceSnapshot(refBase, { preview: 0, keys: 0, name: "  " }).preview === 0 && refSnap.mergeReferenceSnapshot(refBase, { preview: 0, keys: 0, name: "  " }).keys === 4 && refSnap.mergeReferenceSnapshot(refBase, { preview: 0, keys: 0, name: "  " }).name === "Hard", "reference snapshot keeps explicit preview 0 and ignores invalid key/name overlays");
ok(refSnap.canSwapReference({ referenceActive: true, currentReady: true, activeCreated: false, currentRate: 1, referenceRate: 1 }) && !refSnap.canSwapReference({ referenceActive: false, currentReady: true, activeCreated: false, currentRate: 1, referenceRate: 1 }) && !refSnap.canSwapReference({ referenceActive: true, currentReady: false, activeCreated: false, currentRate: 1, referenceRate: 1 }) && !refSnap.canSwapReference({ referenceActive: true, currentReady: true, activeCreated: true, currentRate: 1, referenceRate: 1 }) && !refSnap.canSwapReference({ referenceActive: true, currentReady: true, activeCreated: false, currentRate: 1.5, referenceRate: 1 }), "swap requires loaded active reference, ready current document, original difficulties and equal rate");
const refDiffs = [{ file: "a.osu", name: "A", keys: 4, od: 8, hp: 8, audio: "same.ogg" }, { file: "b.osu", name: "B", keys: 7, od: 8, hp: 8, audio: "same.ogg" }, { file: "c.osu", name: "C", keys: 8, od: 8, hp: 8, audio: "same.ogg" }, { file: "d.osu", name: "D", keys: 4, od: 8, hp: 8, audio: "other.ogg" }, { file: "e.osu", name: "E", keys: 4, od: 8, hp: 8, audio: "same.ogg" }];
const refCands = refDiffLib.referenceCandidates({ diffs: refDiffs, activeFile: "a.osu", activeKeys: 4, activeAudio: "same.ogg", setAudio: "same.ogg", ratings: { "local::F::b.osu": 5, "local::F::e.osu": 2 }, scope: "local::F" });
ok(refCands.map((d) => d.file).join(",") === "e.osu,b.osu", "reference candidates stay same-audio and ≤7K, excluding the active difficulty");
const refCandsLib = refDiffLib.referenceCandidates({ diffs: refDiffs, activeFile: "a.osu", activeKeys: 4, activeAudio: "same.ogg", setAudio: "same.ogg", ratings: { "local::F::b.osu": 9, "library::lib-a::F::b.osu": 5, "library::lib-a::F::e.osu": 1 }, scope: "library::lib-a::F" });
ok(refCandsLib.map((d) => d.file).join(",") === "e.osu,b.osu", "reference sorting uses set-scoped ratings, so a same-folder local rating cannot reorder a library set");
const refUiSource = ["editor/EditorShell.tsx", "editor/hooks/useReferenceMode.ts", "editor/features/ManiaEditor.tsx", "editor/features/useEditorKeys.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(!refUiSource.includes("pointer-events-none h-full w-full opacity-85") && refUiSource.includes("referenceSelectOnly") && refUiSource.includes("resolveReferenceSnapshot") && refUiSource.includes("cachedStore?.getState().notes") && refUiSource.includes("setReferenceId(outgoingFile, outgoing)") && refUiSource.includes("canSwapReferenceNow"), "reference pane is selectable/copyable, swaps in-memory snapshots, and overlays unsaved cached edits");
ok(refUiSource.includes("quickActions.filter((action) => action.readOnlySafe)") && refUiSource.includes("if (letter === \"a\")") && refUiSource.includes("if (propsRef.current.readOnly) return false") && refUiSource.includes("canvas[data-editor-surface]") && refUiSource.includes("if (hit && props.readOnly)"), "reference read-only keyboard/mouse path allows select/copy only and isolates both surfaces");
const snapPresets = await import(pathToFileURL(join(dir, "snapPresets.js")).href);
const snapBase = { snapDivisor: 4, snapFree: false, snapGrid: true };
ok(snapState.effectiveSnapDivisor(snapBase) === 4 && snapState.effectiveSnapDivisor({ ...snapBase, snapFree: true }) === 0, "free disables only snapping while keeping the grid/snap divisor");
ok(snapState.sliderIndexForView(snapBase) === 4 && snapState.sliderIndexForView({ ...snapBase, snapDivisor: 16 }) === 11 && snapState.sliderIndexForView({ ...snapBase, snapGrid: false }) === 0 && snapState.sliderStopAt(4) === 4 && snapState.sliderStopAt(0) === null, "snap slider maps none plus fixed stops and remembers the divisor when grid is hidden");
ok(snapState.sliderIndexForView({ ...snapBase, snapDivisor: 11 }) === -1 && snapState.isCustomSnap({ ...snapBase, snapDivisor: 11 }) && !snapState.isCustomSnap({ ...snapBase, snapDivisor: 11, snapGrid: false }) && snapState.nearestSliderIndex(11) === 10, "off-stop divisors use the custom state with nearest slider geometry");
ok(snapState.snapInputText(snapBase) === "4" && snapState.snapInputText({ ...snapBase, snapGrid: false }) === "0" && snapState.parseSnapInput("0") === 0 && snapState.parseSnapInput("11") === 11 && snapState.parseSnapInput("49") === null && snapState.parseSnapInput("") === null, "none is displayed and accepted as 1/0 in the snap input");
const snapBind = { snapFree: "Digit0", snap4: "Digit4" };
ok(snapPresets.snapDivisorForCode(snapBind.snapFree, snapBind) === null && snapPresets.snapDivisorForCode(snapBind.snap4, snapBind) === 4 && snapPresets.stepDivisor([1, 2, 4, 8], 4, 1) === 8 && snapPresets.stepDivisor([1, 2, 4, 8], 4, -1) === 2, "direct snap keys select 1/n and free is no longer a divisor");
const snapUiSource = ["editor/TransportBar.tsx", "editor/EditorShell.tsx", "editor/features/ManiaEditor.tsx", "editor/hooks/useEditorHotkeys.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(!snapUiSource.includes("<select") && snapUiSource.includes("ce-snap-slider") && snapUiSource.includes("onSnapGridChange") && snapUiSource.includes("onSnapFreeChange") && snapUiSource.includes("snapFree: !v.snapFree") && snapUiSource.includes("effectiveSnapDivisor") && snapUiSource.includes("!gridOverload && view.snapGrid"), "snap UI uses slider + input + free toggle; free hotkey toggles independently and grid hides only for none");
const transportSource = readFileSync(root + "editor/TransportBar.tsx", "utf8");
ok(!transportSource.includes("<Slider") && transportSource.includes('type="range"') && (transportSource.match(/accent-accent uixl:w-24/g) || []).length >= 2 && transportSource.includes('snapGrid ? "1/" + snapDivisor : t("transport.gridOff")') && snapState.snapInputText({ snapDivisor: 4, snapGrid: false }) === "0", "native grid and zoom sliders label a hidden grid explicitly and retain zero input");
const rateUiSource = ["editor/EditorShell.tsx", "editor/tools/rates/RateChangerPanel.tsx", "editor/tools/rates/index.tsx", "editor/tools/base/types.ts", "editor/features/PpCounter.tsx"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(!rateUiSource.includes("media.setPlaybackRate(open ? rate : 1)") && !rateUiSource.includes("updateCielSettings({ keepPitchWhenSlowed: checked })") && rateUiSource.includes("onPreviewChange?.({ rate, keepPitch })") && rateUiSource.includes("useState(true)") && rateUiSource.includes("ratePreviewActive") && rateUiSource.includes("disabled={ratePreviewActive}") && rateUiSource.includes("playbackRate={ratePreviewActive ? basePlaybackRate :") && rateUiSource.includes("derivePlaybackRate({") && rateUiSource.includes("media.setPreservesPitch(ratePreview.keepPitch)") && rateUiSource.includes("media.setPreservesPitch(cielSettings.keepPitchWhenSlowed)") && !rateUiSource.includes("media.setPreservesPitch(true)") && rateUiSource.includes("disabled={disabled}"), "rate preview is handed to EditorShell, bottom speed is disabled/preserved during preview, restored on close, and non-preview pitch preservation follows keepPitchWhenSlowed (D4)");
// 快捷键作用域：Space 在按钮/滑条上也要映射播放暂停，文字输入与浮层让路。
const editorKeysMod = await import(pathToFileURL(join(dir, "editorKeybinds.js")).href);
ok(editorKeysMod.DEFAULT_EDITOR_KEYBINDS.playPause === "Space" && editorKeysMod.matchesBind("Space", "Space") && editorKeysMod.matchesBind("Unidentified", "Space", " ") && editorKeysMod.matchesBind("Unidentified", "Space", "Spacebar") && !editorKeysMod.matchesBind("KeyP", "Space", "p"), "Space binds by code and falls back to legacy key names");
const hotkeysUiSource = ["editor/hooks/useEditorHotkeys.ts", "editor/hooks/useDialog.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(hotkeysUiSource.includes("shortcutOverlayIsOpen") && hotkeysUiSource.includes("isTextEntryTarget") && hotkeysUiSource.includes("controlOwnsKey") && hotkeysUiSource.includes('if (is("playPause"))') && hotkeysUiSource.includes("blocksSpace") && hotkeysUiSource.includes("if (textEntry) return;") && hotkeysUiSource.includes("nonTextInput && /^(Arrow|Page|Home|End)/.test(event.key)") && hotkeysUiSource.includes("if (!event.repeat) d.togglePlayback();") && !hotkeysUiSource.includes("const onButton") && !hotkeysUiSource.slice(hotkeysUiSource.indexOf("const onKeyDown =")).includes("composing(event)") && hotkeysUiSource.includes('[role="menu"], [role="listbox"][style*="position: fixed"]'), "editor play/pause ignores focus source and button/slider ownership, yields only to real text entry/overlays, and does not drop IME-state events on non-text surfaces");
const keyboardScopeSrc = ["shared/keyboardScope.ts", "editor/features/useEditorKeys.ts", "app/App.tsx"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(!keyboardScopeSrc.includes("pointerButton") && !keyboardScopeSrc.includes("installFocusTracking") && keyboardScopeSrc.includes('if (event.key !== "Enter") return false') && keyboardScopeSrc.includes("textEntry && composing(event)") && !keyboardScopeSrc.includes('if (event.defaultPrevented || composing(event) || controlOwnsKey(event)') && keyboardScopeSrc.includes("ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown") && keyboardScopeSrc.includes('action !== "playPause" && action !== "confirm" && controlOwnsKey(event)'), "focus tracking/pointer origin no longer decides Space; only Enter/slider navigation stay native, timeline accepts all four arrows, and IME composition only gates text targets");
const scopeHotkeysSrc = readFileSync(root + "editor/hooks/useEditorHotkeys.ts", "utf8");
ok(scopeHotkeysSrc.indexOf('if (is("playPause"))') > 0 && scopeHotkeysSrc.indexOf('if (is("playPause"))') < scopeHotkeysSrc.indexOf("if (controlOwnsKey(event)) return;") && scopeHotkeysSrc.includes("if (chord || event.altKey || blocksSpace) return;") && scopeHotkeysSrc.indexOf('&& key === "s")') < scopeHotkeysSrc.indexOf("if (textEntry) return;") && scopeHotkeysSrc.includes("!isNumericOrReadOnlyField(target)"), "playPause wins over focused controls and Shift does not block it, Ctrl/Alt+Space stays native, Ctrl+S/G still works in text fields, numeric fields keep Space as pause");
const scopeUiSrc = ["editor/features/BottomTimeline.tsx", "editor/features/ManiaEditor.tsx", "editor/features/useEditorKeys.ts", "editor/SkillsetGraph.tsx"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(scopeUiSrc.includes("event.currentTarget.focus({ preventScroll: true })") && scopeUiSrc.includes('data-editor-surface-root=""') && scopeUiSrc.includes("targetRoot && targetRoot !== ownerRoot") && scopeUiSrc.includes('if (event.key === "Enter")') && !scopeUiSrc.includes('if (event.key === "Enter" || event.key === " ")') && scopeUiSrc.includes("if (isClipboardTextTarget(target)) return true;") && scopeUiSrc.includes("ownsEditorKeys(target) && (!event || /^(Arrow|Page|Home|End|Escape)/.test(event.key))"), "timeline click takes focus, main/reference editing keys are surface-root isolated, skillset no longer consumes Space, and only text fields/native navigation keys keep edit shortcuts away");
ok(!transportSource.includes("stopPropagation") && scopeHotkeysSrc.indexOf('&& key === "s")') < scopeHotkeysSrc.indexOf("if (textEntry) return;"), "transport text/numeric inputs do not swallow Space or Ctrl+S by stopping propagation, and Ctrl+S/G precede the text-entry return");
const scopeMod = await import(pathToFileURL(join(dir, "keyboardScope.js")).href);
const fakeTarget = (tagName, extra = {}) => ({ tagName, isContentEditable: false, type: "", ...extra });
ok(scopeMod.isTextEntryTarget(fakeTarget("SELECT")) === false && scopeMod.isTextEntryTarget(fakeTarget("INPUT", { type: "range" })) === false && scopeMod.isTextEntryTarget(fakeTarget("INPUT", { type: "checkbox" })) === false && scopeMod.isTextEntryTarget(fakeTarget("INPUT", { type: "text" })) === true && scopeMod.isTextEntryTarget(fakeTarget("TEXTAREA")) === true && scopeMod.isTextEntryTarget(fakeTarget("DIV", { isContentEditable: true })) === true, "selects, ranges and checkboxes do not count as text entry; real text inputs/editable still own typing");
const boxSelectUiSrc = ["editor/features/ManiaEditor.tsx", "editor/features/editorTypes.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(boxSelectUiSrc.includes("additive?: boolean") && boxSelectUiSrc.includes("fromHit?: boolean") && boxSelectUiSrc.includes("baseIds?: Set<string>") && boxSelectUiSrc.includes("applyBoxSelection") && !boxSelectUiSrc.includes("swipeHitIds") && boxSelectUiSrc.includes("fromHit: true") && boxSelectUiSrc.includes("baseIds: new Set([hit.id])") && boxSelectUiSrc.includes("if (box.additive) {") && boxSelectUiSrc.includes("applyBoxSelection(box);") && boxSelectUiSrc.includes("if (selecting) {") && boxSelectUiSrc.includes("for (const note of notes) {"), "Plain drag expands a live rectangle from blank or an unselected note; Shift drag adds to existing selection; selected-note drag still moves");
ok(boxSelectUiSrc.includes("noteSelectionPoint") && boxSelectUiSrc.includes("bounds.x + bounds.w / 2") && boxSelectUiSrc.includes("yHead + headHeight / 2") && boxSelectUiSrc.includes("yHead - headHeight / 2") && boxSelectUiSrc.includes("point.x >= rect.x") && boxSelectUiSrc.includes("point.y <= rect.y + rect.h") && !boxSelectUiSrc.includes("rectIntersects(rect, bounds)"), "marquee selection matches stable/lazer anchor: normal note centre, hold head centre inside drag rectangle");
ok(boxSelectUiSrc.includes("BOX_AUTOSCROLL_EDGE") && boxSelectUiSrc.includes("BOX_AUTOSCROLL_SPEED") && boxSelectUiSrc.includes("stepBoxAutoscroll") && boxSelectUiSrc.includes('requestSeek(next, "scrub")') && boxSelectUiSrc.includes("timeSign = direction > 0 ? 1 : -1") && boxSelectUiSrc.includes("timeSign = direction > 0 ? -1 : 1") && boxSelectUiSrc.includes("box.rawX") && boxSelectUiSrc.includes("box.applied = true") && boxSelectUiSrc.includes("stepBoxAutoscrollRef.current(at)"), "drag marquee auto-scrolls near/outside top or bottom edge in the right time direction, updating the rectangle and live selection while the pointer is held");
const redTp = (id, time, bpm) => ({ id, time, uninherited: true, bpm, sv: 1, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100, kiai: false, effects: 0 });
const greenTp = (id, time, sv) => ({ id, time, uninherited: false, bpm: 120, sv, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100, kiai: false, effects: 0 });
const bpmOnlyMap = svCore.buildSvMap([redTp("r1", 0, 120), redTp("r2", 1000, 240)]);
ok(bpmOnlyMap.segments.some((s) => s.time === 1000 && Math.abs(s.sv - 2) < 1e-9) && svCore.hasSv([redTp("r1", 0, 120), redTp("r2", 1000, 240)]), "BPM-only red lines double scroll rate (fixed BPM×SV)");
const longTail = [redTp("a", 0, 120), redTp("b", 1000, 240)];
const longMap = svCore.buildSvMap(longTail, {endMs:60000});
ok(svCore.dominantBpm(longTail,60000) === 240 && svCore.effectiveRateAt(longMap,30000) === 1 &&
  svCore.effectiveRateAt(svCore.buildSvMap(longTail,{endMs:1500}),1200) === 2, "SV baseline includes the final interval and cache follows chart duration");
ok(Math.abs(svCore.svTimeAt(longMap,svCore.svPositionAt(longMap,30000))-30000)<1e-6, "SV forward/inverse on long final interval");
const compensatedMap = svCore.buildSvMap([redTp("r1", 0, 120), redTp("r2", 1000, 240), greenTp("g1", 1000, 0.5)]);
ok(compensatedMap.segments.some((s) => s.time === 1000 && Math.abs(s.sv - 1) < 1e-9) && Math.abs(svCore.effectiveRateAt(compensatedMap, 1500) - 1) < 1e-9, "green SV 0.5 compensates a 240 BPM red line back to the base 120 BPM scroll");
const extremeMap = svCore.buildSvMap([redTp("r1", 0, 120), redTp("r2", 1000, 12000), greenTp("g1", 1000, 0.1)]);
ok(Math.abs(svCore.effectiveRateAt(extremeMap, 1500) - 10) < 1e-9, "extreme red-line BPM within valid SV range yields extreme scroll speed");
const scrollSource = ["shared/settingsSchema.ts", "main/settings/EditorSection.tsx", "editor/lib/sv.ts", "editor/EditorShell.tsx", "editor/features/editorTypes.ts", "editor/features/BottomTimeline.tsx", "editor/features/ManiaEditor.tsx", "editor/features/SvModal.tsx"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(!/bpmAffectsScroll|bpmScroll|svBpmScroll|scrollSvOnly/.test(scrollSource), "BPM-affects-scroll setting and SV-only branch are removed");
const neg = oe.serializeOsuText(src, [], 4, { previewTimeMs: -1 });
ok(/PreviewTime:\s*-1\b/.test(neg), "PreviewTime -1 survives serialization");
const only = oe.serializeOsuText(src, [], 4, { meta: { keyCount: 7 } });
ok(/CircleSize:4\b/.test(only), "CircleSize follows note keyCount, not stale meta");
const notes = [{ id: "n1", column: 0, startTime: 2000, isHold: false }];
const fast = oe.createRateOsuText(src, notes, 4, 2, "Hard 2.00x");
ok(/PreviewTime:\s*1000\b/.test(fast), "Rate 2x scales positive PreviewTime");
const negSrc = src.replace("PreviewTime: 2000", "PreviewTime: -1");
const negFast = oe.createRateOsuText(negSrc, notes, 4, 2, "Hard 2.00x");
ok(/PreviewTime:\s*-1\b/.test(negFast), "Rate keeps PreviewTime -1");
const rid = await import(pathToFileURL(join(dir, "rateId.js")).href);
const vs = await import(pathToFileURL(join(dir, "versionStore.js")).href);
const takenId = new Set(["ciel-memory-abc-1"]);
const g1 = rid.makeRateId(takenId, 0, parseInt("abc", 36));
const g2 = rid.makeRateId(new Set([g1.id]), g1.seq, parseInt("abc", 36));
ok(g1.id === "ciel-memory-abc-2" && g2.id !== g1.id, "Rate IDs skip taken ID and stay unique in same session");
const reloaded = rid.makeRateId(new Set([g1.id]), 0, parseInt("abc", 36) + 1);
ok(reloaded.id !== g1.id && reloaded.id.startsWith("ciel-memory-"), "Rate ID remains unique after reload (new timestamp)");
const repairedRate = rid.repairRateDiffs([{ id: "ciel-memory-1", file: "ciel-memory-1", diff: { file: "ciel-memory-1" }, name: "first" }, { id: "ciel-memory-1", file: "ciel-memory-1", diff: { file: "ciel-memory-1" }, name: "dup" }, { id: "orig.osu", file: "orig.osu", diff: { file: "orig.osu" }, name: "collides" }], new Set(["orig.osu"]), 1700000000000);
ok(repairedRate.length === 3 && repairedRate[0].id === "ciel-memory-1" && repairedRate[1].id !== "ciel-memory-1" && repairedRate[1].file === repairedRate[1].id && repairedRate[1].diff.file === repairedRate[1].id && repairedRate[2].id.startsWith("ciel-memory-") && new Set(repairedRate.map((x) => x.id)).size === 3 && repairedRate[1].name === "dup", "legacy duplicate/conflicting Rate IDs are repaired while content is kept");
const rateDraft = (id, name, rate) => ({ id, file: id, diff: { file: id, name }, name, rate });
const draftA = rateDraft("ciel-memory-a", "Hard 1.50x", 1.5);
const draftB = rateDraft("ciel-memory-b", "Hard 1.50x", 1.5);
const draftC = rateDraft("ciel-memory-c", "Insane 1.25x", 1.25);
const savedRates = [{ file: "saved-1.osu", name: "Renamed 1.50x", rate: 1.5, draftId: "ciel-memory-a" }, { file: "legacy.osu", name: "Insane 1.25x", rate: 1.25 }];
ok(typeof rid.unsavedRateDrafts === "function" && rid.unsavedRateDrafts([draftA, draftB, draftC], savedRates).map((d) => d.id).join(",") === "ciel-memory-b", "C8: Rate drafts matched by stable draftId stay merged even after a rename; legacy names do not swallow a different draft with the same name+rate");
ok(typeof rid.unsavedRateDrafts === "function" && rid.unsavedRateDrafts([draftC], [{ file: "legacy.osu", name: "Insane 1.25x", rate: 1.25 }]).length === 0, "C8: legacy Rate drafts without draftId still merge by name+rate");
// C8 复审阻塞：Rust 扫描的 SongDiff 没有 rate/draftId，保存后的 ciel-rate-<suffix>.osu 文件名要能回认草稿身份。
ok(typeof rid.unsavedRateDrafts === "function" && rid.unsavedRateDrafts([rateDraft("ciel-memory-abc-1", "Hard 1.50x", 1.5)], [{ file: "ciel-rate-abc-1.osu", name: "Hard 1.50x" }]).length === 0, "C8: a draft saved as ciel-rate-<suffix>.osu is still filtered after a library scan drops rate and draftId");
ok(typeof rid.unsavedRateDrafts === "function" && rid.unsavedRateDrafts([rateDraft("ciel-memory-abc-2", "Hard 1.50x", 1.5)], [{ file: "ciel-rate-abc-2.osu", name: "Renamed" }]).length === 0, "C8: filename identity filters a renamed draft even when the scanned diff has no rate or draftId");
ok(typeof rid.unsavedRateDrafts === "function" && rid.unsavedRateDrafts([rateDraft("ciel-memory-abc-3", "Hard 1.50x", 1.5)], [{ file: "ciel-rate-abc-9.osu", name: "Hard 1.50x" }]).length === 1, "C8: filename identity does not filter a different unsaved Rate draft");
class MemStorage {
  store = new Map();
  failValue = null;
  ignoreRemove = null;
  get length() { return this.store.size; }
  key(i) { return [...this.store.keys()][i] ?? null; }
  getItem(k) { return this.store.has(k) ? this.store.get(k) : null; }
  setItem(k, v) { if (this.failValue !== null && String(v).includes(this.failValue)) throw new Error("quota"); this.store.set(k, String(v)); }
  removeItem(k) { if (this.ignoreRemove !== null && String(k).includes(this.ignoreRemove)) return; this.store.delete(k); }
  clear() { this.store.clear(); }
}
globalThis.localStorage = new MemStorage();
const backupFile = async (data) => { const zip = new JSZip(); zip.file("ciel-backup.json", JSON.stringify({ app: "Ciel", version: 1, exportedAt: 1, data })); const buf = await zip.generateAsync({ type: "arraybuffer" }); return { arrayBuffer: async () => buf }; };
vs.markRecovery("k1", "v1", 123);
const rec = vs.readRecovery();
ok(rec && rec.key === "k1" && rec.stamp === "v1", "recovery marker round-trips");
vs.clearRecovery();
ok(vs.readRecovery() === null, "recovery marker can be cleared");
const metaSnap = vs.createVersion("unit-key", "osu text", "lbl");
const versionsNow = vs.listVersions("unit-key");
ok(metaSnap && versionsNow[0].stamp === metaSnap.stamp && versionsNow[0].text === "osu text", "version snapshot list/create works against storage facade");
vs.removeVersion("unit-key", metaSnap.stamp);
ok(vs.listVersions("unit-key").length === 0, "version snapshot can be removed");
const projSnap = vs.createProjectVersion("project::unit", { folder: "unit", activeFile: "b.osu", documents: [{ doc: "unit::a.osu::orig", file: "a.osu", text: "a text" }, { doc: "unit::b.osu::orig", file: "b.osu", text: "b text" }], createdDiffs: [{ id: "r1", file: "r1", diff: { file: "r1", name: "1.2x", keys: 4, od: 8, hp: 8 }, text: "rate text", name: "1.2x", rate: 1.2 }] }, "Project snap");
const projList = vs.listVersions("project::unit");
ok(projSnap && projList.length === 1 && projList[0].project?.documents.length === 2 && projList[0].project?.documents[1].text === "b text" && projList[0].project?.createdDiffs?.[0].rate === 1.2 && projList[0].text === undefined, "project snapshots store every difficulty document plus created Rate metadata under one key");
ok(projList[0].project?.activeFile === "b.osu" && vs.removeVersion("project::unit", projSnap.stamp).length === 0, "project snapshot keeps active file and can be removed");
const smMulti = cv.chartToSmSet([{ title: "T", artist: "A", creator: "M", version: "V", keys: 4, bpm: 120, offset: 0, notes: [{ column: 0, start: 0 }, { column: 1, start: 2000 }], timings: [{ time: 0, bpm: 120 }, { time: 2000, bpm: 240 }] }]);
ok(smMulti.includes("#BPMS:0=120,4=240;") || smMulti.includes("#BPMS:0=120,4=240,") || /#BPMS:0=120,4=240/.test(smMulti), "SM export lists multi-BPM changes at beat positions");
const mkDiff = (file, name) => ({ file, name, keys: 4, od: 8, hp: 8, bpm: 120, previewTimeMs: -1, audio: null, bg: null });
const mkSuite = () => ({ folder: "lib-song", title: "Lib Song", artist: "Lib Artist", creator: "M", cover: null, audio: null, updated: 1, bpm: 120, diffs: [mkDiff("a.osu", "A"), mkDiff("b.osu", "B")] });
const mkInput = (over) => ({ text: "B-new-text", suite: mkSuite(), currentDiff: mkDiff("b.osu", "B"), diffName: "B", keys: 4, bpm: 120, meta: { title: "Lib Song", artist: "Lib Artist", creator: "M" }, fallbackTitle: "T", fallbackArtist: "A", cover: null, audio: null, bpmFallback: null, ...over });
let saved = null;
const ioOk = { loadChart: async (_f, file) => "orig-" + file, storeLocalChart: async (folder, file, text) => { saved.push({ folder, file, text }); } };
saved = []; let r1 = await sv.saveEditedSet(mkInput({}), ioOk);
ok(r1.ok && r1.activeFile === "b.osu" && saved[0].file === "b.osu" && saved[0].text === "B-new-text" && saved.some((w) => w.file === "a.osu" && w.text === "orig-a.osu") && r1.set.diffs.length === 2, "save plan writes active first, keeps sibling, includes both diffs");
saved = []; let r2 = await sv.saveEditedSet(mkInput({ currentDiff: mkDiff("ciel-memory-new", "Rate"), diffName: "Rate", text: "RATE-TEXT" }), ioOk);
ok(r2.ok && /^ciel-rate-[0-9a-z]+-\d+\.osu$/.test(r2.activeFile) && !r2.activeFile.startsWith("ciel-memory-") && saved.some((w) => w.file === r2.activeFile && w.text === "RATE-TEXT") && r2.set.diffs.some((d) => d.file === r2.activeFile), "new Rate memory id is mapped to a legal .osu target name and saved explicitly");
saved = []; let r6 = await sv.saveEditedSet(mkInput({ currentDiff: { ...mkDiff("ciel-memory-abc-7", "Rate"), draftId: "ciel-memory-abc-7" }, diffName: "Rate", text: "RATE-TEXT" }), ioOk);
const scannedR6 = r6.ok ? r6.set.diffs.map((d) => ({ file: d.file, name: d.name })) : [];
ok(r6.ok && r6.activeFile === "ciel-rate-abc-7.osu" && r6.set.diffs.some((d) => d.file === "ciel-rate-abc-7.osu" && d.draftId === "ciel-memory-abc-7") && rid.unsavedRateDrafts([rateDraft("ciel-memory-abc-7", "Rate", 1.5)], scannedR6).length === 0, "C8: saveEditedSet keeps the draft suffix in the Rate filename so the draft stays recognisable after a scan-shaped suite drops rate/draftId");
saved = []; let r3 = await sv.saveEditedSet(mkInput({}), { loadChart: async (_f, file) => { if (file === "a.osu") throw new Error("read fail"); return "x"; }, storeLocalChart: async () => { saved.push(1); } });
ok(!r3.ok && r3.failedFiles.includes("a.osu") && saved.length === 0, "sibling read failure aborts save plan without writing anything");
saved = []; let r4 = await sv.saveEditedSet(mkInput({}), { loadChart: async (_f, file) => "orig-" + file, storeLocalChart: async (_fo, file) => { if (file === "a.osu") throw new Error("quota"); saved.push(file); } });
ok(!r4.ok && r4.failedFiles.includes("a.osu") && saved[0] === "b.osu", "write failure reports failed file after staging active first");
saved = []; let r5 = await sv.saveEditedSet(mkInput({ editedTexts: { "a.osu": "EDITED-A" } }), { loadChart: async () => { throw new Error("should not load edited sibling"); }, storeLocalChart: async (_f, file, text) => { saved.push({ file, text }); } });
ok(r5.ok && saved.some((w) => w.file === "a.osu" && w.text === "EDITED-A"), "save plan writes edited text for other dirty difficulties instead of loading original");
const osuText = (version, audio) => ["osu file format v14", "", "[General]", "AudioFilename: " + audio, "Mode: 3", "", "[Metadata]", "Title:Imp Song", "Artist:Imp Artist", "Creator:M", "Version:" + version, "", "[Difficulty]", "CircleSize:4", "", "[TimingPoints]", "0,500,4,1,0,100,1,0", "", "[HitObjects]", "64,192,1000,1,0,0:0:0:0:"].join("\n");
const impFiles = [{ name: "map.osu", text: osuText("Hard", "a.mp3") }, { name: "map.osu", text: osuText("Insane", "a.mp3") }];
const metricText = osuText("Timing", "a.mp3").replace("[HitObjects]",
  "10,20,4,1,0,100,0,0\n20,250,4,1,0,100,1,0\n[HitObjects]") + "\n192,192,3000,128,0,9000:0:0:0:0:";
const metricDiff = im.buildImportedSongSets([{ name: "metrics.osu", text: metricText }], []).sets[0]?.diffs[0];
ok(metricDiff?.peakBpm === 240 && metricDiff.spanMs === 8000, "library sort ignores inherited timing and counts the last hold tail");
const built = im.buildImportedSongSets(impFiles, []);
ok(built.sets.length === 1 && built.sets[0].diffs.length === 2 && built.writes.length === 2, "import summary emits one content write per accepted diff");
ok(built.writes[0].folder === built.sets[0].folder && built.writes[0].file === "map.osu" && built.writes[1].file === "map (2).osu" && built.writes.every((w, i) => w.text === impFiles[i].text), "import writes use final folder/filenames and carry raw text");
const prev = [{ ...built.sets[0], diffs: [built.sets[0].diffs[0]] }];
const merged = im.mergeImportedSets(prev, built.sets, built.writes);
ok(merged.addedDiffs === 1 && merged.writes.length === 1 && merged.writes[0].file === "map (2).osu" && merged.writes[0].text === osuText("Insane", "a.mp3"), "merge only writes contents for newly added diffs (duplicates skipped)");
localStorage.setItem("ciel.a", "old-a");
localStorage.setItem("ciel.b", "old-b");
const n1 = await bk.restoreBackup(await backupFile({ "ciel.a": "new-a", "ciel.b": "new-b", "other.x": "ignored" }));
ok(n1 === 2 && localStorage.getItem("ciel.a") === "new-a" && localStorage.getItem("ciel.b") === "new-b" && localStorage.getItem("other.x") === null, "backup restore writes only ciel.* entries");
// A14: 完整还原——备份外的 Ciel 键要删掉，非 Ciel 键不动；manifest.app 必须是 Ciel；失败时旧键的删除也要回滚。
localStorage.setItem("ciel.a", "old-a"); localStorage.setItem("ciel.b", "old-b");
localStorage.setItem("ciel.stale", "old-stale"); localStorage.setItem("ciel-editor:stale", "old-stale-editor"); localStorage.setItem("other.keep", "keep-me");
const nReplace = await bk.restoreBackup(await backupFile({ "ciel.a": "only-a" }));
ok(nReplace === 1 && localStorage.getItem("ciel.a") === "only-a" && localStorage.getItem("ciel.b") === null && localStorage.getItem("ciel.stale") === null && localStorage.getItem("ciel-editor:stale") === null && localStorage.getItem("other.keep") === "keep-me", "A14: backup restore replaces all Ciel entries, removes extra local keys and leaves non-Ciel keys alone");
const mismatchBackup = async (app, data) => { const zip = new JSZip(); zip.file("ciel-backup.json", JSON.stringify({ app, version: 1, exportedAt: 1, data })); const buf = await zip.generateAsync({ type: "arraybuffer" }); return { arrayBuffer: async () => buf }; };
let appThrew = false; try { await bk.restoreBackup(await mismatchBackup("OtherApp", { "ciel.a": "intruder" })); } catch { appThrew = true; }
let appCaseThrew = false; try { await bk.restoreBackup(await mismatchBackup("ciel", { "ciel.a": "intruder" })); } catch { appCaseThrew = true; }
ok(appThrew && appCaseThrew && localStorage.getItem("ciel.a") === "only-a" && localStorage.getItem("other.keep") === "keep-me", "A14: backup restore rejects manifests whose app is not Ciel without touching local data");
localStorage.setItem("ciel.a", "old-a"); localStorage.setItem("ciel.b", "old-b"); localStorage.setItem("ciel.stale", "old-stale");
localStorage.failValue = "new-b";
let threw = false; try { await bk.restoreBackup(await backupFile({ "ciel.a": "new-a", "ciel.b": "new-b" })); } catch { threw = true; }
ok(threw && localStorage.getItem("ciel.a") === "old-a" && localStorage.getItem("ciel.b") === "old-b" && localStorage.getItem("ciel.stale") === "old-stale" && localStorage.getItem("other.keep") === "keep-me", "A14: failed full backup restore rolls back writes and keeps stale keys intact");
// ---- C9：编辑器内嵌设置里的恢复备份/迁移存储要先确认，避免直接 reload/搬移丢掉未保存编辑 ----
const generalSettingsSrc = readFileSync(root + "main/settings/GeneralSection.tsx", "utf8");
const settingsPageSrc = readFileSync(root + "main/settings/SettingsPage.tsx", "utf8");
const settingsI18nSrc = readFileSync(root + "main/settings/i18n.ts", "utf8");
ok(settingsPageSrc.includes("<GeneralSection settings={settings} update={update} embedded={embedded} onBusyChange={setPageBusy} />") && generalSettingsSrc.includes("isEditorDirty") && (generalSettingsSrc.match(/embedded && isEditorDirty\(\) && !window\.confirm\(ts\("general\.editorDirtyConfirm"\)\)/g) || []).length >= 2 && (settingsI18nSrc.match(/"general\.editorDirtyConfirm"/g) || []).length >= 2, "C9: embedded settings confirm unsaved editor changes before backup restore and storage migration (both paths guarded, copy in zh/en)");
localStorage.failValue = null;
// A14: 删除阶段失败（removeItem 没删掉）：已写入的新值和被删旧键都要回滚。
localStorage.clear();
localStorage.setItem("ciel.a", "old-a"); localStorage.setItem("ciel.stale", "old-stale"); localStorage.setItem("other.keep", "keep-me");
localStorage.ignoreRemove = "stale";
let removeThrew = false; try { await bk.restoreBackup(await backupFile({ "ciel.a": "new-a" })); } catch { removeThrew = true; }
localStorage.ignoreRemove = null;
ok(removeThrew && localStorage.getItem("ciel.a") === "old-a" && localStorage.getItem("ciel.stale") === "old-stale" && localStorage.getItem("other.keep") === "keep-me", "A14: a stale-key removal failure rolls back the restored writes and keeps the old keys");
localStorage.clear();
let emptyThrew = false; try { await bk.restoreBackup(backupFile({ "other.x": "v" })); } catch { emptyThrew = true; }
ok(emptyThrew, "backup restore rejects manifest with no ciel.* entries");
// ---- 持久化仓储：项目索引 / 难度正文 / 备份条目统一走 app/projectRepository.ts ----
const pr = await import(pathToFileURL(join(dir, "projectRepository.js")).href);
localStorage.clear();
ok(pr.saveLocalProjects([{ folder: "RepoF", diffs: [{ file: "a.osu" }] }]) && pr.loadLocalProjects().length === 1 && pr.loadLocalProjects()[0].folder === "RepoF", "repository round-trips local projects");
pr.writeLocalChartText("RepoF", "a.osu", "CHART-TEXT");
ok(pr.readLocalChartText("RepoF", "a.osu") === "CHART-TEXT" && pr.readLocalChartText("RepoF", "missing.osu") === null, "repository round-trips local chart text");
ok(pr.collectBackupEntries("ciel.").some((e) => e.key === "ciel.localCharts.v1") && !pr.collectBackupEntries("ciel.").some((e) => !e.key.startsWith("ciel.")), "repository collects only ciel.* backup entries");
ok((await pr.restoreStorageEntries([["ciel.r1", "v1"], ["ciel.r2", "v2"]])) === 2 && localStorage.getItem("ciel.r1") === "v1" && localStorage.getItem("ciel.r2") === "v2", "repository restores entries");
localStorage.failValue = "v2b";
let repoRollback = false;
try { await pr.restoreStorageEntries([["ciel.r1", "v1b"], ["ciel.r2", "v2b"]]); } catch { repoRollback = true; }
ok(repoRollback && localStorage.getItem("ciel.r1") === "v1" && localStorage.getItem("ciel.r2") === "v2", "repository restore rolls back all entries on failure");
localStorage.failValue = null;
const capabilitiesText = readFileSync(root + "app/capabilities.ts", "utf8");
const backupText = readFileSync(root + "shared/backup.ts", "utf8");
const localProjectsText = readFileSync(root + "main/mapping/localProjects.ts", "utf8");
const projectActionsText = readFileSync(root + "main/mapping/useProjectActions.ts", "utf8");
ok(capabilitiesText.includes('from "./projectRepository"') && !capabilitiesText.includes('from "./storage"'), "capabilities chart storage goes through the repository");
ok(backupText.includes("projectRepository") && !backupText.includes('from "../app/storage"'), "backup snapshot/restore goes through the repository");
ok(localProjectsText.includes('from "../../app/projectRepository"') && !localProjectsText.includes('from "../../app/storage"'), "local projects facade delegates to the repository");
ok(!projectActionsText.includes("setLocalSets((prev)") && projectActionsText.includes("localSetsRef.current"), "local project autosave writes outside React updaters");
const appSaveText = readFileSync(root + "app/App.tsx", "utf8");
const shellSaveText = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(appSaveText.includes("await commitLocalProjects(next, writes)") && !appSaveText.includes("ok = saveLocalProjects(next);") && !appSaveText.includes("saveRecentEdits(updated);") && appSaveText.includes("saveRecentEdits(updatedEdits);") && shellSaveText.includes("await onSaveSet(result.set, result.activeFile, result.writes, await openingBase.current?.pending ?? null, suite)"), "explicit save awaits durable commit before exit and recent-edit side effects are outside React updaters");
// ---- C7：?editor 直达/刷新（songSet=null）时统一以内部 suite 为准：保存整集、草稿键与设计资源、写回判定 ----
ok(!shellSaveText.includes('suite: songSet ?? { folder: "", diffs: [] }') && !shellSaveText.includes("suiteWithCreatedDiffs(songSet, createdDiffs)") && !shellSaveText.includes("bpmFallback: songSet?.bpm ?? null") && shellSaveText.includes('suite: suite ?? { folder: "", diffs: [] }') && shellSaveText.includes("suiteWithCreatedDiffs(suite, createdDiffs)") && shellSaveText.includes("bpmFallback: suite?.bpm ?? null"), "C7: EditorShell saves via the resolved suite (fallback included) instead of the null songSet, keeping every difficulty");
ok(shellSaveText.includes("const rateDiffsKey = suite ? STORAGE_PREFIXES.rateDiffs + setKey(suite) : null;") && shellSaveText.includes("const legacyRateDiffsKey = suite && legacyRateDraftsAllowed ? STORAGE_PREFIXES.rateDiffs + suite.folder : null;") && shellSaveText.includes("const persistedDesign = suite?.design ?? null;") && shellSaveText.includes("const persistedAudioUrl = persistedDesign?.audioName && suite?.audio ? suite.audio : null;") && shellSaveText.includes("const persistedBgUrl = persistedDesign?.bgName && suite?.cover ? suite.cover : null;"), "C7: the resolved fallback suite also supplies Rate-draft keys and persisted design assets");
ok(shellSaveText.includes("await onSaveSet(result.set, result.activeFile, result.writes, await openingBase.current?.pending ?? null, suite)"), "C7: onSaveSet receives the actual suite used for saving so write-back identity is not lost on ?editor");
ok(appSaveText.includes("const savingSet = activeSet ?? editorSet ?? null;") && appSaveText.includes("resolveWriteBackTarget(savingSet, currentLibraryId, remoteSetsRef.current)") && appSaveText.includes("new Set((savingSet?.diffs ?? []).map((d) => d.file))") && appSaveText.includes("if (isDesktop() && savingSet)"), "C7: App resolves write-back, asset baseline files and library-root refresh from the actual saving suite");
// ---- 文档历史层：按 doc 分栈的撤销/重做（纯函数） ----
const dh = await import(pathToFileURL(join(dir, "documentHistory.js")).href);
const docCollect = await import(pathToFileURL(join(dir, "documentCollect.js")).href);
const editStoreMod = await import(pathToFileURL(join(dir, "editStore.js")).href);
const keyMap = await import(pathToFileURL(join(dir, "keyMapping.js")).href);
const chartExport = await import(pathToFileURL(join(dir, "chartExport.js")).href);
const book = dh.createDocumentHistory();
const snap = (doc, n) => ({ doc, n });
ok(!dh.canUndoSnapshot(book, "a") && !dh.canUndoSnapshot(book, null) && !dh.canRedoSnapshot(book, "a"), "empty history cannot undo/redo");
ok(dh.recordUndoSnapshot(book, snap("a", 1)) && dh.recordUndoSnapshot(book, snap("a", 2)) && dh.canUndoSnapshot(book, "a") && !dh.canUndoSnapshot(book, "b"), "undo snapshots are recorded per document");
let undoCur = snap("a", 3);
let undoPrev = dh.undoSnapshot(book, undoCur);
ok(undoPrev && undoPrev.n === 2 && dh.canRedoSnapshot(book, "a"), "undo pops the latest snapshot and keeps current for redo");
undoCur = undoPrev;
undoPrev = dh.undoSnapshot(book, undoCur);
ok(undoPrev && undoPrev.n === 1 && dh.undoSnapshot(book, undoPrev) === null, "undo walks back through history and stops at empty past");
let redoNext = dh.redoSnapshot(book, undoPrev);
ok(redoNext && redoNext.n === 2 && dh.redoSnapshot(book, redoNext)?.n === 3, "redo replays snapshots in order");
ok(dh.recordUndoSnapshot(book, snap("a", 4)) && dh.redoSnapshot(book, snap("a", 5)) === null && !dh.canRedoSnapshot(book, "a"), "recording a new edit clears the redo stack");
ok(dh.recordUndoSnapshot(book, snap("b", 10)) && dh.undoSnapshot(book, snap("b", 11))?.n === 10 && dh.undoSnapshot(book, snap("b", 10)) === null, "documents keep independent undo stacks");
const book2 = dh.createDocumentHistory();
for (let i = 1; i <= 105; i++) dh.recordUndoSnapshot(book2, snap("x", i));
ok(book2.x.past.length === 100 && book2.x.past[0].n === 6, "document history is capped at 100 snapshots");
const book3 = { a: { past: [{ doc: "a", n: 1 }], future: [] }, b: { past: [{ doc: "b", n: 2 }], future: [] } };
dh.clearOtherHistories(book3, "a");
ok(book3.a?.past.length === 1 && book3.b === undefined, "project-level restore keeps current undo stack and clears stale sibling histories");
ok(dh.recordUndoSnapshot(book, null) === false && dh.recordUndoSnapshot(book, { doc: "", n: 1 }) === false && dh.undoSnapshot(book, null) === null && dh.redoSnapshot(book, null) === null, "snapshots without a document key are ignored");
// ---- E4/C6：无变化不入栈；同一字段连续输入合并为一步；清空数字输入不写 0/1 ----
const dedupBook = dh.createDocumentHistory();
const dedupSnap = { doc: "d", notes: [{ id: "n1", column: 0, startTime: 1000, isHold: false }], timing: [], preview: 0, patch: undefined };
ok(dh.recordUndoSnapshot(dedupBook, { ...dedupSnap }) === true && dh.recordUndoSnapshot(dedupBook, { doc: "d", notes: [{ id: "n1", column: 0, startTime: 1000, isHold: false }], timing: [], preview: 0 }) === false && dedupBook.d.past.length === 1, "E4/C6: recording an unchanged snapshot is ignored (including different key order / undefined fields)");
ok(dh.recordUndoSnapshot(dedupBook, { ...dedupSnap, preview: 500 }) === true && dedupBook.d.past.length === 2, "E4/C6: a changed snapshot is still recorded");
let coalesceLast = null;
let coalescePushes = 0;
for (let i = 0; i < 20; i++) {
  const at = 1000 + i * 40;
  if (!dh.withinUndoCoalesceWindow(coalesceLast, "d", "diff:name", at)) { coalescePushes++; coalesceLast = { doc: "d", key: "diff:name", at }; }
  else coalesceLast = { doc: "d", key: "diff:name", at };
}
ok(coalescePushes === 1, "E4/C6: 20 keystrokes in the same field inside the coalesce window become one undo step");
ok(!dh.withinUndoCoalesceWindow(coalesceLast, "d", "meta:title", 2000) && !dh.withinUndoCoalesceWindow(coalesceLast, "other", "diff:name", 2000) && !dh.withinUndoCoalesceWindow(coalesceLast, "d", "diff:name", 4000) && !dh.withinUndoCoalesceWindow(null, "d", "diff:name", 2000), "E4/C6: undo coalescing resets on another field, another document, after the window or with no previous edit");
const mspSrc = readFileSync(root + "editor/features/MapSettingsPanel.tsx", "utf8");
const timingSrc = readFileSync(root + "editor/features/TimingModal.tsx", "utf8");
const controlsSrc = readFileSync(root + "editor/components/ui/Controls.tsx", "utf8");
ok(controlsSrc.includes("export function DraftNumberInput(") && /export function DraftNumberInput\([\s\S]*?if \(raw\.trim\(\) === ""\) return;/.test(controlsSrc.slice(controlsSrc.indexOf("export function DraftNumberInput("))), "E4/C6: DraftNumberInput keeps raw text and skips the callback when the field is cleared");
ok(mspSrc.includes("DraftNumberInput") && !mspSrc.includes("overallDifficulty: Number(e.target.value)") && !mspSrc.includes("hpDrainRate: Number(e.target.value)") && !mspSrc.includes("Math.round(Number(e.target.value))") && mspSrc.includes("onValueChange={(v) => { if (v !== draft.overallDifficulty) onDiffChange?.({ overallDifficulty: v }); }}") && mspSrc.includes("onValueChange={(v) => { if (v !== draft.hpDrainRate) onDiffChange?.({ hpDrainRate: v }); }}"), "E4/C6: map settings numeric fields (OD/HP/keys) use the draft input and never write 0 on clear");
ok(timingSrc.includes("DraftNumberInput") && !timingSrc.includes("onUpdate({ time: Number(e.target.value) || 0 })") && !timingSrc.includes("Math.max(1, v || 1)") && !timingSrc.includes("clampSv(v || 1)") && timingSrc.includes("v >= 1 && v !== p.bpm") && timingSrc.includes("v > 0 && v !== p.sv") && timingSrc.includes("const v = Math.round(raw); if (v >= 1 && v <= 16 && v !== p.meter)") && timingSrc.includes("const v = Math.round(raw); if (v >= 0 && v <= 100 && v !== p.volume)"), "E4/C6: timing point numeric fields (time/BPM/meter/SV/volume) never write 0ms/1BPM defaults on empty or out-of-range input");
ok(shellSaveText.includes("withinUndoCoalesceWindow") && shellSaveText.includes('pushUndo("diff:" + Object.keys(patch).sort().join(","))') && shellSaveText.includes('pushUndo("meta:" + Object.keys(patch).sort().join(","))') && /function handleUndo\(\)[\s\S]{0,200}?resetUndoCoalesce\(\)/.test(shellSaveText) && /function handleRedo\(\)[\s\S]{0,200}?resetUndoCoalesce\(\)/.test(shellSaveText) && shellSaveText.includes("pushUndo(timingCoalesceKey(points))"), "E4/C6: EditorShell coalesces meta/diff/timing input edits and resets the window on undo/redo");
// ---- 多难度文档收集：键必须与 docTag 槽一致；其它难度改动与新建 Rate 必须随保存计划提交 ----
ok(docCollect.editorDocTag("F", "a.osu") === "F::a.osu::orig" && docCollect.editorDocTag("F", "mem-1", "mem-1") === "F::mem-1::mem-mem-1", "editorDocTag is stable orig/mem key without reload generation");
const colSuite = { folder: "F", diffs: [mkDiff("a.osu", "A"), mkDiff("b.osu", "B")] };
const colKeyA = docCollect.editorDocTag("F", "a.osu");
const colKeyCreated = docCollect.editorDocTag("F", "ciel-memory-x", "ciel-memory-x");
const colStores = new Map([[colKeyA, { getState: () => ({ dirty: true, notes: [{ id: "edited-note", column: 1, startTime: 2500, isHold: false }] }) }]]);
const colBaseChart = os.parseOsu(src);
const colTiming = [{ id: "tp", time: 1234, uninherited: true, bpm: 180, sv: 1, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100 }];
const colSlots = { stores: colStores, timingEdits: { [colKeyA]: colTiming }, previewEdits: { [colKeyA]: -1 }, mapPatches: { [colKeyA]: { meta: { title: "Other Edited" }, diff: { overallDifficulty: 6.7, keyCount: colBaseChart.keys } } } };
const createdCol = [{ id: "ciel-memory-x", file: "ciel-memory-x", diff: { ...mkDiff("ciel-memory-x", "1.2x") }, text: src, name: "1.2x", rate: 1.2 }];
ok(docCollect.suiteWithCreatedDiffs(colSuite,createdCol).diffs.at(-1).rate === 1.2, "saved Rate keeps the source multiplier");
ok(docCollect.suiteWithCreatedDiffs(colSuite,createdCol).diffs.at(-1).draftId === "ciel-memory-x", "C8: saved Rate difficulty records its origin draftId for later draft filtering");
const colRaw = src.replace("[Metadata]", "[Events]\n0,0,\"old.jpg\",0,0\n\n[Metadata]");
const colOut = await docCollect.collectEditedTexts({ suite: colSuite, createdDiffs: createdCol, currentFile: "b.osu", slots: colSlots, loadChart: async (_folder, file) => { if (file === "a.osu") return colRaw; throw new Error("unexpected load " + file); }, assetNames: { audio: "new-audio.mp3", background: "new-bg.jpg" } });
ok(Object.keys(colOut).sort().join(",") === "a.osu,ciel-memory-x", "collector includes dirty sibling and every created Rate but skips the active difficulty");
ok(/Title:\s*Other Edited/.test(colOut["a.osu"]) && /OverallDifficulty:\s*6\.7/.test(colOut["a.osu"]) && /PreviewTime:\s*-1/.test(colOut["a.osu"]) && /1234,/.test(colOut["a.osu"]) && colOut["a.osu"].includes("2500,1") && /AudioFilename:\s*new-audio\.mp3/.test(colOut["a.osu"]) && colOut["a.osu"].includes("new-bg.jpg"), "collector serializes sibling notes/timing/preview/meta/keyCount and set-level asset names from docTag slots");
const expectedCreatedOut = src.replace("[TimingPoints]", '[Events]\n0,0,"new-bg.jpg",0,0\n\n[TimingPoints]').replace("AudioFilename: a.mp3", "AudioFilename: new-audio.mp3");
ok(colOut["ciel-memory-x"] === expectedCreatedOut, "untouched created Rate is carried into the save plan with set-level asset names synced");
const allColOut = await docCollect.collectEditedTexts({ suite: colSuite, createdDiffs: createdCol, currentFile: "b.osu", slots: { stores: new Map(), timingEdits: {}, previewEdits: {}, mapPatches: {} }, loadChart: async (_folder, file) => { if (file === "a.osu") return src; throw new Error("unexpected load " + file); }, includeAll: true });
ok(Object.keys(allColOut).sort().join(",") === "a.osu,ciel-memory-x" && /Title:\s*Test Song/.test(allColOut["a.osu"]) && allColOut["a.osu"].includes("2000,1") && allColOut["ciel-memory-x"] === src, "includeAll captures untouched original difficulties too for a complete project snapshot");
const projHelper = await import(pathToFileURL(join(dir, "projectSnapshot.js")).href);
const projBase = os.parseOsu(src);
const projEdited = os.parseOsu(src.replace("Version:Hard", "Version:Hard Edited").replace("OverallDifficulty:8", "OverallDifficulty:7"));
const projPatch = projHelper.snapshotMapPatch(projEdited);
ok(projPatch.meta.title === "Test Song" && projPatch.diff.name === "Hard Edited" && projPatch.diff.overallDifficulty === 7 && projHelper.snapshotPatchDiffers(projBase, projEdited) && !projHelper.snapshotPatchDiffers(projBase, os.parseOsu(src)), "project snapshot helper builds metadata patches and detects changes against the base chart");
const projSrc = ["editor/EditorShell.tsx", "editor/features/SideRailPanels.tsx", "editor/versionStore.ts", "editor/hooks/useDocumentHistory.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
ok(projSrc.includes('"project::" + setKey(suite)') && projSrc.includes("createProjectVersion") && projSrc.includes("includeAll: true") && projSrc.includes("docHistory.clearOtherDocs") && projSrc.includes("setCreatedDiffs(incomingCreated)") && !projSrc.includes('suite.folder + "::" + currentDiff.file + "::"'), "version snapshots are keyed by set identity and project-scoped for manual create, autosave, and cross-difficulty restore");
// P0-02：还原快照时其它难度以各自原谱为基线计算 dirty（只改音符也要进入保存计划）；恢复锁防重复/防覆盖。
const restoredSame = editStoreMod.createRestoredEditStore([{ id: "n1", column: 0, startTime: 2000, isHold: false }], [{ id: "n1", column: 0, startTime: 2000, isHold: false }]);
ok(restoredSame.getState().dirty === false, "restored store equals its original baseline when restored notes match the original chart");
const restoredEdited = editStoreMod.createRestoredEditStore([{ id: "n1", column: 0, startTime: 2000, isHold: false }], [{ id: "n1", column: 1, startTime: 2345, isHold: false }]);
ok(restoredEdited.getState().dirty === true, "restored store is dirty when restored notes differ from the original chart");
const snapSuite = { folder: "F", diffs: [mkDiff("a.osu", "A"), mkDiff("b.osu", "B")] };
const snapKeyB = docCollect.editorDocTag("F", "b.osu");
const snapOut = await docCollect.collectEditedTexts({ suite: snapSuite, currentFile: "a.osu", slots: { stores: new Map([[snapKeyB, restoredEdited]]), timingEdits: {}, previewEdits: {}, mapPatches: {} }, loadChart: async () => src });
ok(typeof snapOut["b.osu"] === "string" && snapOut["b.osu"].includes("2345,1") && snapOut["b.osu"] !== src, "notes-only restored sibling is serialized into the save plan instead of being skipped as clean");
ok(shellSaveText.includes("createRestoredEditStore(chartToManiaNotes(plan.base), plan.notes)") && shellSaveText.includes("restoringRef.current = true") && shellSaveText.includes("versions.restoreBusy") && shellSaveText.includes("versions.restoreStale") && !shellSaveText.includes("storesRef.current.set(plan.doc, createEditStore(plan.notes))"), "project snapshot restore baselines siblings on their own chart, locks re-entry, and aborts when edits changed during the async read");
ok(readFileSync(root + "editor/i18n/zh.ts", "utf8").includes('"versions.restoreStale"') && readFileSync(root + "editor/i18n/en.ts", "utf8").includes('"versions.restoreStale"') && readFileSync(root + "editor/i18n/zh.ts", "utf8").includes("只有当前难度可用撤销返回") && readFileSync(root + "editor/i18n/en.ts", "utf8").includes("only the current difficulty can be undone"), "restore lock/stale copy exists in zh and en and documents the undo scope");
// ---- C2/C10/C3/C4/D6：map 补丁归一化、设计资源指纹、快照/恢复并发守卫、恢复后清理多余 store/槽位 ----
const mergeNP = typeof projHelper.mergeNormalizedMapPatch === "function" ? projHelper.mergeNormalizedMapPatch : () => undefined;
const designFP = typeof projHelper.designAssetFingerprint === "function" ? projHelper.designAssetFingerprint : () => "";
const guardEq = typeof projHelper.snapshotGuardEqual === "function" ? projHelper.snapshotGuardEqual : () => true;
const npBaseMeta = { title: "Test Song", artist: "Composer" };
const npBaseDiff = { name: "Hard", overallDifficulty: 8, hpDrainRate: 7, keyCount: 4, beatmapId: "" };
ok(mergeNP(null, { meta: { title: "Test Song" }, diff: { name: "Hard" } }, npBaseMeta, npBaseDiff) === null, "C4/D6: a map patch whose fields all equal the baseline yields no slot");
const np1 = mergeNP(null, { meta: { title: "Renamed", artist: "Composer" }, diff: { overallDifficulty: 8, keyCount: 5 } }, npBaseMeta, npBaseDiff);
ok(!!np1 && np1.meta.title === "Renamed" && np1.meta.artist === undefined && np1.diff.keyCount === 5 && np1.diff.overallDifficulty === undefined, "C4/D6: only fields that differ from the baseline stay in the slot");
ok(mergeNP(np1, { meta: { title: "Test Song" }, diff: { keyCount: 4 } }, npBaseMeta, npBaseDiff) === null, "C4/D6: setting fields back to their baseline clears the slot instead of leaving an equal patch");
const np3 = mergeNP(np1, { meta: { title: undefined }, diff: { beatmapId: "123" } }, npBaseMeta, npBaseDiff);
ok(!!np3 && np3.meta.title === "Renamed" && np3.diff.keyCount === 5 && np3.diff.beatmapId === "123", "C4/D6: undefined patch entries do not erase earlier edits");
ok(designFP({ audio: { name: "a.mp3", url: "u1" }, background: null, video: null, backgroundRemoved: false, videoRemoved: false }) !== designFP({ audio: { name: "a.mp3", url: "u2" }, background: null, video: null, backgroundRemoved: false, videoRemoved: false }) && designFP({ audio: null, background: null, video: { name: "v.mp4", url: "u", offsetMs: 0 }, backgroundRemoved: false, videoRemoved: false }) !== designFP({ audio: null, background: null, video: { name: "v.mp4", url: "u", offsetMs: 500 }, backgroundRemoved: false, videoRemoved: false }) && designFP({ audio: null, background: null, video: null, backgroundRemoved: false, videoRemoved: false }) !== designFP({ audio: null, background: null, video: null, backgroundRemoved: true, videoRemoved: false }) && designFP({ audio: null, background: null, video: null, backgroundRemoved: false, videoRemoved: false }) !== designFP({ audio: null, background: null, video: null, backgroundRemoved: false, videoRemoved: true }), "C2/C10: design asset fingerprint covers audio/background/video urls, video offset and both removed flags");
const gA = { docTag: "F::a.osu::orig", stores: "s1", timing: "t1", preview: "p1", patches: "m1", created: "c1", design: "d1" };
ok(guardEq(gA, { ...gA }) && !guardEq(gA, { ...gA, design: "d2" }) && !guardEq(gA, { ...gA, stores: "s2" }) && !guardEq(gA, { ...gA, docTag: "x" }) && !guardEq(gA, { ...gA, created: "c2" }), "C2/C10: snapshot guard detects design/store/document/created changes during async snapshot or restore");
ok(shellSaveText.includes("function currentSnapshotGuard(") && shellSaveText.includes("const startGuard = currentSnapshotGuard();") && shellSaveText.includes("if (!snapshotGuardEqual(startGuard, currentSnapshotGuard())) return null;") && (shellSaveText.match(/snapshotGuardEqual\(startGuard, currentSnapshotGuard\(\)\)/g) || []).length >= 2 && shellSaveText.includes("designAssetFingerprint(") && shellSaveText.includes("designStateRef.current"), "C2/C10: makeSnapshot and restoreSnapshot share the guard (including design assets) and makeSnapshot aborts when the guard changed");
ok((shellSaveText.match(/snapshotGuardEqual\(startGuard, currentSnapshotGuard\(\)\)/g) || []).length >= 2 && shellSaveText.includes("versions.restoreStale") && shellSaveText.includes("designStateRef"), "C2: restoreSnapshot fingerprint includes design assets and aborts stale restores");
ok(shellSaveText.includes("storesRef.current.delete(") && shellSaveText.includes("aliveDocs") && shellSaveText.includes("aliveDocs.has(doc)") && shellSaveText.includes("docHistory.clearOtherDocs(docTag)") && shellSaveText.includes("keepOnly(new Set<string>())"), "C3: restoring a snapshot drops EditStore and non-note slots whose created Rate no longer exists, while still clearing other docs' undo history");
// ---- 复审加强（风险复审第 1 步阻塞项）：C10 guard 不用 revision；D6 旧式恢复删等值槽；共用恢复锁；keepOnly 清 currentRef ----
const guardStore = new editStoreMod.EditStore([{ id: "n1", column: 0, startTime: 2000, isHold: false }]);
const guardSig0 = editStoreMod.notesSignature(guardStore.getState().notes);
const guardRev0 = guardStore.getState().revision;
guardStore.setTool("mirror"); guardStore.setSelection(new Set(["n1"]));
ok(guardStore.getState().revision > guardRev0 && editStoreMod.notesSignature(guardStore.getState().notes) === guardSig0, "C10: selection/tool changes bump revision without changing the notes signature used by the snapshot guard");
guardStore.addNotes([{ id: "n2", column: 1, startTime: 3000, isHold: false }]);
ok(editStoreMod.notesSignature(guardStore.getState().notes) !== guardSig0, "C10: a note edit during an async sibling read changes the guard signature");
const shellStoresFpFn = (shellSaveText.match(/function storesFingerprint\(\): string \{[\s\S]*?\n  \}/) || [""])[0];
ok(shellStoresFpFn.includes("notesSignature(s.getState().notes)") && !shellStoresFpFn.includes("getState().revision"), "C10: storesFingerprint hashes note content instead of revision, so UI selection/tool changes cannot discard a snapshot");
const shellGuardFn = (shellSaveText.match(/function currentSnapshotGuard\(\): SnapshotGuard \{[\s\S]*?\n  \}/) || [""])[0];
ok(["docTag", "stores", "timing", "preview", "patches", "created", "design"].every((f) => shellGuardFn.includes(f + ":")) && shellGuardFn.includes("design: designStateRef.current"), "C2/C10: currentSnapshotGuard fills every guard field, including design state");
const shellLegacyRestore = shellSaveText.slice(shellSaveText.indexOf("if (!entry.project) {"), shellSaveText.indexOf("const project = entry.project;"));
ok(shellLegacyRestore.includes("snapshotPatchDiffers(chart, parsed)") && shellLegacyRestore.includes("delete next[docTag]") && !shellLegacyRestore.includes("setMapPatches((prev) => ({ ...prev, [docTag]: snapshotMapPatch(parsed) }))"), "D6: legacy single-difficulty snapshot restore also removes the map patch slot when it equals the base chart");
const shellAliveBlock = shellSaveText.slice(shellSaveText.indexOf("const aliveDocs = new Set<string>();"), shellSaveText.indexOf("setTimingEdits(nextTiming);"));
ok(shellAliveBlock.includes("aliveDocs.add(editorDocTag(suite.folder, d.file, null))") && shellAliveBlock.includes("aliveDocs.add(editorDocTag(suite.folder, c.file, c.id))") && shellAliveBlock.includes("if (!aliveDocs.has(doc)) delete nextTiming[doc]") && shellAliveBlock.includes("if (!aliveDocs.has(doc)) delete nextPreview[doc]") && shellAliveBlock.includes("if (!aliveDocs.has(doc)) delete nextPatches[doc]") && shellAliveBlock.includes("if (!aliveDocs.has(key)) storesRef.current.delete(key)"), "C3: restore cleanup builds live doc tags from originals plus incoming created Rates and prunes timing/preview/patches/stores by those exact keys");
const shellMakeSnapFn = shellSaveText.slice(shellSaveText.indexOf("async function makeSnapshot()"), shellSaveText.indexOf("/* 快照恢复的会话锁"));
ok(shellMakeSnapFn.includes("if (restoringRef.current) return null;"), "C10: makeSnapshot shares the restore lock and returns nothing while a restore is pending");
const keepBook = { a: { past: [{ doc: "a", n: 1 }], future: [] }, b: { past: [{ doc: "b", n: 2 }], future: [{ doc: "b", n: 3 }] } };
dh.keepOnlyHistories(keepBook, new Set(["b"]));
ok(keepBook.a === undefined && keepBook.b.past.length === 1 && keepBook.b.future.length === 1, "C3: keepOnlyHistories drops histories of removed documents and keeps live ones");
const docHistoryHookText = readFileSync(root + "editor/hooks/useDocumentHistory.ts", "utf8");
ok(/const keepOnly = \(docs: ReadonlySet<string>\): void => \{[\s\S]*?if \(currentRef\.current && !docs\.has\(currentRef\.current\.doc\)\) currentRef\.current = null;/.test(docHistoryHookText), "C3: keepOnly clears the current snapshot when its document was removed");
// ---- C8：清理已保存 Rate 草稿要校验 writeJSON；载入时按稳定 draftId 去重（旧数据才回退 name+rate）----
ok(shellSaveText.includes("unsavedRateDrafts(") && !shellSaveText.includes("filter((c) => !suiteDiffs.some((d) => d.name === c.name && (d.rate ?? 1) === c.rate))"), "C8: EditorShell loads Rate drafts through stable draft identity instead of name+rate-only filtering");
ok(/if \(!writeJSON\(rateDiffsKey, left\)\)[\s\S]{0,500}?setNotice\(/.test(shellSaveText) && shellSaveText.includes("setCreatedDiffs(left)"), "C8: Rate draft cleanup checks the writeJSON result and keeps the draft with a notice when cleanup fails");
ok(readFileSync(root + "editor/i18n/zh.ts", "utf8").includes('"shell.rateDraftCleanupFailed"') && readFileSync(root + "editor/i18n/en.ts", "utf8").includes('"shell.rateDraftCleanupFailed"'), "C8: Rate draft cleanup failure notice exists in zh and en");
ok(shellSaveText.includes("function setNormalizedMapPatch(") && shellSaveText.includes("mergeNormalizedMapPatch<MapSettingsMeta, MapSettingsDiff>(prev[docTag], patch, baseMetaValues, baseDiffValues)") && /function applyMetaPatch\([\s\S]*?setNormalizedMapPatch\(/.test(shellSaveText) && /function applyDiffPatch\([\s\S]*?setNormalizedMapPatch\(/.test(shellSaveText) && /function remapKeyCount\([\s\S]*?setNormalizedMapPatch\(/.test(shellSaveText) && !shellSaveText.includes("return { ...prev, [docTag]: { ...base, meta: { ...base.meta, ...patch } } }; });") && !shellSaveText.includes("return { ...prev, [docTag]: { ...base, diff: { ...base.diff, ...patch } } }; });"), "C4/D6: metadata/diff/key-count patch setters go through mergeNormalizedMapPatch and stop leaving baseline-equal slots");
// ---- P0-03：来源身份（来源 + 曲库指纹 + folder）统一用于读谱/写回核验与收藏、歌单、版本、星级缓存 ----
ok(identity.hashLibraryRoot("E:\\Songs\\") === identity.hashLibraryRoot("e:/songs") && identity.hashLibraryRoot("C:/Songs/A") !== identity.hashLibraryRoot("C:/Songs/B") && identity.hashLibraryRoot("") === "", "library root fingerprint normalizes Windows path/case and leaves unknown roots without identity");
const idBase = mkSuite();
const libA = { ...idBase, source: { kind: "library", libraryId: "lib-aaaaaaaa" } };
const libB = { ...idBase, source: { kind: "library", libraryId: "lib-bbbbbbbb" } };
const local = { ...idBase, source: { kind: "local" } };
const unknownLib = { ...idBase, source: { kind: "library", libraryId: "" } };
ok(identity.setKey(libA) === "library::lib-aaaaaaaa::lib-song" && identity.setKey(local) === "local::lib-song" && identity.setKey(idBase) === "local::lib-song" && identity.sourceOf(idBase).kind === "local" && identity.sourceOf(unknownLib).kind === "library" && identity.setKey(unknownLib) === "library::::lib-song" && identity.setKey(unknownLib) !== identity.setKey(local), "identity key separates source/library/folder; missing source defaults to local while an unknown-root library keeps its own key space");
ok(identity.resolveWriteBackTarget(unknownLib, "lib-aaaaaaaa", [libA, unknownLib]) === null && identity.canWriteBack({ kind: "library", libraryId: "" }, "lib-aaaaaaaa") === false, "library set with an empty root fingerprint never writes back");
ok(identity.tagLibrarySets([idBase], "lib-aaaaaaaa")[0].source.libraryId === "lib-aaaaaaaa" && identity.tagLocalSets([libA, idBase]).every((x) => x.source.kind === "local"), "scan tagging stamps library source and local tagging never leaks a library source into local projects");
const amb = identity.migrateLegacyKeys(["lib-song", "library::lib-bbbbbbbb::lib-song"], [libA, local]);
ok(!amb.changed && amb.keys[0] === "lib-song" && amb.keys[1] === "library::lib-bbbbbbbb::lib-song", "legacy bare folder with same-name ambiguity stays pending and scoped keys are untouched");
const migrated = identity.migrateLegacyKeys(["lib-song"], [libB]);
ok(migrated.changed && migrated.keys[0] === "library::lib-bbbbbbbb::lib-song", "legacy bare folder migrates only when it matches exactly one loaded set");
const sw1 = identity.resolveWriteBackTarget(libA, "lib-aaaaaaaa", [libA, local]);
ok(!!sw1 && sw1 === libA, "library set writes back only when its source fingerprint matches the current library root and scanned set");
ok(identity.resolveWriteBackTarget(libA, "lib-cccccccc", [libA, local]) === null && identity.resolveWriteBackTarget(libB, "lib-aaaaaaaa", [libA, libB, local]) === null, "a set from another library never writes back after switching the library root");
ok(identity.resolveWriteBackTarget(local, "lib-aaaaaaaa", [libA, local]) === null && identity.resolveWriteBackTarget({ folder: "lib-song" }, "lib-aaaaaaaa", [libA]) === null && identity.resolveWriteBackTarget(libA, "", [libA]) === null, "local and unknown-source sets never write back to the library");
const idAppSrc = readFileSync(root + "app/App.tsx", "utf8");
const idShellSrc = readFileSync(root + "editor/EditorShell.tsx", "utf8");
const idRatingSrc = readFileSync(root + "editor/useSetRatings.ts", "utf8");
const idSaveSrc = readFileSync(root + "editor/lib/saveEditedSet.ts", "utf8");
const idQuerySrc = readFileSync(root + "main/library/query.ts", "utf8");
ok(idAppSrc.includes("const savingSet = activeSet ?? editorSet ?? null;") && idAppSrc.includes("resolveWriteBackTarget(savingSet") && idAppSrc.includes("tagLibrarySets(batch, libraryId)") && idAppSrc.includes("tagLocalSets(loadLocalProjects())") && !idAppSrc.includes("remoteSetsRef.current.find((item) => item.folder === activeSet.folder)") && idAppSrc.includes('source: { kind: "local" }'), "App verifies write-back target by identity, tags scanned/local sets, and stores local copies as local");
ok(idAppSrc.includes("favs.has(key)") && idAppSrc.includes("toggleFavorite(key)") && idAppSrc.includes("migrateLegacyKeys") && idAppSrc.includes("folder={picker.key}") && idAppSrc.includes("setByKey.get(f)") && !idAppSrc.includes("favs.has(s.folder)") && !idAppSrc.includes("favs.has(x.folder)"), "favorites, picker, playlists and legacy migration use scoped identity keys in App");
ok(idAppSrc.includes("setByKey.get(selected.key)") && idAppSrc.includes("key: targetKey") && idAppSrc.includes("key: localKey") && idAppSrc.includes("source: source.source"), "selection and post-save state are keyed by set identity");
ok(idShellSrc.includes('"project::" + setKey(suite)') && !idShellSrc.includes('"project::" + suite.folder') && idShellSrc.includes('ratings[setKey(suite) + "::" + item.file]') && !idShellSrc.includes("ratings[suite.folder") && idShellSrc.includes('loadChartFor(suiteSourceKind === "library"') && idShellSrc.includes("STORAGE_PREFIXES.rateDiffs + setKey(suite)"), "editor reads charts by fixed source, keys versions/ratings/Rate drafts by identity");
ok(idRatingSrc.includes("loadChartFor(source") && idRatingSrc.includes("const scope = suite ? setKey(suite)") && idRatingSrc.includes('scope + "::" + d.file') && !idRatingSrc.includes('folder + "::" + d.file'), "set ratings cache and chart reads are scoped by set identity and source");
ok(idSaveSrc.includes("loadChartFor(input.suite?.source") && !idSaveSrc.includes("io?.loadChart ?? loadChart)"), "save plan reads sibling charts by the opened source instead of local-first loading");
ok(idQuerySrc.includes("liked.has(setKey(song))") && !idQuerySrc.includes("liked.has(song.folder)"), "liked-only query matches scoped identity keys, so same-name sets stay separate");
// 复审补丁：旧记录迁移时序、fallback 来源、参考星级 scope、旧 Rate/书签歧义、映射面板来源读取与最近编辑。
ok(idAppSrc.includes('if (scan !== "ok" || sets.length === 0) return;') && idAppSrc.includes('}, [scan, sets, favs, playlists]);') && idAppSrc.includes("legacyRateDraftsAllowed={!activeSet || sets.filter((s) => s.folder === activeSet.folder).length <= 1}") && idAppSrc.includes("rememberEdit(recentEditsRef.current, targetKey)") && idAppSrc.includes("rememberEdit(recentEditsRef.current, localKey)"), "legacy favorites/playlists wait for a completed library scan; legacy Rate/bookmark fallback is disabled on same-name ambiguity; recent edits use identity keys");
ok(idShellSrc.includes('import { hashLibraryRoot, setKey, tagLibrarySets } from "../app/setIdentity"') && idShellSrc.includes("tagLibrarySets(list, libraryId)") && idShellSrc.includes("const legacyRateDiffsKey = suite && legacyRateDraftsAllowed ?") && idShellSrc.includes("useEditorBookmarks(suite, currentDiff, (n) => t(\"shell.defaultBookmark\", { n }), bookmarkIO, legacyRateDraftsAllowed, loadedText)"), "EditorShell fallback library sets carry a library source and legacy Rate drafts/bookmarks are read only when unambiguous");
const refScopeSrc = readFileSync(root + "editor/lib/referenceDifficulty.ts", "utf8") + readFileSync(root + "editor/hooks/useReferenceMode.ts", "utf8");
ok(refScopeSrc.includes("scope: setKey(suite)") && refScopeSrc.includes('ratings[scope + "::" + a.file]') && !refScopeSrc.includes('folder + "::"'), "reference candidates read the same set-scoped rating keys that useSetRatings writes");
const bmSrc = readFileSync(root + "editor/hooks/useEditorBookmarks.ts", "utf8");
ok(bmSrc.includes("io.prefix + setKey(suite)") && bmSrc.includes("legacyAllowed && suite") && bmSrc.includes("if (raw === null && legacyKey) raw = io.read(legacyKey)"), "bookmarks are stored under the set identity key with legacy bare-folder read only when unambiguous");
const mapSrc = readFileSync(root + "main/mapping/MarathonPanel.tsx", "utf8") + readFileSync(root + "main/mapping/MergePackPanel.tsx", "utf8");
ok(!mapSrc.includes("loadChart(") && mapSrc.includes("loadChartFor(s.source, s.folder, d.file)"), "merge/marathon resource lookup reads charts from each set's own source");
const filterSrc = readFileSync(root + "app/hooks/useLibraryFilters.ts", "utf8");
ok(filterSrc.includes("recentEdits[setKey(b)]") && !filterSrc.includes("recentEdits[song.folder]"), "recent-edit view looks up scoped set keys");
// ---- P0-04：内存 Rate ID 与目标 .osu 文件名分离；新建文件不覆盖已有文件；成功落盘后才清理草稿 ----
const cf = await import(pathToFileURL(join(dir, "chartFile.js")).href);
ok(cf.isTargetOsuFile("a.osu") && !cf.isTargetOsuFile("ciel-memory-x") && !cf.isTargetOsuFile("../a.osu") && !cf.isTargetOsuFile("a") && cf.isMemoryRateId("ciel-memory-x") && !cf.isMemoryRateId("ciel-rate-abc-1.osu"), "target .osu filename check rejects memory ids and path segments while recognizing legal files");
const genF = cf.makeRateFileName(new Set(["ciel-rate-abc-1.osu", "CIEL-RATE-ABC-2.OSU"]), 0, parseInt("abc", 36));
ok(/^ciel-rate-[0-9a-z]+-\d+\.osu$/.test(genF.file) && genF.file !== "ciel-rate-abc-1.osu" && genF.file.toLowerCase() !== "ciel-rate-abc-2.osu" && genF.seq >= 3, "new Rate target names are legal .osu and skip taken names case-insensitively");
// 一次保存两个内存 Rate：分别得到不同合法目标名，原难度文件名保持；写盘键里没有 ciel-memory-*。
const multiRateSuite = { ...mkSuite(), diffs: [...mkSuite().diffs, { ...mkDiff("ciel-memory-r1", "1.2x"), rate: 1.2 }, { ...mkDiff("ciel-memory-r2", "1.5x"), rate: 1.5 }] };
saved = []; const mr = await sv.saveEditedSet(mkInput({ suite: multiRateSuite, currentDiff: multiRateSuite.diffs[2], diffName: "1.2x", text: src, editedTexts: { "ciel-memory-r2": src } }), ioOk);
const mrFiles = saved.map((w) => w.file);
const mrRates = mrFiles.filter((f) => /^ciel-rate-[0-9a-z]+-\d+\.osu$/.test(f));
ok(mr.ok && mrFiles.length === 4 && mrFiles.includes("a.osu") && mrFiles.includes("b.osu") && mrRates.length === 2 && new Set(mrFiles).size === 4 && mrRates.includes(mr.activeFile) && !mrFiles.some((f) => f.startsWith("ciel-memory-")) && mr.set.diffs.some((d) => d.file === mr.activeFile && d.rate === 1.2) && mr.set.diffs.some((d) => d.rate === 1.5), "multiple memory Rates get distinct legal .osu target names in one save plan while original files keep their names");
// 已在 suite 上是合法 .osu 名的 Rate（新格式/已保存）保持原名，不会再次改名。
const namedRateSuite = { ...mkSuite(), diffs: [...mkSuite().diffs, { ...mkDiff("ciel-rate-real-1.osu", "1.2x"), rate: 1.2 }] };
saved = []; const namedRate = await sv.saveEditedSet(mkInput({ suite: namedRateSuite, currentDiff: namedRateSuite.diffs[2], diffName: "1.2x", text: src }), ioOk);
ok(namedRate.ok && namedRate.activeFile === "ciel-rate-real-1.osu" && saved.some((w) => w.file === "ciel-rate-real-1.osu"), "a Rate that already has a legal .osu target name keeps it on save");
const p04Shell = readFileSync(root + "editor/EditorShell.tsx", "utf8");
const p04App = readFileSync(root + "app/App.tsx", "utf8");
const p04Main = readFileSync(root + "src-tauri/src/main.rs", "utf8");
const p04Save = readFileSync(root + "editor/lib/saveEditedSet.ts", "utf8");
const p04Zh = readFileSync(root + "editor/i18n/zh.ts", "utf8");
const p04En = readFileSync(root + "editor/i18n/en.ts", "utf8");
ok(p04Shell.includes("|| createdDiffs.length > 0") && p04Shell.includes("!savedIds.has(c.id)") && p04Shell.includes("shell.exitBodyRateLibrary") && p04Shell.includes("shell.exitBodyRateLocal") && p04Shell.includes("unsavedRateDrafts(list, suiteDiffs)") && p04Shell.includes("if (!writeJSON(rateDiffsKey, left))"), "creating a Rate marks the document dirty; saved drafts are cleared only after a successful save, the cleanup write is checked, and already-saved drafts are filtered out by draft identity; exit dialog names the destination");
ok(p04Save.includes("makeRateFileName(takenTargets") && p04Save.includes("isMemoryRateId(raw)") && p04Save.includes("const activeFile = active ? targetOf(active.file)"), "save plan maps memory Rate ids to legal target file names instead of leaking ids into writes");
ok(p04App.includes("isTargetOsuFile(w.file)") && p04App.includes("exclusive: !originalFiles.has(w.file)") && p04App.includes("loadLibraryChart(source.folder, file)") && p04App.includes("const finalActiveFile = rename.get(activeFile) ?? activeFile"), "library write-back probes for existing Rate files, renames on collision, syncs activeFile/saved, and marks new files exclusive");
const librarySave = readFileSync(root + "src-tauri/src/library_save.rs", "utf8");
ok(p04Main.includes("#[serde(default)]") && librarySave.includes("exclusive && original.is_some()") && librarySave.includes('return Err("exists".to_string());'), "backend keeps .osu validation and rejects exclusive overwrite of an existing target");
ok(p04Zh.includes('"shell.exitBodyRateLibrary"') && p04En.includes('"shell.exitBodyRateLibrary"') && p04Zh.includes('"shell.exitBodyRateLocal"') && p04En.includes('"shell.exitBodyRateLocal"'), "Rate save-destination copy exists in zh and en");
// ---- P1-06/07：版本快照自动/手动淘汰、按项目恢复标记、删除失败保留原项、快照含设计资源 ----
for (let i = 0; i < 25; i += 1) vs.createProjectVersion("project::auto-evict", { folder: "F", activeFile: null, documents: [] }, "auto" + i, true);
const manualKeep = vs.createProjectVersion("project::auto-evict", { folder: "F", activeFile: null, documents: [] }, "manual", false);
const autoList = vs.listVersions("project::auto-evict");
ok(autoList.length === 20 && !!manualKeep && autoList.some((v) => v.stamp === manualKeep.stamp) && autoList.filter((v) => v.auto === true).length === 19, "25 automatic snapshots + 1 manual: the manual one survives and automatic ones are evicted first at the 20 cap");
const trimmed5 = vs.trimSnapshots(autoList, 5);
ok(trimmed5.length === 5 && trimmed5.some((v) => v.stamp === manualKeep.stamp), "emergency trim to 5 still prefers keeping manual snapshots");
vs.markRecovery("project::A", "stamp-a", 100); vs.markRecovery("project::B", "stamp-b", 200);
ok(vs.readRecovery("project::A")?.stamp === "stamp-a" && vs.readRecovery("project::B")?.stamp === "stamp-b" && vs.readRecovery()?.stamp === "stamp-b", "recovery markers are stored per project (no-arg read still returns the newest)");
vs.clearRecovery("project::A");
ok(vs.readRecovery("project::A") === null && vs.readRecovery("project::B")?.stamp === "stamp-b", "clearing one project's recovery marker keeps the other project's marker");
localStorage.clear();
const dv1 = vs.createVersion("project::del-fail", "t1", "a");
const dv2 = vs.createVersion("project::del-fail", "t2", "b");
localStorage.failValue = '"stamp":"v';
const delResult = vs.removeVersion("project::del-fail", dv2.stamp);
localStorage.failValue = null;
ok(!!dv1 && !!dv2 && delResult === null && vs.listVersions("project::del-fail").length === 2 && vs.listVersions("project::del-fail").some((v) => v.stamp === dv2.stamp), "failed snapshot delete returns null and keeps the original list");
ok(vs.removeVersion("project::del-fail", dv2.stamp)?.length === 1, "snapshot delete succeeds after storage recovers");
const vsSrc = readFileSync(root + "editor/versionStore.ts", "utf8");
const sideSrc = readFileSync(root + "editor/features/SideRailPanels.tsx", "utf8");
const editSrc2 = readFileSync(root + "editor/EditorShell.tsx", "utf8");
const vZh = readFileSync(root + "editor/i18n/zh.ts", "utf8");
const vEn = readFileSync(root + "editor/i18n/en.ts", "utf8");
ok(vsSrc.includes("export function trimSnapshots") && vsSrc.includes("if (out[i].auto)") && vsSrc.includes("trimSnapshots(all, 5)") && vsSrc.includes("removeVersion(key: string, stamp: string): VersionSnapshot[] | null") && vsSrc.includes("readRecovery(key?: string)"), "version store evicts automatic snapshots first, falls back to 5 entries, reports delete write failure, and keeps per-project recovery markers");
ok(sideSrc.includes("if (next === null) { setMessage(t(\"versions.deleteFailed\")); return; }") && sideSrc.includes("refreshTick") && vZh.includes('"versions.deleteFailed"') && vEn.includes('"versions.deleteFailed"'), "version panel keeps entries and shows a failure when a delete write fails, and refreshes on the autosave tick");
ok(editSrc2.includes("const delay = Math.min(8000, Math.max(0, since + 60000 - Date.now()))") && editSrc2.includes("createProjectVersion(versionStoreKey, snap.project, t(\"versions.autosaveLabel\"), true)") && editSrc2.includes("readRecovery(versionStoreKey)") && editSrc2.includes("clearRecovery(versionStoreKey ?? undefined)") && editSrc2.includes("assets: {") && editSrc2.includes("if (assets) {") && editSrc2.includes("setVersionTick((n) => n + 1)"), "autosave has a 60s max wait, marks automatic snapshots, stores design assets in snapshots, restores them, and ticks the panel");
// ---- P1-08：Rate 精确倍率输入、累计命名预览、事件/书签随倍率缩放与音频提示 ----
const rateSrc = src.replace("[Metadata]", "[Editor]\nBookmarks: 15000, 30000\n\n[Events]\n0,0,\"bg.jpg\",0,0\n2,60000,70000\nVideo,60000,\"v.mp4\"\n\n[Metadata]");
const rateText = oe.createRateOsuText(rateSrc, [{ id: "n1", column: 0, startTime: 60000, endTime: undefined, isHold: false }], 4, 1.25, "EASY 1.25x");
ok(rateText.includes("2,48000,56000") && rateText.includes('Video,48000,"v.mp4"') && rateText.includes('0,0,"bg.jpg"') && /Bookmarks:\s*12000,\s*24000/.test(rateText) && rateText.includes("60000") === false && rateText.includes("AudioFilename: a.mp3"), "rate 1.25× rescales a 60s break/video and bookmarks (48s/12s/24s), leaves background untouched, and keeps the original audio reference");
// A13：带故事板事件（4/5/6）的谱面建 Rate 时，Sprite/command 内部时间、Sample 时间与 Animation frameDelay 同步缩放；T/L 块内相对时间与循环次数不动。
const sbRateSrc = src.replace("[Metadata]", ["[Events]", '0,0,"bg.jpg",0,0', '4,3,Centre,"sb/sprite.png",320,240', '5,3000,0,"sb/hit.wav",100', 'Sample,4000,0,"sb/hit2.wav",80', '6,3,Centre,"sb/anim.png",320,240,4,100,LoopForever', ' F,0,1000,2000,0,1', ' M,0,1000,2000,0,0,640,480', ' T,0,3000', '  F,0,0,500,0,1', ' L,0,4000,2', '  F,0,0,200,0,1', "", "[Metadata]"].join("\n"));
const sbRate = oe.createRateOsuText(sbRateSrc, [{ id: "n1", column: 0, startTime: 6000, endTime: undefined, isHold: false }], 4, 1.5, "SB 1.50x");
ok(sbRate.includes('4,3,Centre,"sb/sprite.png",320,240') && sbRate.includes('5,2000,0,"sb/hit.wav",100') && sbRate.includes('Sample,2667,0,"sb/hit2.wav",80') && sbRate.includes('6,3,Centre,"sb/anim.png",320,240,4,67,LoopForever'), "A13: Rate scaling handles storyboard 4/5/6 (Sprite/Sample/Animation) lines including sample time and animation frame delay");
ok(sbRate.includes(" F,0,667,1333,0,1") && sbRate.includes(" M,0,667,1333,0,0,640,480") && sbRate.includes(" T,0,2000") && sbRate.includes(" L,0,2667,2") && sbRate.includes("  F,0,0,500,0,1") && sbRate.includes("  F,0,0,200,0,1"), "A13: absolute Sprite/command times scale with the Rate while trigger/loop nested relative times and loop counts stay intact");
// A16：chartToOsuText 的时序红线/绿线按时间合并排序（同刻红线在前）；导出后解析不再重排。
const ordChart = { title: "T", artist: "A", creator: "M", version: "V", keys: 4, bpm: 120, offset: 0, notes: [{ column: 0, start: 2500 }], timings: [{ time: 1000, bpm: 180 }, { time: 500, bpm: 120 }], svs: [{ time: 1000, sv: 0.25 }, { time: 200, sv: 2 }, { time: 500, sv: 0.5 }] };
const ordText = cv.chartToOsuText(ordChart);
const timingBody = ordText.slice(ordText.indexOf("[TimingPoints]"), ordText.indexOf("[HitObjects]"));
const tp200 = timingBody.indexOf("200,-50,");
const tp500r = timingBody.indexOf("500,500,");
const tp500g = timingBody.indexOf("500,-200,");
const tp1000r = timingBody.indexOf("1000,333.3333333333333,");
const tp1000g = timingBody.indexOf("1000,-400,");
ok(tp200 >= 0 && tp200 < tp500r && tp500r < tp500g && tp500g < tp1000r && tp1000r < tp1000g, "A16: chartToOsuText writes red/green timing lines merged in time order (red first at equal time)");
const ordBack = cv.parseOsuChart(ordText);
ok(ordBack.timings.map((t) => Math.round(t.time)).join(",") === "500,1000" && ordBack.svs.map((t) => Math.round(t.time)).join(",") === "200,500,1000", "A16: parsing the exported text preserves the emitted timing order (no reordering on round-trip)");
// A16: single fallback red line is still emitted when no red timings exist.
const ordFallback = cv.chartToOsuText({ ...ordChart, timings: [], offset: 250 });
ok(ordFallback.includes("250,500,4,1,0,100,1,0") && ordFallback.includes("200,-50,"), "A16: fallback red line merges with SV lines by time when timings are absent");
// ---- A11: 压缩包解压上限、缺资源不回退唯一资源、Quaver 资源名去引号 ----
const zg = await import(pathToFileURL(join(dir, "zipGuards.js")).href);
ok(zg.unquoteAssetName(' "song.mp3" ') === "song.mp3" && zg.unquoteAssetName("'bg.jpg'") === "bg.jpg" && zg.unquoteAssetName("plain.ogg") === "plain.ogg", "A11: Quaver asset names are unquoted before lookup");
const zipAssetFiles = [{ name: "a.osu" }, { name: "maps/a2.osu" }, { name: "audio/a.mp3" }, { name: "audio/b.mp3" }, { name: "img/x.png" }, { name: "maps/img/y.png" }];
const zipByPath = new Map(zipAssetFiles.map((f) => [f.name.toLowerCase(), f]));
const zipBase = new Map();
for (const f of zipAssetFiles) { const b = f.name.split("/").pop().toLowerCase(); const prev = zipBase.get(b); zipBase.set(b, { entry: f, count: (prev?.count ?? 0) + 1 }); }
const zipUnique = (b) => { const hit = zipBase.get(b); return hit && hit.count === 1 ? hit.entry : undefined; };
ok(zg.findZipAssetEntry('"audio/a.mp3"', "a.osu", zipByPath, zipUnique)?.name === "audio/a.mp3" && zg.findZipAssetEntry("b.mp3", "a.osu", zipByPath, zipUnique)?.name === "audio/b.mp3" && zg.findZipAssetEntry("maps/img/y.png", "a.osu", zipByPath, zipUnique)?.name === "maps/img/y.png", "A11: zip assets resolve quoted names, unique base names and relative paths");
ok(zg.findZipAssetEntry("y.png", "maps/a2.osu", zipByPath, zipUnique)?.name === "maps/img/y.png", "A11: assets resolve relative to the chart's own folder");
ok(zg.findZipAssetEntry("missing.mp3", "a.osu", zipByPath, zipUnique) === undefined && zg.findZipAssetEntry("", "a.osu", zipByPath, zipUnique) === undefined && zg.findZipAssetEntry("x.png", "a.osu", zipByPath, zipUnique)?.name === "img/x.png", "A11: a missing declared asset never falls back to the archive's only/other audio or image");
// 复审场景：包里只有一个 b.mp3，A 谱面声明缺失的 a.mp3 不能挂上 b.mp3。
const oneAudioPath = new Map([["a.osu", { name: "A.osu" }], ["b.osu", { name: "B.osu" }], ["b.mp3", { name: "b.mp3" }]]);
const oneAudioUnique = (b) => { const hit = oneAudioPath.get(b + ".mp3"); return hit; };
ok(zg.findZipAssetEntry("a.mp3", "A.osu", oneAudioPath, oneAudioUnique) === undefined && zg.findZipAssetEntry("b.mp3", "B.osu", oneAudioPath, oneAudioUnique)?.name === "b.mp3", "A11: chart A missing its audio does not borrow chart B's only audio in the same archive");
const zipLimit = zg.ZIP_LIMITS;
ok(zipLimit.entries > 0 && zg.inspectZipArchive([{ name: "a.osu", _data: { uncompressedSize: 10 } }, { name: "b.mp3", _data: { uncompressedSize: 20 } }]).error === null, "A11: small zip archives pass the guard");
const zipMany = Array.from({ length: zipLimit.entries + 1 }, (_, i) => ({ name: "f" + i + ".osu", _data: { uncompressedSize: 1 } }));
ok(zg.inspectZipArchive(zipMany).error === "too-many-entries", "A11: zip archives over the entry limit are rejected");
ok(zg.inspectZipArchive([{ name: "a", _data: { uncompressedSize: zipLimit.entryBytes + 1 } }]).error === "entry-too-large", "A11: a single oversized zip entry is rejected");
const zipTotal = Array.from({ length: Math.ceil(zipLimit.totalBytes / zipLimit.entryBytes) + 1 }, (_, i) => ({ name: "big" + i + ".bin", _data: { uncompressedSize: zipLimit.entryBytes } }));
ok(zg.inspectZipArchive(zipTotal).error === "too-large", "A11: an archive whose uncompressed content exceeds the total limit is rejected");
ok(zg.inspectZipArchive([{ name: "a/b/c", _data: { uncompressedSize: 1 } }], { ...zipLimit, pathDepth: 2 }).error === "path-too-deep" && zg.inspectZipArchive([{ name: "abcdef", _data: { uncompressedSize: 1 } }], { ...zipLimit, nameLength: 3 }).error === "name-too-long", "A11: zip path nesting and entry name length limits are enforced");
const guardZip = await JSZip.loadAsync(await (async () => { const z = new JSZip(); z.file("a.osu", "x"); z.file("dir/b.osu", "y"); return z.generateAsync({ type: "nodebuffer" }); })());
ok(zg.inspectZipArchive(Object.values(guardZip.files)).error === null && zg.inspectZipArchive(Object.values(guardZip.files)).files === 2 && zg.inspectZipArchive(Object.values(guardZip.files), { ...zipLimit, entries: 1 }).error === "too-many-entries", "A11: guard inspects real JSZip archives and counts non-directory entries");
const projectActionsSrc2 = readFileSync(root + "main/mapping/useProjectActions.ts", "utf8");
ok(projectActionsSrc2.includes("inspectZipArchive(Object.values(zip.files)).error") && projectActionsSrc2.includes("findZipAssetEntry(name, chartEntryName, byPath, uniqueByBase)") && !projectActionsSrc2.includes("uniqueAudio") && !projectActionsSrc2.includes("uniqueImage") && projectActionsSrc2.includes("unquoteAssetName(field(rawText, \"AudioFile\"))") && projectActionsSrc2.includes("unquoteAssetName(rawText.match("), "A11: zip import enforces guard limits, never falls back to a unique archive asset, and unquotes Quaver asset names");
ok(readFileSync(root + "app/i18n.ts", "utf8").includes("error.importZipRejected"), "A11: oversized-archive rejection message exists in the app dictionary");
const duplicateRate = oe.rateDifficultyName("EASY 1.20x", 1.5, ["EASY 1.50x"]);
ok(duplicateRate === "EASY 1.50x (2)" && railLabels.railDifficultyLabelParts(duplicateRate).suffix === "1.50x (2)" && railLabels.railDifficultyLabelParts("Long Name [1.25x Rate]").name === "Long Name", "rate duplicates and legacy names keep visible suffixes");
ok(oe.rateDifficultyName("EASY 1.20x", 1.5) === "EASY 1.50x" && oe.rateDifficultyName("EASY", 1.02459) === "EASY 1.02x", "cumulative Rate naming strips the previous suffix and uses the effective multiplier");
const ratePanelSrc = readFileSync(root + "editor/tools/rates/RateChangerPanel.tsx", "utf8");
const rateToolSrc = readFileSync(root + "editor/tools/rates/index.tsx", "utf8");
const rateTypesSrc = readFileSync(root + "editor/tools/base/types.ts", "utf8");
ok(ratePanelSrc.includes("applyRate(value / baseBpm, false)") && !ratePanelSrc.includes("pick(value / baseBpm)") && ratePanelSrc.includes("rateScale") && ratePanelSrc.includes("rateDifficultyName(difficultyName, effectiveRate, existingNames)") && ratePanelSrc.includes("rate.audioWarning") && rateToolSrc.includes("rateScale={context.rateScale}") && rateTypesSrc.includes("rateScale?: number") && editSrc2.includes("rateScale: timeScale"), "Rate panel takes exact manual rate/BPM input, previews cumulative naming via rateScale, and warns about matching audio");
ok(vZh.includes('"rate.audioWarning"') && vEn.includes('"rate.audioWarning"') && readFileSync(root + "editor/osuEdit.ts", "utf8").includes("scaleRateEventsAndBookmarks(text, eol, safeRate)"), "Rate audio/event copy exists in zh/en and createRateOsuText scales events/bookmarks");
// ---- P1-09：压缩包原生 .osu 保留原文 + 模式校验 + 资源路径优先 ----
const projActionsSrc = readFileSync(root + "main/mapping/useProjectActions.ts", "utf8");
ok(projActionsSrc.includes("const parsed = parseOsuFile(entry.name, rawText);") && projActionsSrc.includes("text: rawText") && projActionsSrc.includes("findZipAssetEntry(name, chartEntryName, byPath, uniqueByBase)") && projActionsSrc.includes("return hit && hit.count === 1 ? hit.entry : undefined;") && !projActionsSrc.includes("parseOsuChart(rawText)"), "zip import keeps native .osu text verbatim with mania-only validation and resolves assets by relative path before a unique base-name fallback");
// ---- P1-11（前端部分）：设计读取按类型取消旧请求并提示失败；视频偏移可为负 ----
const { presentationOrder } = await import(pathToFileURL(join(dir, "avcOrder.js")).href);
// Progressive AVC, 4 frame-number bits and 6 POC bits, decode sequence I P B.
const avcKey = Uint8Array.from([0,0,1,103,100,0,31,172,217,64,80,5,187,1,16,0,0,1,101,225,0]);
const avcFrames = [avcKey, Uint8Array.from([0,0,1,65,226,32]), Uint8Array.from([0,0,1,1,228,16])];
const avcResult = presentationOrder([...avcFrames, ...avcFrames]);
ok(avcResult.order.join() === "0,2,1,3,5,4" && avcResult.keys.has(3), "AVI timestamps follow AVC display order and reset at IDR");
ok(presentationOrder([new Uint8Array(),avcFrames[1]]).order.join() === "0,1", "unrecognized AVC header preserves input order");
const { parseStoryboard, sample } = await import(pathToFileURL(join(dir, "script.js")).href);
const board = parseStoryboard(
  '[Variables]\n$img=bg.jpg\n[Events]\nSprite,Foreground,Centre,"$img",320,240\n F,0,0,1000,0,1\n M,0,0,1000,0,0,640,480\n R,0,0,1000,0,2\n P,0,200,800,A',
  '[Events]\nAnimation,Background,TopLeft,"ring.png",0,0,3,100,LoopOnce\n L,100,2\n  F,0,0,500,1,0\n  V,0,0,,2,3\n  C,0,0,,255,100,0\n  P,0,0,,H'
);
const [anim, sprite] = board.objects;
ok(board.objects.length === 2 && sprite.path === "bg.jpg" && anim.ox === 0, "merge storyboard layers and substitute variables");
const mid = sample(sprite,500);
ok(mid.alpha === .5 && mid.x === 320 && mid.y === 240 && mid.angle === 1 && mid.additive, "storyboard transform and timed additive blend");
ok(!sample(sprite,900).additive && sample(sprite,200).x === 128 && !sample(sprite,1001), "seek backwards and expire sprite");
const repeated = sample(anim,850);
ok(repeated.path === "ring2.png" && repeated.alpha === .5 && repeated.sx === -2 && repeated.sy === 3 && repeated.color[1] === 100, "animation hold, loop, flip and tint");
ok(!parseStoryboard('[Events]\nSprite,Background,Centre,"../escape.png",0,0\n F,0,0,1,1').objects.length, "reject traversal in sprite paths");
ok(!parseStoryboard("[Events]\n//Storyboard Layer 0 (Background)").objects.length, "empty template has no storyboard");
{
  const { notesStats } = await import(pathToFileURL(join(dir, "noteCheck.js")).href);
  const { planImage, refoldImage } = await import(pathToFileURL(join(dir, "chartImage.js")).href);
  const chart = { keyCount: 4, timingPoints: [], notes: [{ column: 0, startTime: 0, endTime: 8000 }] };
  const boundary = planImage(chart, 4);
  ok(boundary.count === 1 && boundary.objects[0].tail === 4, "image: release on fold has no blank column");
  const paged = planImage({ ...chart, notes: [...chart.notes, { column: 2, startTime: 8000, endTime: 560000 }] }, 4);
  ok(paged.objects[1].head === 4 && paged.objects[1].tail === 280 && paged.sheets === 2, "image: hold spans columns and pages");
  const refold = refoldImage(paged, 2);
  ok(refold.byPage === paged.byPage && refold.sheets === paged.sheets && refold.rows === 4 &&
    refold.byPage[1].length === 1 && refold.byPage[1][0] === paged.objects[1], "refolding reuses page index and continued holds");
  const edge = planImage({ ...chart, notes: [{ column: 0, startTime: 0, endTime: 432000 },
    { column: 1, startTime: 432000 }] }, 8);
  ok(edge.byPage[0].length === 1 && edge.byPage[1].length === 1 && edge.byPage[1][0].lane === 1,
    "exact page boundary separates hold release and tap");
  const change = planImage({ ...chart, timingPoints: [{ time: 0, uninherited: true, bpm: 120, meter: 4 },
    { time: 1500, uninherited: true, bpm: 60, meter: 3 }] }, 4);
  ok(change.bars[0].end === 1500 && change.bars[1].end === 4500, "image: partial bar and new tempo/meter");
  const { audioWindow, buildVideoTimeline, frameAt, videoBodyMs, fadeAudioBlock } = await import(pathToFileURL(join(dir, "timeline.js")).href);
  const stats = notesStats([{ id: "tap", column: 1, startTime: 9000 }, { id: "ln", column: 0, startTime: 1200, endTime: 11000 }]);
  const tl = buildVideoTimeline({ fps: 60, introMs: 2500, bodyMs: stats.spanMs, outroMs: 2000 });
  ok(tl.totalMs === 14300 && tl.frameCount === 858, "video keeps internal rests and the longest LN tail");
  ok(frameAt(tl, 149).kind === "intro" && frameAt(tl, 150).localMs === 0 && frameAt(tl, 738).kind === "outro", "video boundaries respect card durations");
  const w = audioWindow(tl, stats.firstMs, 48000, 48000 * 60);
  ok(w.first + w.offset === 57600 && w.end + w.offset === 528000 && w.samples === 686400, "audio trims to chart range without stretching");
  const bare = buildVideoTimeline({ fps: 30, introMs: 0, bodyMs: stats.spanMs, outroMs: 0 });
  const short = audioWindow(bare, -250, 48000, 96000);
  ok(bare.frameCount === 294 && short.first === 12000 && short.end === 108000, "disabled cards, negative chart time and short audio");
  const sparse = notesStats([{ id: "first", column: 0, startTime: 5000 }, { id: "last", column: 1, startTime: 95000 }]);
  const stereo = new Float32Array(2000).fill(1);
  fadeAudioBlock(stereo, 1000, 0, 0, 1000, 1000);
  ok(stereo[0] === 0 && stereo[60] === .5 && stereo[500] === 1 && stereo[749] > .5 && stereo[750] < .5 && stereo[999] === 0 &&
    stereo.subarray(1000).every((v, i) => stereo[i] === v), "stereo fade preserves the middle and reaches silence");
  const longFade = new Float32Array(4000).fill(1);
  fadeAudioBlock(longFade, 4000, 0, 0, 4000, 1000);
  ok(longFade[2499] === 1 && longFade[3249] === .5 && longFade[3999] === 0, "music fades for 1.5s without extending video");
  const split = new Float32Array(1000).fill(1);
  for (let i = 0; i < 1000; i += 100) fadeAudioBlock(split.subarray(i, i+100), 100, i, 0, 1000, 1000);
  ok(split.every((v,i) => v === stereo[i]), "fade is continuous across PCM blocks");
  const tiny = new Float32Array(10).fill(1);
  fadeAudioBlock(tiny, 10, 0, 2, 7, 48000);
  ok(tiny[2] === 0 && tiny[4] === 1 && tiny[6] === 0, "short audio fades at actual PCM boundaries");
  const release = buildVideoTimeline({ fps: 30, introMs: 0, bodyMs: videoBodyMs(stats.spanMs), outroMs: 2000 });
  ok(frameAt(release, 308).kind === "body" && frameAt(release, 309).kind === "outro" &&
    audioWindow(release, stats.firstMs, 48000, 48000 * 60).end === 494400, "LN release has 500ms of picture and sound before outro");
  const rest = buildVideoTimeline({ fps: 60, introMs: 0, bodyMs: videoBodyMs(sparse.spanMs), outroMs: 0 });
  const middle = audioWindow(rest, sparse.firstMs, 48000, 120 * 48000);
  ok(rest.frameCount === 5430 && frameAt(rest, 2700).localMs === 45000 && middle.offset + 45 * 48000 === 50 * 48000,
    "video preserves an uninterrupted 90s mid-chart gap and its original audio");
}

const { chartVideo } = await import(pathToFileURL(join(dir, "chartVideo.js")).href);
const numericVideo = '[Events]\n1,-750,"clips/a,b.mp4",0,0\n[HitObjects]\n1,2,3,4,5';
ok(chartVideo(numericVideo)?.name === "clips/a,b.mp4" && chartVideo(numericVideo)?.offsetMs === -750, "numeric video with quoted comma and negative offset");
ok(chartVideo("[Events]\nVideo,240,clip.avi")?.offsetMs === 240, "unquoted video event");
ok(!chartVideo('[Events]\nVideo,0,"../x.mp4"') && !chartVideo('[HitObjects]\n1,2,3,4,5'), "reject video traversal and unrelated sections");
ok(oe.removeVideoEvents(numericVideo) === "[Events]\n[HitObjects]\n1,2,3,4,5" && !oe.writeVideoEvent(numericVideo,"new.mp4",0).includes("a,b"), "replace numeric video only within Events");
ok(oe.writeVideoEvent(src, "v.mp4", -500).includes('Video,-500,"v.mp4"'), "video event offset keeps negative values instead of clamping to zero");
{
  const { DesignReaders } = await import(pathToFileURL(join(dir, "designReaders.js")).href);
  const original = globalThis.FileReader;
  const jobs = [], results = [];
  globalThis.FileReader = class {
    readAsDataURL(file) { this.result = file; jobs.push(this); }
    abort() { this.aborted = true; }
  };
  try {
    const readers = new DesignReaders();
    const read = (slot, name) => readers.read(slot, name, value => results.push(value), () => results.push("error"));
    read("video", "old");
    const late = jobs[0].onload;
    read("audio", "music");
    read("video", "new");
    late();
    jobs[2].onload();
    ok(jobs[0].aborted && !jobs[1].aborted && results.join() === "new", "replacing video cancels only its previous read and ignores late completion");
    read("background", "image");
    jobs[3].onerror();
    readers.clear();
    ok(jobs[1].aborted && !jobs[1].onload && results.join() === "new,error", "cleanup aborts pending audio without reporting a false read error");
  } finally {
    if (original === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = original;
  }
}

ok(vZh.includes('"shell.designReadFailed"') && vEn.includes('"shell.designReadFailed"'), "design read failure copy exists in zh and en");
const cleanSuite = { folder: "F", diffs: [mkDiff("clean.osu", "CLEAN"), mkDiff("cur.osu", "CUR")] };
const cleanRaw = src.replace("AudioFilename: a.mp3", "AudioFilename: old-clean.mp3");
const cleanOut = await docCollect.collectEditedTexts({ suite: cleanSuite, currentFile: "cur.osu", slots: { stores: new Map(), timingEdits: {}, previewEdits: {}, mapPatches: {} }, loadChart: async (_folder, file) => cleanRaw, assetNames: { audio: "new-audio.mp3" } });
ok(Object.keys(cleanOut).join(",") === "clean.osu" && cleanOut["clean.osu"].includes("AudioFilename: new-audio.mp3") && !cleanOut["clean.osu"].includes("old-clean.mp3"), "clean siblings are included when set-level assets change so every difficulty points at the new audio/background");
// 11：移除背景/视频时，其它难度文本里的旧引用也要清掉；替换视频时同步 Video 事件且不误删背景/音频。
const mediaRaw = src.replace("[Metadata]", "[Events]\n0,0,\"old-bg.jpg\",0,0\nVideo,0,\"old-video.mp4\"\n\n[Metadata]");
const emptySlots = { stores: new Map(), timingEdits: {}, previewEdits: {}, mapPatches: {} };
const removedMediaOut = await docCollect.collectEditedTexts({ suite: cleanSuite, currentFile: "cur.osu", slots: emptySlots, loadChart: async () => mediaRaw, assetNames: { audio: "new-audio.mp3", backgroundRemoved: true, videoRemoved: true } });
ok(removedMediaOut["clean.osu"].includes("AudioFilename: new-audio.mp3") && !removedMediaOut["clean.osu"].includes("old-bg.jpg") && !removedMediaOut["clean.osu"].includes("old-video.mp4") && removedMediaOut["clean.osu"].includes("[HitObjects]"), "removing set-level background/video strips references from every difficulty text");
const videoSyncOut = await docCollect.collectEditedTexts({ suite: cleanSuite, currentFile: "cur.osu", slots: emptySlots, loadChart: async () => mediaRaw, assetNames: { video: { name: "new-video.mp4", offsetMs: 1250 } } });
ok(videoSyncOut["clean.osu"].includes('Video,1250,"new-video.mp4"') && !videoSyncOut["clean.osu"].includes("old-video.mp4") && videoSyncOut["clean.osu"].includes("old-bg.jpg") && videoSyncOut["clean.osu"].includes("AudioFilename: a.mp3"), "replacing the set-level video rewrites Video events on clean siblings without touching background/audio");
saved = []; const removedBgSave = await sv.saveEditedSet({ ...mkInput({}), suite: mkSuite(), currentDiff: mkSuite().diffs[1], diffName: "B", text: src, audio: "orig-audio.mp3", cover: null, replaceCover: true, design: null }, ioOk);
ok(removedBgSave.ok && removedBgSave.set.cover === null && removedBgSave.set.diffs.every((d) => d.bg == null) && removedBgSave.set.design === null, "removing the background saves cover=null and clears per-diff bg refs instead of falling back to the old cover");
const colSlotsDirtyCreated = { ...colSlots, stores: new Map([[colKeyCreated, { getState: () => ({ dirty: true, notes: [{ id: "n2", column: 0, startTime: 3000, isHold: false }] }) }]]), previewEdits: { [colKeyCreated]: 777 } };
const colOut2 = await docCollect.collectEditedTexts({ suite: colSuite, createdDiffs: createdCol, currentFile: "b.osu", slots: colSlotsDirtyCreated, loadChart: async () => src });
ok(/PreviewTime:\s*777/.test(colOut2["ciel-memory-x"]) && colOut2["ciel-memory-x"].includes("3000,0") === false && colOut2["ciel-memory-x"].includes("3000,1"), "edited created Rate is serialized from its mem-id slots with modified preview/notes");
const mergedColSuite = docCollect.suiteWithCreatedDiffs(colSuite, createdCol);
ok(mergedColSuite.diffs.length === 3 && docCollect.suiteWithCreatedDiffs(mergedColSuite, createdCol).diffs.length === 3, "suiteWithCreatedDiffs merges created Rates once");
saved = []; const colSave = await sv.saveEditedSet({ ...mkInput({}), suite: mergedColSuite, currentDiff: colSuite.diffs[1], diffName: "B", text: colOut2["b.osu"] ?? src, editedTexts: colOut }, ioOk);
const colSaveRateWrite = saved.find((w) => /^ciel-rate-[0-9a-z]+-\d+\.osu$/.test(w.file));
ok(colSave.ok && colSave.set.diffs.length === 3 && saved.length === 3 && saved.some((w) => w.file === "a.osu" && w.text === colOut["a.osu"]) && !!colSaveRateWrite && colSaveRateWrite.text === colOut["ciel-memory-x"] && colSave.set.diffs.some((d) => d.file === colSaveRateWrite.file && d.rate === 1.2) && !saved.some((w) => w.file.startsWith("ciel-memory-")), "save plan writes the dirty sibling and maps the created Rate memory id to a legal .osu target");
// 保存后重算索引元数据（09）：OD/HP/预览点/键数/难度名来自已提交的文本，不沿用旧 SongDiff。
const metaSrc = src.replace(/^CircleSize:4$/m, "CircleSize:7").replace(/^OverallDifficulty:8$/m, "OverallDifficulty:6.7").replace(/^HPDrainRate:8$/m, "HPDrainRate:9").replace(/^PreviewTime:\s*2000$/m, "PreviewTime:-1").replace(/^Version:Hard$/m, "Version:Hard 7K");
saved = []; const metaSave = await sv.saveEditedSet({ ...mkInput({}), text: metaSrc, suite: mkSuite(), currentDiff: mkSuite().diffs[1], diffName: "Hard 7K" }, ioOk);
ok(metaSave.ok && metaSave.set.diffs[0].file === "b.osu" && metaSave.set.diffs[0].keys === 7 && Math.abs(metaSave.set.diffs[0].od - 6.7) < 1e-9 && metaSave.set.diffs[0].hp === 9 && metaSave.set.diffs[0].previewTimeMs === -1 && metaSave.set.diffs[0].name === "Hard 7K", "saved SongDiff metadata is recomputed from the committed chart text");
const siblingSrc = src.replace(/^OverallDifficulty:8$/m, "OverallDifficulty:5.5");
saved = []; const siblingSave = await sv.saveEditedSet({ ...mkInput({}), text: metaSrc, suite: mkSuite(), currentDiff: mkSuite().diffs[1], diffName: "Hard 7K", editedTexts: { "a.osu": siblingSrc } }, ioOk);
ok(siblingSave.ok && siblingSave.set.diffs.some((d) => d.file === "a.osu" && Math.abs(d.od - 5.5) < 1e-9), "saved sibling metadata is also recomputed from its edited chart text");
// 11：设计页替换的音频/背景/视频随项目保存；替换资源清掉各难度旧 audio/bg，避免旧资源盖过 set 级新资源。
saved = []; const designSave = await sv.saveEditedSet({ ...mkInput({}), suite: mkSuite(), currentDiff: mkSuite().diffs[1], diffName: "B", text: metaSrc, audio: "data:audio/mpeg;base64,AAAA", cover: "data:image/jpeg;base64,BBBB", replaceAudio: true, replaceCover: true, design: { audioName: "new.mp3", bgName: "new.jpg", video: "data:video/mp4;base64,CCCC", videoName: "clip.mp4", videoOffsetMs: 1200 } }, ioOk);
ok(designSave.ok && designSave.set.audio === "data:audio/mpeg;base64,AAAA" && designSave.set.cover === "data:image/jpeg;base64,BBBB" && designSave.set.design.videoName === "clip.mp4" && designSave.set.design.audioName === "new.mp3" && designSave.set.design.videoOffsetMs === 1200 && designSave.set.diffs.every((d) => d.audio == null && d.bg == null), "design audio/cover/video and names persist with the saved project and old per-diff media refs are cleared");
ok(designSave.set.design.video.startsWith("data:video/mp4;base64,") && designSave.set.diffs.length === 2 && saved.length === 2, "persisted video data URL survives the save plan");
// 09 列映射纯函数：中心等比例重排，4->7 / 7->4。
ok(keyMap.remapColumn(0, 4, 7) === 0 && keyMap.remapColumn(1, 4, 7) === 2 && keyMap.remapColumn(2, 4, 7) === 4 && keyMap.remapColumn(3, 4, 7) === 6, "remapColumn 4K->7K maps notes to symmetric center columns");
// 12：OSZ 导出带上引用到的音频/背景/视频/自定义音效样本，并保留原字节；缺媒体明确列出。
const origWindow = globalThis.window; const origDocument = globalThis.document; const origFetch = globalThis.fetch; const origCreate = URL.createObjectURL; const origRevoke = URL.revokeObjectURL;
let lastExportedZip = null;
URL.createObjectURL = (blob) => { lastExportedZip = blob; return "blob:osz-test"; }; URL.revokeObjectURL = () => {};
globalThis.window = { setTimeout: (fn, ms) => setTimeout(fn, ms) };
globalThis.document = { createElement: () => ({ click() {}, remove() {}, set href(v) {}, set download(v) {} }), body: { appendChild() {} } };
const mediaBytes = { "data:audio/mpeg;base64,QUFB": [65, 65, 65], "data:image/jpeg;base64,QkJC": [66, 66, 66], "data:video/mp4;base64,Q0ND": [67, 67, 67], "data:audio/wav;base64,RERE": [68, 68, 68] };
globalThis.fetch = async (url) => { const arr = mediaBytes[url]; if (!arr) return { ok: false }; return { ok: true, blob: async () => new Blob([new Uint8Array(arr)]) }; };
const oszChart = ["osu file format v14", "", "[General]", "AudioFilename: song.mp3", "PreviewTime: 1000", "Mode: 3", "", "[Metadata]", "Title:Export Song", "Artist:A", "Creator:M", "Version:Hard", "", "[Difficulty]", "CircleSize:4", "OverallDifficulty:8", "HPDrainRate:8", "", "[Events]", "0,0,\"bg.jpg\",0,0", "Video,500,\"clip.mp4\"", "", "[HitObjects]", "64,192,1000,1,0,0:0:0:0:"].join("\n");
const missingMedia = await chartExport.exportChartText("osz", oszChart, "Export Song", "Hard", { audioUrl: "data:audio/mpeg;base64,QUFB", bgUrl: "data:image/jpeg;base64,QkJC", videoUrl: "data:video/mp4;base64,Q0ND", videoName: "clip.mp4", sampleUrls: { "hit.wav": "data:audio/wav;base64,RERE" } });
const exportedZip = lastExportedZip ? await JSZip.loadAsync(await lastExportedZip.arrayBuffer()) : null;
const exportedBytes = exportedZip ? { audio: Array.from(await exportedZip.file("song.mp3").async("uint8array")), bg: Array.from(await exportedZip.file("bg.jpg").async("uint8array")), video: Array.from(await exportedZip.file("clip.mp4").async("uint8array")), sample: Array.from(await exportedZip.file("hit.wav").async("uint8array")), osu: exportedZip.file("Hard.osu") !== null } : null;
ok(missingMedia.length === 0 && exportedZip && exportedBytes.osu && exportedBytes.audio.join(",") === "65,65,65" && exportedBytes.bg.join(",") === "66,66,66" && exportedBytes.video.join(",") === "67,67,67" && exportedBytes.sample.join(",") === "68,68,68", "OSZ export packages chart + referenced audio/background/video/sample bytes");
const nestedMissing = await chartExport.exportChartText("osz", oszChart.replace("song.mp3","audio/song.mp3").replace("bg.jpg","images/bg.jpg"), "Export Song", "Hard", {
  audioUrl:"data:audio/mpeg;base64,QUFB", bgUrl:"data:image/jpeg;base64,QkJC", videoUrl:"data:video/mp4;base64,Q0ND",
  sampleUrls:{"a/hit.wav":"data:audio/wav;base64,RERE","b/hit.wav":"data:audio/wav;base64,RERE"},
});
const nestedZip = await JSZip.loadAsync(await lastExportedZip.arrayBuffer());
ok(!nestedMissing.length && ["audio/song.mp3","images/bg.jpg","a/hit.wav","b/hit.wav"].every(path => nestedZip.file(path)), "OSZ keeps relative paths and distinct sample directories");
const missingOnly = await chartExport.exportChartText("osz", oszChart, "Export Song", "Hard", {});
ok(missingOnly.join(",") === "song.mp3,bg.jpg,clip.mp4", "OSZ export reports referenced missing audio/background/video from saved chart text");
// A18: 非 osu 来源（SM/Quaver/Malody 经 chartToOsuText 转出，没有 [Events]）导出 .osz 时补 [Events] 背景并打包；缺背景时 missing 可见。
const nonOsuText = ["osu file format v14", "", "[General]", "AudioFilename: audio.mp3", "PreviewTime: -1", "Mode: 3", "", "[Metadata]", "Title:NonOsu", "Artist:A", "Creator:M", "Version:Hard", "", "[Difficulty]", "HPDrainRate:8", "CircleSize:4", "OverallDifficulty:8", "", "[TimingPoints]", "0,500,4,1,0,100,1,0", "", "[HitObjects]", "64,192,1000,1,0,0:0:0:0:"].join("\n");
const nonOsuMissing = await chartExport.exportChartText("osz", nonOsuText, "NonOsu", "Hard", { audioUrl: "data:audio/mpeg;base64,QUFB", bgUrl: "data:image/jpeg;base64,QkJC", bgName: "cover.jpeg" });
const nonOsuZip = await JSZip.loadAsync(await lastExportedZip.arrayBuffer());
const nonOsuOsu = await nonOsuZip.file("Hard.osu").async("string");
ok(!nonOsuMissing.length && nonOsuOsu.includes("[Events]") && nonOsuOsu.includes('0,0,"cover.jpeg",0,0') && nonOsuZip.file("cover.jpeg") !== null && Array.from(await nonOsuZip.file("cover.jpeg").async("uint8array")).join(",") === "66,66,66" && Array.from(await nonOsuZip.file("audio.mp3").async("uint8array")).join(",") === "65,65,65", "A18: exporting a converted non-osu chart as .osz injects an [Events] background reference and packages both background and audio");
const nonOsuNoName = await chartExport.exportChartText("osz", nonOsuText, "NonOsu", "Hard", { audioUrl: "data:audio/mpeg;base64,QUFB", bgUrl: "data:image/jpeg;base64,QkJC" });
const nonOsuNoNameZip = await JSZip.loadAsync(await lastExportedZip.arrayBuffer());
const nonOsuNoNameOsu = await nonOsuNoNameZip.file("Hard.osu").async("string");
ok(!nonOsuNoName.length && nonOsuNoNameOsu.includes('0,0,"background.jpg",0,0') && nonOsuNoNameZip.file("background.jpg") !== null, "A18: an unnamed non-osu background gets a stable default filename derived from its image type");
const nonOsuBgMissing = await chartExport.exportChartText("osz", nonOsuText, "NonOsu", "Hard", { audioUrl: "data:audio/mpeg;base64,QUFB", bgUrl: null, bgName: "cover.jpeg" });
const nonOsuBgMissingZip = await JSZip.loadAsync(await lastExportedZip.arrayBuffer());
const nonOsuBgMissingOsu = await nonOsuBgMissingZip.file("Hard.osu").async("string");
ok(nonOsuBgMissing.includes("cover.jpeg") && nonOsuBgMissingOsu.includes('0,0,"cover.jpeg",0,0') && nonOsuBgMissingZip.file("cover.jpeg") === null, "A18: a non-osu background that could not be fetched is referenced in [Events] and reported as missing");
const a18Shell = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(a18Shell.includes("bgName: designBg?.name ?? suite?.design?.bgName ?? null"), "A18: EditorShell passes the design background name to .osz export");
URL.createObjectURL = origCreate; URL.revokeObjectURL = origRevoke; globalThis.window = origWindow; globalThis.document = origDocument; globalThis.fetch = origFetch;
ok([0, 1, 2, 3, 4, 5, 6].map((c) => keyMap.remapColumn(c, 7, 4)).join(",") === "0,0,1,2,2,3,3", "remapColumn 7K->4K folds outer columns to nearest targets");
const editorHistoryText = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(editorHistoryText.includes('from "./hooks/useDocumentHistory"') && editorHistoryText.includes('from "./lib/documentCollect"') && !editorHistoryText.includes('const key = suite.folder + "::" + d.file') && !editorHistoryText.includes('"orig-" + reloadTick'), "EditorShell collector uses stable document tags and shared document collector");
ok(editorHistoryText.includes('from "./hooks/useDocumentHistory"') && editorHistoryText.includes("docHistory.undo()") && editorHistoryText.includes("docHistory.redo()") && !editorHistoryText.includes("docSnapRef") && !editorHistoryText.includes("bumpHistoryTick"), "EditorShell undo/redo goes through the useDocumentHistory session hook");
// 桌面关窗回归：onCloseRequested 未阻止时 Tauri JS 侧会调用 destroy，需要 allow-destroy；脏状态下要带着关窗意图进确认，确认后销毁窗口。
const capsText = readFileSync(root + "src-tauri/capabilities/default.json", "utf8");
ok(/"core:window:allow-close"/.test(capsText) && /"core:window:allow-destroy"/.test(capsText), "desktop capabilities allow both close and destroy (onCloseRequested default path)");
const guardText = readFileSync(root + "app/DesktopWindowGuard.tsx", "utf8");
ok(guardText.includes('new CustomEvent("ciel:editor-exit-request"') && guardText.includes("closeWindow: true"), "dirty window close forwards the close-intent to the editor");
// P0-01 退出保护按项目级脏状态拦截：当前难度未就绪（editStore 为 null）时也不能放行；当前文档不可用时保存不得清理恢复标记或退出。
ok((editorHistoryText.match(/if \(documentDirty\) \{ setExitPrompt\(true\); return; \}/g) || []).length === 2 && !editorHistoryText.includes("documentDirty && editStore"), "back/Esc and desktop close both prompt on project-level dirty state even while the current difficulty is unavailable");
const saveExitBlock = editorHistoryText.slice(editorHistoryText.indexOf("async function saveAndExit"), editorHistoryText.indexOf("function togglePlayback"));
const finishExitFn = editorHistoryText.slice(editorHistoryText.indexOf("function finishSavedExit"), editorHistoryText.indexOf("function leaveEditor"));
ok(saveExitBlock.includes("shell.saveCurrentUnavailable") && saveExitBlock.includes("finishSavedExit();") && !saveExitBlock.includes("clearRecovery(versionStoreKey ?? undefined)") && saveExitBlock.indexOf("shell.saveCurrentUnavailable") < saveExitBlock.indexOf("finishSavedExit();") && finishExitFn.includes("clearRecovery(versionStoreKey ?? undefined)"), "an unavailable current difficulty explains itself, returns before clearing recovery, and never claims a save");
ok(readFileSync(root + "editor/i18n/zh.ts", "utf8").includes('"shell.saveCurrentUnavailable"') && readFileSync(root + "editor/i18n/en.ts", "utf8").includes('"shell.saveCurrentUnavailable"'), "saveCurrentUnavailable copy exists in zh and en");
// 桌面窗口装饰改用 tauri-plugin-frame（原生命中区，不再自绘标题栏）
const cargoText = readFileSync(root + "src-tauri/Cargo.toml", "utf8");
const mainRsText = readFileSync(root + "src-tauri/src/main.rs", "utf8");
const confText = readFileSync(root + "src-tauri/tauri.conf.json", "utf8");
ok(cargoText.includes("tauri-plugin-frame") && mainRsText.includes("FramePluginBuilder") && mainRsText.includes("auto_titlebar(true)"), "desktop window chrome comes from tauri-plugin-frame");
ok(/"withGlobalTauri":\s*true/.test(confText) && capsText.includes("core:window:allow-set-focus"), "frame plugin globals + set-focus permission are granted");
const stylesText = readFileSync(root + "main/styles.css", "utf8");
ok(stylesText.includes("[data-tauri-frame-tb] button") && stylesText.includes("flex: 0 0 auto"), "frame controls are not flex-shrunk (46px width / snap hit target aligned)");
const editorText = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(editorText.includes("function handleWindowCloseRequest") && editorText.includes("destroyDesktopWindow") && editorText.includes("leaveEditor"), "editor destroys the window after a close-initiated save/discard");
// ---- 耦合拆解：设置窄接口 + 播放/选中分离 ----
const appText = readFileSync(root + "app/App.tsx", "utf8");
ok(!appText.includes("Keep list selection in step"), "playback no longer rewrites library selection");
ok(appText.includes("曲库高亮跟随实际播放") && appText.includes("set={playingSet ?? activeSet}") && appText.includes('action !== "playPause" && action !== "confirm" && controlOwnsKey(event)') && appText.includes("snap.track.id === selectedTrackId"), "library selection follows track changes, Space targets the selected track when different from playback, and Enter confirm bypasses stale focused buttons");
const libraryCssText = readFileSync(root + "main/styles.css", "utf8");
ok(libraryCssText.includes(".ciel-main .cm-row:focus-visible") && libraryCssText.includes(".ciel-main button:focus-visible") && libraryCssText.includes(".ciel-main a:focus-visible") && /\.ciel-main button:focus-visible,[\s\S]{0,200}?outline: none;/.test(libraryCssText), "library rows and plain buttons draw no focus outline (only subtle background feedback)");
const exitFocusCss = readFileSync(root + "shared/exitDialog.css", "utf8");
ok(exitFocusCss.includes("dialog.ciel-exit .ciel-exit-actions button:focus { outline: 2px solid #acbffd; outline-offset: 2px; }"), "exit confirmation dialogs keep a visible focus outline on their buttons");
const settingsText = readFileSync(root + "shared/settings.ts", "utf8");
const settingsStoreText = readFileSync(root + "main/settings/store.ts", "utf8");
const settingsMediaText = readFileSync(root + "app/settingsMedia.ts", "utf8");
ok(!settingsText.includes('from "../media"') && !settingsText.includes("../main/") && settingsStoreText.includes('export * from "../../shared/settings"'), "settings core no longer pulls main or media");
ok(settingsMediaText.includes("installSettingsMediaSync") && appText.includes("installSettingsMediaSync"), "media side effects are installed by the app");
ok(!editorText.includes("const [settings, setSettings]") && !editorText.includes("useState(cielSettings.moveNotesWithTiming)") && !editorText.includes("useState(cielSettings.difficultyPanelOpen)"), "EditorShell derives live settings instead of copying them");
ok(editorText.includes("useReferenceMode(") && !editorText.includes("const [referenceId, setReferenceId]") && !editorText.includes("const [referenceData, setReferenceData]"), "reference mode state/loading lives in useReferenceMode");
ok(editorText.includes("useEditorBookmarks(") && !editorText.includes("const [bookmarks, setBookmarks]") && !editorText.includes("const [bookmarkLabels, setBookmarkLabels]"), "bookmarks state/persistence lives in useEditorBookmarks");
// ---- 桌面曲库目录记忆：重启后沿用上次选好的根目录 ----
const lr = await import(pathToFileURL(join(dir, "libraryRoot.js")).href);
ok(lr.loadSavedLibraryRoot() === null, "no saved library root before the user picks one");
ok(lr.saveLibraryRoot("  D:\\Songs\\Big  ") && lr.loadSavedLibraryRoot() === "D:\\Songs\\Big", "chosen library root is stored trimmed and reads back");
ok(lr.saveLibraryRoot("   ") === false, "blank library root is not saved");
lr.clearSavedLibraryRoot();
ok(lr.loadSavedLibraryRoot() === null, "saved library root can be cleared");
// ---- 桌面增量扫描：用假 Tauri invoke 验证分批合并、进度与取消 ----
const capMod = await import(pathToFileURL(join(dir, "capabilities.js")).href);
const capCalls = [];
let capBatchIndex = 0;
let capPending = true;
const capBatches = [
  { sets: [{ folder: "A", diffs: [{}] }], scanned: 1, total: 3, done: false, pending: false },
  { sets: [{ folder: "B", diffs: [{}] }, { folder: "NoDiff", diffs: [] }], scanned: 3, total: 3, done: false, pending: false },
  { sets: [], scanned: 3, total: 3, done: true, pending: false },
];
globalThis.window = { __TAURI_INTERNALS__: { invoke: async (cmd, args) => {
  capCalls.push({ cmd, args });
  if (cmd === "ciel_scan_start") return { scanId: 7 };
  if (cmd === "ciel_scan_next") {
    if (capPending) { capPending = false; return { sets: [], scanned: 0, total: 0, done: false, pending: true }; }
    return capBatches[capBatchIndex++] ?? { sets: [], scanned: 3, total: 3, done: true, pending: false };
  }
  if (cmd === "ciel_scan_cancel") return null;
  throw new Error("unexpected command " + cmd);
} } };
const streamBatches = [];
const streamList = await capMod.scanLibrary(undefined, (batch, progress) => streamBatches.push({ folders: batch.map((s) => s.folder), progress }));
ok(streamList && streamList.length === 2 && streamList[0].folder === "A" && streamList[1].folder === "B", "desktop scanLibrary merges streamed batches and filters unplayable sets");
ok(streamBatches.length === 3 && streamBatches[0].folders[0] === "A" && streamBatches[1].folders[0] === "B" && streamBatches[2].progress.scanned === 3 && streamBatches[2].progress.total === 3, "scanLibrary delivers each batch incrementally with progress and a final done step");
ok(capCalls[0].cmd === "ciel_scan_start" && capCalls[1].cmd === "ciel_scan_next" && capCalls.some((c) => c.cmd === "ciel_scan_cancel" && c.args.scanId === 7), "desktop scan uses start/next commands and cancels the finished job id");
ok(capCalls[0].args.refresh === false, "normal desktop scan reads the scan cache (refresh=false)");
let abortNext = 0; let abortCancelled = false;
const abortCalls = [];
globalThis.window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
  abortCalls.push({ cmd, args });
  if (cmd === "ciel_scan_start") return { scanId: 9 };
  if (cmd === "ciel_scan_next") { abortNext += 1; return { sets: [{ folder: "X" + abortNext, diffs: [{}] }], scanned: abortNext, total: 99, done: false, pending: false }; }
  if (cmd === "ciel_scan_cancel") { if (args.scanId === 9) abortCancelled = true; return null; }
  throw new Error("unexpected command " + cmd);
};
const ac = new AbortController();
const abortGot = [];
const abortRes = await capMod.scanLibrary(undefined, (batch) => { abortGot.push(batch[0]?.folder); if (abortGot.length >= 2) ac.abort(); }, ac.signal, { refresh: true });
ok(abortRes === null && abortGot.length === 2 && abortCancelled && abortCalls.filter((c) => c.cmd === "ciel_scan_next").length === 2, "aborting desktop scan stops pulling further batches and cancels the job");
ok(abortCalls[0].cmd === "ciel_scan_start" && abortCalls[0].args.refresh === true, "manual rescan asks the desktop scan to refresh (refresh=true)");
// ---- 最近播放（最多 50、按音频去重）与最近 App 内编辑记录 ----
const ra = await import(pathToFileURL(join(dir, "recentActivity.js")).href);
localStorage.clear();
let rp = [];
const trk = (id, url) => ({ id, audioUrl: url });
rp = ra.rememberPlayed(rp, trk("a", "https://x/a.mp3"), 1);
rp = ra.rememberPlayed(rp, trk("b", "https://x/b.mp3"), 2);
rp = ra.rememberPlayed(rp, trk("a2", "https://x/a.mp3"), 3);
ok(rp.length === 2 && rp[0].id === "a2" && rp[0].audioKey === "https://x/a.mp3" && rp[1].id === "b", "recently played dedupes by audio and keeps newest first");
ok(ra.rememberPlayed(rp, trk("a2", "https://x/a.mp3"), 4) === rp, "replaying the head track is a no-op");
for (let i = 0; i < 60; i++) rp = ra.rememberPlayed(rp, trk("t" + i, "https://x/t" + i + ".mp3"), 10 + i);
ok(rp.length === 50 && rp[0].id === "t59" && !rp.some((e) => e.id === "a2"), "recently played is capped at 50");
ok(ra.saveRecentPlayed(rp) && ra.loadRecentPlayed().length === 50 && ra.loadRecentPlayed()[0].id === "t59", "recently played round-trips through localStorage");
let re = ra.rememberEdit({}, "FolderA", 1000);
re = ra.rememberEdit(re, "FolderB", 2000);
ok(ra.saveRecentEdits(re) && ra.loadRecentEdits().FolderB === 2000 && ra.loadRecentEdits().FolderA === 1000, "recent edits map round-trips");
localStorage.setItem("ciel.recentEdits.v1", "{bad json");
ok(Object.keys(ra.loadRecentEdits()).length === 0, "corrupt recent edits fall back to empty");
localStorage.clear();
// ---- 规范化存储布局（纯函数）：分域文件、往返、旧 store 解析 ----
const layoutEntries = {
  "ciel.settings.v1": JSON.stringify({ uiScale: 1.1, language: "zh-CN" }),
  "ciel.settings.background.v1": JSON.stringify({ dataUrl: "data:image/png;base64,xx", name: "bg.png" }),
  "ciel.language.v1": "en",
  "ciel.libraryRoot.v1": "E:\\Songs",
  "ciel.favs": JSON.stringify(["A", "B"]),
  "ciel.playlists": JSON.stringify([{ id: "p", name: "PL", folders: ["A"] }]),
  "ciel.newProjects.v1": JSON.stringify([{ folder: "A" }]),
  "ciel.localCharts.v1": JSON.stringify({ "A::a.osu": "osu text" }),
  "ciel.recentPlayed.v1": JSON.stringify([{ id: "A" }]),
  "ciel.recentEdits.v1": JSON.stringify({ A: 100 }),
  "ciel.editor.setupRailOpen": "1",
  "ciel-editor:placement-tool": "hold",
  "ciel.editor.skillsetCollapsed.v1": "0",
  "ciel.presets.v1": JSON.stringify([{ name: "p" }]),
  "ciel.editorRecovery": JSON.stringify({ key: "A::a", stamp: "s" }),
  "ciel.editor.bookmarks.v2.A::a": JSON.stringify([{ time: 100 }]),
  "ciel.editor.versions.v1.A::a": JSON.stringify([{ stamp: "s", text: "x", savedAt: 1 }]),
  "ciel.rateDiffs.v1.A": JSON.stringify([{ file: "r.osu", name: "R" }]),
  "ciel.unknownKey": "raw value",
  "other-app-key": "keep me",
};
const layoutFiles = storeLayout.serializeStorageFiles(layoutEntries);
ok(Object.keys(layoutFiles).sort().join("|") === [...storeLayout.STORAGE_LAYOUT_FILES].sort().join("|"), "normalized layout emits exactly the fixed file set");
const layoutParsedFiles = Object.fromEntries(Object.entries(layoutFiles).map(([path, text]) => [path, JSON.parse(text)]));
ok(layoutParsedFiles["settings/app.json"].settings.uiScale === 1.1 && layoutParsedFiles["settings/app.json"].language === "en" && layoutParsedFiles["settings/app.json"].libraryRoot === "E:\\Songs", "settings/app.json splits settings, language, libraryRoot");
ok(layoutParsedFiles["library/collections.json"].favorites[0] === "A" && layoutParsedFiles["library/projects.json"].sets[0].folder === "A" && layoutParsedFiles["library/charts.json"].documents["A::a.osu"] === "osu text" && layoutParsedFiles["library/activity.json"].recentlyEdited.A === 100, "library domain files keep collections/projects/charts/activity");
ok(layoutParsedFiles["editor/preferences.json"].setupRailOpen === true && layoutParsedFiles["editor/preferences.json"].placementTool === "hold" && layoutParsedFiles["editor/preferences.json"].skillsetCollapsed === false, "editor preferences store boolean flags as booleans");
ok(layoutParsedFiles["editor/bookmarks.json"].documents["A::a"][0].time === 100 && layoutParsedFiles["editor/versions.json"].documents["A::a"][0].stamp === "s" && layoutParsedFiles["editor/rate-diffs.json"].folders.A[0].file === "r.osu" && layoutParsedFiles["editor/recovery.json"].marker.key === "A::a", "editor domain files group bookmarks/versions/rate-diffs/recovery");
ok(layoutParsedFiles["extra/entries.json"].entries["ciel.unknownKey"] === "raw value" && layoutParsedFiles["extra/entries.json"].entries["other-app-key"] === "keep me", "unknown entries stay verbatim in extra/entries.json");
const layoutRound = storeLayout.parseStorageFiles(layoutFiles);
ok(Object.keys(layoutRound).sort().join("|") === Object.keys(layoutEntries).sort().join("|") && Object.entries(layoutEntries).every(([key, value]) => layoutRound[key] === value), "layout round-trips every logical entry");
const legacyLayout = storeLayout.parseLegacyStore(JSON.stringify({ version: 1, data: { "ciel.favs": "[]", "ciel.migrateMe": "hello" } }));
ok(legacyLayout["ciel.favs"] === "[]" && legacyLayout["ciel.migrateMe"] === "hello" && storeLayout.parseLegacyStore("not json") === null, "legacy single-file store parses into logical entries");
const tolerant = storeLayout.parseStorageFiles({ "settings/app.json": "{broken", "library/collections.json": JSON.stringify({ favorites: ["A"] }) });
ok(tolerant["ciel.favs"] === JSON.stringify(["A"]) && tolerant["ciel.settings.v1"] === undefined, "corrupt domain file is ignored without losing other domains");

// ---- 桌面文件存储：规范化文件、首次从 localStorage 迁移、flush 走 ciel_store_save({ files }) ----
// Separate module instances model fresh readers with no shared in-memory state.
const oldStorage = globalThis.localStorage;
const fakeDesktopWindow = globalThis.window;
delete globalThis.window;
const db = new Map();
globalThis.localStorage = {
  get length(){return db.size}, key:i=>[...db.keys()][i], getItem:k=>db.get(k)??null,
  setItem:(k,v)=>db.set(k,v), removeItem:k=>db.delete(k),
};
const freshStore = async id => {
  const mod = await import(pathToFileURL(join(dir,"storage.js")).href+"?"+id);
  await mod.initDesktopStorage();
  return mod;
};
const writer = await freshStore("writer");
const stale = await freshStore("stale");
const chartKey = writer.STORAGE_KEYS.localCharts;
const projectKey = writer.STORAGE_KEYS.localProjects;
const batch = [[chartKey,JSON.stringify({"F::A":"first"})],[projectKey,JSON.stringify([{folder:"F",diffs:[{file:"A"}]}])]];
const put = localStorage.setItem;
localStorage.setItem = (k,v) => { if(k.endsWith("library/projects.json")) throw Error("quota"); put(k,v); };
ok(!await writer.commitEntries(batch) && (await freshStore("quota")).readStorage(chartKey) === null, "index failure leaves no chart body");
localStorage.setItem = put;
ok(await writer.commitEntries(batch) && !stale.writeJSON(stale.STORAGE_KEYS.favs,["other"]) && (await freshStore("reader")).readStorage(chartKey) === batch[0][1], "stale storage cannot replace a newer chart");
writer.writeJSON(chartKey,{"F::A":"second"});
for (const target of ["library/charts.json","ciel_data.txn.manifest"]) {
  const previousContents = [...db];
  localStorage.setItem = (k,v) => { if(k.endsWith(target)) throw Error("simulated quota"); put(k,v); };
  ok(!await writer.commitEntries(batch) && JSON.stringify([...db]) === JSON.stringify(previousContents), "rollback on failure at " + target);
  localStorage.setItem = put;
}
const currentKey = JSON.parse(db.get("ciel_data.txn.manifest")).files["library/charts.json"];
db.set(currentKey,"{bad");
const recovered = await freshStore("recovery");
ok(recovered.readStorage(chartKey) === batch[0][1] && !recovered.writeStorage("ciel.language","en") && db.get(currentKey)==="{bad", "corrupt chart recovers previous snapshot without overwriting the original");
db.delete("ciel_data.txn.previous");
const broken = await freshStore("broken");
ok(!broken.writeStorage("ciel.language","en") && db.get(currentKey)==="{bad", "no valid generation prevents writes");
// A14: Web 批量提交支持同事务删除键（成功与失败回滚）；用独立 writer + 清空 db，避免干扰上面的代际状态测试。
for (const k of [...db.keys()]) db.delete(k);
const webRmWriter = await freshStore("rm-writer");
webRmWriter.writeStorage("ciel.a", "v1"); webRmWriter.writeStorage("ciel.stale", "old-stale");
const webRmOk = await webRmWriter.commitEntries([["ciel.a", "v2"]], ["ciel.stale"]);
const webRmReader = await freshStore("rm-reader");
ok(webRmOk && webRmReader.readStorage("ciel.a") === "v2" && webRmReader.readStorage("ciel.stale") === null && webRmWriter.readStorage("ciel.stale") === null, "A14: commitEntries removes stale keys atomically in the Web batch");
webRmWriter.writeStorage("ciel.a", "v1"); webRmWriter.writeStorage("ciel.stale", "old-stale");
localStorage.setItem = (k,v) => { if (k === "ciel_data.txn.manifest") throw Error("simulated quota"); put(k,v); };
const webRmFail = await webRmWriter.commitEntries([["ciel.a", "v2"]], ["ciel.stale"]);
localStorage.setItem = put;
const webRmAfterFail = await freshStore("rm-reader-after-fail");
ok(!webRmFail && webRmWriter.readStorage("ciel.a") === "v1" && webRmWriter.readStorage("ciel.stale") === "old-stale" && webRmAfterFail.readStorage("ciel.a") === "v1" && webRmAfterFail.readStorage("ciel.stale") === "old-stale", "A14: a failed Web commit with removeKeys rolls back both writes and removals");
// ---- B11：Web 多键批量事务（一次提交/整批回滚）与 B12：配额临界先腾旧代再写新代 ----
// 此时尚未 restore，先把测试切回 Web 模式的 MemStorage（带 failValue/store 能力）。
globalThis.localStorage = oldStorage;
globalThis.localStorage.clear();
for (const k of [...db.keys()]) db.delete(k);
const b11 = await freshStore("b11-batch");
const rawSet11 = localStorage.setItem;
let setCalls11 = 0;
localStorage.setItem = (k, v) => { setCalls11++; rawSet11.call(localStorage, k, v); };
b11.writeStorage("ciel.a", "1"); b11.writeStorage("ciel.b", "2");
const separateCalls = setCalls11;
setCalls11 = 0;
const b11ok = b11.batchStorage(() => { b11.writeStorage("ciel.a", "3"); b11.writeStorage("ciel.b", "4"); });
const batchCalls = setCalls11;
localStorage.setItem = rawSet11;
ok(b11ok && batchCalls < separateCalls && b11.readStorage("ciel.a") === "3" && b11.readStorage("ciel.b") === "4" && (await freshStore("b11-reader")).readStorage("ciel.b") === "4", "B11: batchStorage commits multiple Web keys in one publish instead of per-key generations (" + batchCalls + " vs " + separateCalls + " setItem)");
b11.writeStorage("ciel.a", "keep-a"); b11.writeStorage("ciel.b", "keep-b");
localStorage.failValue = "rollback-me";
const b11fail = b11.batchStorage(() => { b11.writeStorage("ciel.a", "rollback-me"); b11.writeStorage("ciel.b", "changed-b"); });
localStorage.failValue = null;
const b11realFail = b11.batchStorage(() => { b11.writeStorage("ciel.a", "rollback-me"); return false; });
ok(!b11fail && b11.readStorage("ciel.a") === "keep-a" && b11.readStorage("ciel.b") === "keep-b", "B11: a failed Web batch commit rolls every touched key back");
ok(!b11realFail && b11.readStorage("ciel.a") === "keep-a", "B11: a mutator returning false rolls the whole batch back without publishing");
// B12：构造容量上限，新代只在腾掉退休 key 后才能写下
for (const k of [...db.keys()]) db.delete(k);
const b12 = await freshStore("b12-quota");
b12.writeStorage("ciel.big", "A".repeat(8000));
b12.writeStorage("ciel.big", "tiny"); // 让含大值的上一代 key 成为退休 key（只在 PREVIOUS 后备中）
const rawSet12 = localStorage.setItem;
let quotaCap12 = Infinity;
const usedBytes12 = () => { let n = 0; for (const [k, v] of localStorage.store) n += k.length + v.length; return n; };
localStorage.setItem = (k, v) => {
  const prev = localStorage.store.get(k);
  const before = prev !== undefined ? k.length + prev.length : 0;
  const after = k.length + String(v).length;
  if (quotaCap12 !== Infinity && usedBytes12() - before + after > quotaCap12) { const err = new Error("quota"); err.name = "QuotaExceededError"; throw err; }
  rawSet12.call(localStorage, k, v);
};
const totalBefore12 = usedBytes12();
const cap12 = totalBefore12 + 100;
quotaCap12 = cap12;
const b12ok = b12.writeStorage("ciel.small", "x".repeat(200));
quotaCap12 = Infinity;
localStorage.setItem = rawSet12;
const b12reader = await freshStore("b12-reader");
ok(b12ok && b12.readStorage("ciel.big") === "tiny" && b12.readStorage("ciel.small") === "x".repeat(200) && b12reader.readStorage("ciel.big") === "tiny" && b12reader.readStorage("ciel.small") === "x".repeat(200), "B12: at quota-critical capacity the retired old-generation key is evicted first so the new generation commits");
// ---- 复审回归：legacy 批量事务不读写分裂；resetCielSettings 失败保留旧设置 ----
{
  const priorLocalStorage = globalThis.localStorage;
  esbuild.buildSync({
    stdin: { contents: 'export * as storage from "./app/storage.ts";\nexport * as settings from "./shared/settings.ts";', resolveDir: root, loader: "ts" },
    bundle: true, format: "esm", platform: "node", outfile: join(dir, "settingsHarness.js"), logLevel: "silent",
  });
  const harnessUrl = pathToFileURL(join(dir, "settingsHarness.js")).href;
  try {
    globalThis.localStorage = new MemStorage();
    const legacy = await import(harnessUrl + "?legacy");
    globalThis.localStorage.setItem("ciel.a", "1");
    globalThis.localStorage.setItem("ciel.b", "2");
    const legacyBatchOk = legacy.storage.batchStorage(() => {
      legacy.storage.writeStorage("ciel.a", "3");
      legacy.storage.removeStorage("ciel.b");
    });
    ok(legacyBatchOk && legacy.storage.readStorage("ciel.a") === "3" && legacy.storage.readStorage("ciel.b") === null
      && globalThis.localStorage.getItem("ciel.a") === "3" && globalThis.localStorage.getItem("ciel.b") === null,
      "review: batchStorage in legacy localStorage mode writes through to localStorage (no store/localStorage split)");
    globalThis.localStorage.setItem("ciel.a", "keep-a");
    globalThis.localStorage.setItem("ciel.b", "keep-b");
    const legacyRemove = globalThis.localStorage.removeItem.bind(globalThis.localStorage);
    globalThis.localStorage.removeItem = (key) => { if (key === "ciel.b") throw new Error("denied"); legacyRemove(key); };
    const legacyFail = legacy.storage.batchStorage(() => {
      const removedA = legacy.storage.removeStorage("ciel.a");
      const removedB = legacy.storage.removeStorage("ciel.b");
      return removedA && removedB;
    });
    globalThis.localStorage.removeItem = legacyRemove;
    ok(!legacyFail && globalThis.localStorage.getItem("ciel.a") === "keep-a" && globalThis.localStorage.getItem("ciel.b") === "keep-b",
      "review: a failed legacy localStorage batch rolls back the already-removed keys");

    globalThis.localStorage = new MemStorage();
    const webReset = await import(harnessUrl + "?web-reset");
    await webReset.storage.initDesktopStorage();
    webReset.settings.updateCielSettings({ uiScale: 1.25 });
    const persistedBefore = globalThis.localStorage.getItem("ciel_data.txn.manifest");
    const rawSet = globalThis.localStorage.setItem.bind(globalThis.localStorage);
    globalThis.localStorage.setItem = () => { throw new Error("quota"); };
    const failedReset = webReset.settings.resetCielSettings();
    globalThis.localStorage.setItem = rawSet;
    const webReadBack = await import(harnessUrl + "?web-reset-reader");
    await webReadBack.storage.initDesktopStorage();
    ok(failedReset.ok === false && failedReset.settings.uiScale === 1.25 && webReset.settings.getCielSettings().uiScale === 1.25
      && webReadBack.settings.getCielSettings().uiScale === 1.25 && globalThis.localStorage.getItem("ciel_data.txn.manifest") === persistedBefore,
      "review: a failed Web publish during reset keeps the old settings in memory and on disk");
    const defaults = webReset.settings.defaultCielSettings();
    const resetOk = webReset.settings.resetCielSettings();
    const webResetReader = await import(harnessUrl + "?web-reset-after");
    await webResetReader.storage.initDesktopStorage();
    ok(resetOk.ok === true && resetOk.settings.uiScale === defaults.uiScale && webReset.settings.getCielSettings().uiScale === defaults.uiScale
      && webResetReader.settings.getCielSettings().uiScale === defaults.uiScale,
      "review: resetCielSettings succeeds again once storage can publish and persists defaults");

    globalThis.localStorage = new MemStorage();
    const blockedReset = await import(harnessUrl + "?blocked-reset");
    blockedReset.settings.updateCielSettings({ uiScale: 1.3 });
    const oldSettingsRaw = globalThis.localStorage.getItem("ciel.settings.v1");
    globalThis.localStorage.setItem("ciel_data.txn.manifest", "{broken");
    await blockedReset.storage.initDesktopStorage();
    const blockedResult = blockedReset.settings.resetCielSettings();
    ok(blockedReset.storage.isStorageReadOnly() && blockedResult.ok === false
      && blockedReset.settings.getCielSettings().uiScale === 1.3
      && globalThis.localStorage.getItem("ciel.settings.v1") === oldSettingsRaw,
      "review: blocked (read-only) storage keeps current settings and disk untouched when reset is requested");
  } finally {
    globalThis.localStorage = priorLocalStorage;
  }
}
for (const k of [...db.keys()]) db.delete(k);
globalThis.localStorage = oldStorage;
globalThis.window = fakeDesktopWindow;
for (const reason of ["store-pointer", "store-unavailable", "store-migration", "store-format"]) {
  const commands = [];
  globalThis.__TAURI_INTERNALS__ = { invoke: async cmd => { commands.push(cmd); throw reason + ":X:/example"; } };
  const failure = await freshStore(reason).then(() => null, e => e.message);
  ok(failure === reason + ":X:/example" && commands.join() === "ciel_store_load", reason + " stops desktop boot before first-run import");
}
// G2: 升级前备份失败不再中止启动：Rust 仍返回已读数据 + backupError，前端进入只读并可导出。
const roFiles = {};
for (const path of storeLayout.STORAGE_LAYOUT_FILES) roFiles[path] = "{}";
roFiles["meta.json"] = JSON.stringify({ app: "Ciel", schemaVersion: storeLayout.STORE_SCHEMA_VERSION });
roFiles["editor/bookmarks.json"] = JSON.stringify({ documents: {} });
roFiles["editor/versions.json"] = JSON.stringify({ documents: {} });
roFiles["editor/rate-diffs.json"] = JSON.stringify({ folders: {} });
roFiles["extra/entries.json"] = JSON.stringify({ entries: { "ciel.favs": "[\"A\"]" } });
roFiles["library/charts.json"] = JSON.stringify({ documents: {} });
roFiles["library/projects.json"] = JSON.stringify({ sets: [] });
globalThis.__TAURI_INTERNALS__ = { invoke: async (cmd) => { if (cmd === "ciel_store_load") return { files: roFiles, legacy: null, generation: "", backupError: "store-backup:X:/example/upgrade-backups/before-x" }; throw new Error("unexpected " + cmd); } };
const roStore = await freshStore("backup-readonly");
ok(roStore.isFileStorageEnabled() && roStore.storageWarning().includes("只读") && !roStore.writeStorage("ciel.favs", "[]") && !roStore.writeJSON("ciel.favs", ["x"]) && !await roStore.commitEntries([["ciel.favs", "[]"]]), "G2: a failed upgrade backup boots read-only with a warning; reads stay available while writes are refused without touching disk");
ok(roStore.readStorage("ciel.favs") === "[\"A\"]" && roStore.listStorageEntries().some((entry) => entry.key === "ciel.favs" && entry.value === "[\"A\"]"), "G2: read-only boot exposes the loaded store to backup export");
// B10: 桌面 external-change 后不再永久锁死：写入暂停/内存数据仍可读出导出；重新载入磁盘数据可恢复保存。
const b10Base = {};
for (const path of storeLayout.STORAGE_LAYOUT_FILES) b10Base[path] = "{}";
b10Base["meta.json"] = JSON.stringify({ app: "Ciel", schemaVersion: storeLayout.STORE_SCHEMA_VERSION });
b10Base["editor/bookmarks.json"] = JSON.stringify({ documents: {} });
b10Base["editor/versions.json"] = JSON.stringify({ documents: {} });
b10Base["editor/rate-diffs.json"] = JSON.stringify({ folders: {} });
b10Base["library/charts.json"] = JSON.stringify({ documents: {} });
b10Base["library/projects.json"] = JSON.stringify({ sets: [] });
let b10DiskFavs = '[\"disk\"]';
let b10Generation = 'g1';
let b10AllowSave = false;
let b10BackupError = '';
globalThis.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => {
  if (cmd === 'ciel_store_load') { const files = { ...b10Base, 'extra/entries.json': JSON.stringify({ entries: { 'ciel.favs': b10DiskFavs } }) }; return { files, legacy: null, generation: b10Generation, ...(b10BackupError ? { backupError: b10BackupError } : {}) }; }
  if (cmd === 'ciel_store_save') { if (!b10AllowSave || args?.expectedGeneration !== b10Generation) throw new Error('store-external-change'); return 'saved-gen'; }
  throw new Error('unexpected ' + cmd);
} };
const b10Store = await freshStore('conflict-store');
b10Store.writeStorage('ciel.favs', '[\"memory\"]');
const b10Flush = await b10Store.flushDesktopStorage();
ok(!b10Flush && b10Store.hasStorageConflict() && !b10Store.writeStorage('ciel.favs', '[\"after\"]') && b10Store.readStorage('ciel.favs') === '[\"memory\"]' && b10Store.listStorageEntries().some((entry) => entry.key === 'ciel.favs' && entry.value === '[\"memory\"]'), 'B10: external-change blocks writing but keeps in-memory data readable for backup export');
b10BackupError = 'store-backup:X:/example';
const b10BlockedReload = await b10Store.reloadDesktopStorage();
ok(!b10BlockedReload && b10Store.hasStorageConflict() && !b10Store.writeStorage('ciel.favs', '[\"x\"]') && b10Store.readStorage('ciel.favs') === '[\"memory\"]', 'review: reloading while the disk version still fails its upgrade backup keeps read-only protection and returns false');
b10BackupError = '';
b10DiskFavs = '[\"disk-new\"]';
b10Generation = 'g2';
b10AllowSave = true;
const b10Reloaded = await b10Store.reloadDesktopStorage();
ok(b10Reloaded && !b10Store.hasStorageConflict() && b10Store.readStorage('ciel.favs') === '[\"disk-new\"]' && b10Store.writeStorage('ciel.favs', '[\"post\"]') && await b10Store.flushDesktopStorage(), 'B10: reloading disk data replaces memory, clears the conflict and restores saving with the new generation token');
const b10Banner = readFileSync(root + 'app/StorageEscapeBanner.tsx', 'utf8');
const b10App = readFileSync(root + 'app/App.tsx', 'utf8');
ok(b10Banner.includes('exportBackup()') && b10Banner.includes('reloadDesktopStorage()') && b10Banner.includes('storage.conflict.dismiss') && (b10App.match(/<StorageEscapeBanner \/>/g) || []).length === 2 && readFileSync(root + 'app/i18n.ts', 'utf8').includes('storage.conflict.reloadConfirm'), 'B10: the storage-conflict banner offers export / reload / dismiss in both main and editor scenes');
ok(b10App.includes('import { isStorageReadOnly } from "./storage";') && b10App.includes('if (isStorageReadOnly()) return false;'), 'review: App refuses library write-back and local saves while storage is read-only');
ok(readFileSync(root + 'app/i18n.ts', 'utf8').includes('不含编辑器里尚未保存的谱面修改') && readFileSync(root + 'app/AboutDialog.tsx', 'utf8').includes('check === "available" || check === "failed" || check === "unparsed"'), 'review: banner copy states the export scope and unparsed update checks still show the releases link');
const stMod = await import(pathToFileURL(join(dir, "storage.js")).href);
let storeFiles = null;
globalThis.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => { if (cmd === "ciel_store_load") return { files: {}, legacy: null }; if (cmd === "ciel_store_save") { storeFiles = args.files; return null; } throw new Error("unexpected " + cmd); } };
localStorage.setItem("ciel.migrateMe", "hello");
localStorage.setItem("ciel.settings.v1", JSON.stringify({ uiScale: 1.25 }));
await stMod.initDesktopStorage();
ok(stMod.isFileStorageEnabled() && stMod.readStorage("ciel.migrateMe") === "hello", "desktop storage migrates existing localStorage keys into memory on first run");
ok(localStorage.getItem("ciel.migrateMe") === "hello", "desktop migration leaves localStorage untouched as backup");
ok(await stMod.flushDesktopStorage() && storeFiles !== null && Object.keys(storeFiles).length === 12, "desktop flush saves the complete normalized file set");
ok(JSON.parse(storeFiles["extra/entries.json"]).entries["ciel.migrateMe"] === "hello" && JSON.parse(storeFiles["settings/app.json"]).settings.uiScale === 1.25, "desktop normalized files place unknown and settings entries correctly");
stMod.writeStorage("ciel.favs", JSON.stringify(["A"]));
ok(stMod.readStorage("ciel.favs") === JSON.stringify(["A"]) && localStorage.getItem("ciel.favs") === null, "file mode writes go to memory store, not localStorage");
ok(await stMod.flushDesktopStorage() && JSON.parse(storeFiles["library/collections.json"]).favorites[0] === "A", "flush writes collections into library/collections.json");
stMod.writeStorage("ciel.rmStale", "stale");
ok(await stMod.commitEntries([["ciel.rmKeep", "keep"]], ["ciel.rmStale"]) && stMod.readStorage("ciel.rmStale") === null && stMod.readStorage("ciel.rmKeep") === "keep" && JSON.parse(storeFiles["extra/entries.json"]).entries["ciel.rmStale"] === undefined, "A14: file-mode commitEntries deletes stale keys in one flush");
stMod.removeStorage("ciel.rmKeep"); await stMod.flushDesktopStorage();
stMod.removeStorage("ciel.migrateMe");
ok(stMod.readStorage("ciel.migrateMe") === null && (await stMod.flushDesktopStorage()) && JSON.parse(storeFiles["extra/entries.json"]).entries["ciel.migrateMe"] === undefined, "removeStorage removes the entry from its normalized file on flush");
// 并发 flush：第一笔延迟返回时又写入新值，最终磁盘必须是新值（旧快照不能后写覆盖）。
const serializedSaves = [];
let releaseFirstSave = null;
let firstSaveStarted;
const firstSaveStartedPromise = new Promise((resolve) => { firstSaveStarted = resolve; });
let holdFirstSave = true;
globalThis.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
  if (cmd !== "ciel_store_save") throw new Error("unexpected " + cmd);
  serializedSaves.push(args.files);
  if (holdFirstSave) { holdFirstSave = false; firstSaveStarted(); await new Promise((resolve) => { releaseFirstSave = resolve; }); }
  return null;
};
stMod.writeStorage("ciel.favs", JSON.stringify(["First"]));
const flushOne = stMod.flushDesktopStorage();
await firstSaveStartedPromise;
stMod.writeStorage("ciel.favs", JSON.stringify(["Second"]));
const flushTwo = stMod.flushDesktopStorage();
releaseFirstSave();
const [flushOkOne, flushOkTwo] = await Promise.all([flushOne, flushTwo]);
ok(flushOkOne && flushOkTwo && serializedSaves.length === 2 && JSON.parse(serializedSaves[0]["library/collections.json"]).favorites[0] === "First" && JSON.parse(serializedSaves[1]["library/collections.json"]).favorites[0] === "Second", "concurrent desktop flushes serialize and never let an older snapshot overwrite newer writes");
// 写失败保持 dirty，下一次 flush 能重试成功。
let saveAttempts = 0;
globalThis.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
  if (cmd !== "ciel_store_save") throw new Error("unexpected " + cmd);
  saveAttempts += 1;
  if (saveAttempts === 1) throw new Error("disk full");
  storeFiles = args.files;
  return null;
};
stMod.writeStorage("ciel.favs", JSON.stringify(["Retained"]));
const failedFlush = await stMod.flushDesktopStorage();
const retriedFlush = await stMod.flushDesktopStorage();
ok(failedFlush === false && retriedFlush === true && saveAttempts === 2 && JSON.parse(storeFiles["library/collections.json"]).favorites[0] === "Retained", "failed desktop flush keeps the store dirty so a later flush retries the latest data");
// ---- 曲库主界面键位 & 命令面板（Ctrl+K） ----
const libDefaults = libSettings.defaultLibraryKeybinds();
ok(libSettings.findLibraryKeybindConflicts({...libDefaults,playPause:"NumpadEnter"}).length === 1, "numpad Enter overlaps library Enter");
ok(libSettings.findKeybindConflicts({...libSettings.defaultEditorKeybinds(),playPause:"NumpadAdd"}).some(c => c.actions.includes("scrollSpeedUp")), "numpad plus overlaps editor Equal");
ok(snapPresets.snapDivisorForCode("NumpadAdd",{snap1:"Equal"}) === 1, "snap uses the same aliases as conflict checks");
ok(libDefaults.previousTrack === "ArrowLeft" && libDefaults.nextTrack === "ArrowRight" && libDefaults.playPause === "Space" && libDefaults.focusSearch === "Slash" && libDefaults.moveUp === "ArrowUp" && libDefaults.moveDown === "ArrowDown" && libDefaults.confirm === "Enter", "library defaults: ←→ tracks, ↑↓ select, Space play/pause, / search, Enter play");
ok(libKeys.matchesLibraryBind("ArrowLeft", libDefaults.previousTrack) && libKeys.matchesLibraryBind("ArrowRight", libDefaults.nextTrack) && libKeys.matchesLibraryBind("NumpadEnter", libDefaults.confirm) && libKeys.matchesLibraryBind("NumpadDivide", libDefaults.focusSearch), "library key matching handles track keys and numpad equivalents");
ok(libKeys.libraryActionForCode("ArrowLeft", libDefaults) === "previousTrack" && libKeys.libraryActionForCode("ArrowRight", libDefaults) === "nextTrack" && libKeys.libraryActionForCode("Space", libDefaults) === "playPause" && libKeys.libraryActionForCode("Enter", libDefaults) === "confirm" && libKeys.libraryActionForCode("Escape", libDefaults) === null, "library action lookup maps keys to actions and ignores unbound keys");
const libClash = libSettings.findLibraryKeybindConflicts({ ...libDefaults, nextTrack: "ArrowLeft" });
ok(libSettings.findLibraryKeybindConflicts(libDefaults).length === 0 && libClash.length === 1 && libClash[0].code === "ArrowLeft" && libClash[0].actions.join(",") === "previousTrack,nextTrack", "library keybind conflict detection catches duplicate bindings");
const { parseChartBookmarks, mergeBookmarks } = await import(pathToFileURL(join(dir, "bookmarks.js")).href);
ok(parseChartBookmarks(`[Editor]
Bookmarks: 300, 0,300,,x,-2, 20
[Metadata]
Bookmarks: 40`).join() === "0,20,300", "Read chart bookmarks only from Editor");
ok(mergeBookmarks([10,20], [20,30], undefined).join() === "10,20,30", "Merge older local markers");
ok(mergeBookmarks([10,20,40], [20,30], [10,20]).join() === "20,30,40", "Remember removed markers and add new ones");
const { timelineKeyboardTarget: arrowSeek } = await import(pathToFileURL(join(dir, "timelineKeys.js")).href);
ok(["ArrowRight", "ArrowUp"].every(key => arrowSeek(key, 2000, 8000) === 3000 && arrowSeek(key, 5000, 8000, true) === 8000), "forward audio arrows step and clamp");
ok(["ArrowLeft", "ArrowDown"].every(key => arrowSeek(key, 2000, 8000) === 1000 && arrowSeek(key, 2000, 8000, true) === 0), "backward audio arrows step and clamp");
const migratedKeys = libSettings.normalizeCielSettings({editorKeybinds:{volumeUp:"ArrowUp",volumeDown:"ArrowDown",playPause:"KeyP"}}).editorKeybinds;
ok(migratedKeys.volumeUp === "F10" && migratedKeys.volumeDown === "F9" && migratedKeys.playPause === "KeyP", "old volume bindings release the audio seek arrows without resetting unrelated keys");
const libNormEmpty = libSettings.normalizeCielSettings({});
ok(libNormEmpty.libraryKeybinds.previousTrack === "ArrowLeft" && libNormEmpty.libraryKeybinds.nextTrack === "ArrowRight" && libNormEmpty.libraryKeybinds.playPause === "Space", "normalizeCielSettings fills default library keybinds for old/missing settings");
const libNormCustom = libSettings.normalizeCielSettings({ libraryKeybinds: { previousTrack: "KeyJ", nextTrack: "KeyL", playPause: "", bad: 123 }, editorKeybinds: { playPause: "KeyP" } });
ok(libNormCustom.libraryKeybinds.previousTrack === "KeyJ" && libNormCustom.libraryKeybinds.nextTrack === "KeyL" && libNormCustom.libraryKeybinds.playPause === "Space" && libNormCustom.libraryKeybinds.focusSearch === "Slash" && libNormCustom.editorKeybinds.playPause === "KeyP", "custom library keybinds persist while invalid/missing entries fall back per action");
const libCmds = [
  { id: "a", title: "切到视图：谱面集", keywords: ["packs", "set"], run: () => {} },
  { id: "b", title: "播放 / 暂停", hint: "Space", keywords: ["play", "pause"], run: () => {} },
  { id: "c", title: "打开设置", keywords: ["settings", "preferences"], run: () => {} },
];
ok(libCmdsMod.filterLibraryCommands(libCmds, "").length === 3 && libCmdsMod.filterLibraryCommands(libCmds, "  ").length === 3, "command palette empty query lists all commands");
ok(libCmdsMod.filterLibraryCommands(libCmds, "SPACE").map((c) => c.id).join(",") === "b" && libCmdsMod.filterLibraryCommands(libCmds, "设置").map((c) => c.id).join(",") === "c" && libCmdsMod.filterLibraryCommands(libCmds, "zzz").length === 0, "command palette filters case-insensitively across title/hint/keywords");
const libAppSrc = readFileSync(root + "app/App.tsx", "utf8");
const libShortcutsSrc = readFileSync(root + "main/settings/ShortcutsSection.tsx", "utf8");
ok(libAppSrc.includes("libraryActionForCode") && libAppSrc.includes("LibraryPalette") && libAppSrc.includes("setPaletteOpen") && libShortcutsSrc.includes("libraryKeybinds") && libShortcutsSrc.includes("LIBRARY_KEYBIND_META"), "library keyboard handler, command palette and editable keybind UI are wired");
// ---- SV 工具箱：从时序页移出后接回右侧栏的 SV 页签 ----
const setupRailSrc = readFileSync(root + "editor/features/SetupRail.tsx", "utf8");
const svModalSrc = readFileSync(root + "editor/features/SvModal.tsx", "utf8");
const timingViewSrc = readFileSync(root + "editor/features/TimingView.tsx", "utf8");
const svRailEditorSrc = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(setupRailSrc.includes('"settings" | "bookmarks" | "versions" | "sv"') && setupRailSrc.includes('(["settings", "bookmarks", "versions", "sv"] as const)') && setupRailSrc.includes('{railTab === "sv" &&') && setupRailSrc.includes('{sv}'), "setup rail exposes the SV tab in expanded and collapsed modes and renders its panel");
ok(svRailEditorSrc.includes('import { SvModal } from "./features/SvModal";') && /sv=\{<SvModal inline open onClose=\{noop\} timingPoints=\{timingPoints\} onTimingPoints=\{setTimingPoints\} getCurrentTime=\{getCurrentTime\} selectionRange=\{selectionRange\} readOnly=\{!currentDocReady\}/.test(svRailEditorSrc) && svRailEditorSrc.includes('setSelectionRange(range ? { start: range.start, end: range.end, count: range.count } : null)'), "EditorShell mounts SvModal inline in the right rail wired to current timing points and selection range");
ok(!timingViewSrc.includes("SvModal") && svModalSrc.includes("export function SvModal("), "SV toolbox stays out of the timing view and its modal file is kept");
// ---- Relay：全局由 App 持有（主界面左侧栏入口），曲库发选中难度、编辑器登记当前文档；发布速率恒 1 ----
const relayHookSrc = readFileSync(root + "editor/hooks/useRelay.ts", "utf8");
const relayAppSrc = readFileSync(root + "app/App.tsx", "utf8");
const relayDefaults = libSettings.normalizeCielSettings({});
ok(!relayDefaults.relayAutoStart && relayDefaults.relayPort === 24050, "Relay defaults to manual start on 24050");
ok([0,-1,1.5,65536,"123"].every(relayPort => libSettings.normalizeCielSettings({relayPort}).relayPort === 24050), "Invalid Relay ports use the default");
ok([1,24120,65535].every(relayPort => libSettings.normalizeCielSettings({relayPort}).relayPort === relayPort) && libSettings.normalizeCielSettings({relayAutoStart:true}).relayAutoStart, "Relay preferences survive normalization");
const relayEditorSrc = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(relayHookSrc.includes("rate: 1") && !/current\.rate/.test(relayHookSrc) && !/\brate\s*:\s*number/.test(relayHookSrc), "relay always publishes NM (rate 1) for already-scaled chart time");
ok(/useRelay\(relaySource/.test(relayAppSrc) && relayAppSrc.includes("loadChartFor(activeSet.source") && relayAppSrc.includes("relaySource.current = libRelayInput") && (relayAppSrc.match(/\{relayNav\}/g) || []).length === 2 && relayAppSrc.includes("relay.startDetail") && relayAppSrc.includes("cielSettings.relayPort"), "App owns the global relay: main-interface sidebar button plus library selection publisher");
ok(!relayEditorSrc.includes("useRelay(") && !relayEditorSrc.includes("relay.toggle") && relayEditorSrc.includes("relaySource.current = {") && relayEditorSrc.includes("relayChanged.current = Date.now()"), "EditorShell only registers its live document as relay source and no longer owns the relay button");
ok(relayHookSrc.includes("previewing = true") && relayHookSrc.includes("!previewing && current.id") && relayHookSrc.includes("image: pendingImage") && relayHookSrc.includes("pendingImage = undefined"), "relay holds the chart frame until the background preview settles so MMA fetches bg on its one-shot identity change");
// ---- 编辑器时钟：媒体快照到达即平滑对齐（临界阻尼残差），避免偏差滞留又不产生回跳 ----
const clockLib = await import(pathToFileURL(join(dir, "editorClock.js")).href);
const ec = clockLib.createEditorClock(1000, 0);
clockLib.readEditorClock(ec, 0);
clockLib.syncEditorClock(ec, 1000, true, 1, 0);
ok(clockLib.readEditorClock(ec, 100) === 1100, "editor clock extrapolates between media snapshots");
clockLib.syncEditorClock(ec, 1180, true, 1, 100);
ok(clockLib.readEditorClock(ec, 100) === 1100, "a new snapshot never jumps the clock backwards (smooth realign)");
clockLib.syncEditorClock(ec, 1180, true, 1, 200);
const ec200 = clockLib.readEditorClock(ec, 200);
const ec300 = clockLib.readEditorClock(ec, 300);
ok(ec200 > 1240 && ec200 < 1280 && ec300 > 1370 && ec300 < 1380, "snapshot offset is absorbed instead of snapped, and an unchanged snapshot keeps extrapolating");
ok(Math.abs(clockLib.readEditorClock(ec, 400) - 1480) < 1 && Math.abs(clockLib.readEditorClock(ec, 600) - 1680) < 0.05, "the residual is absorbed quickly so a small lag does not linger");
// 起播延迟复现：play 后外推 250ms，第一次 timeupdate 给出的真实位置落后 ~52ms——不能向后跳。
const ecPlay = clockLib.createEditorClock(3001, 0);
clockLib.syncEditorClock(ecPlay, 3001, true, 1, 0);
const ecBeforeSnap = clockLib.readEditorClock(ecPlay, 250);
clockLib.syncEditorClock(ecPlay, 3198.7, true, 1, 250);
const ecAfterSnap = clockLib.readEditorClock(ecPlay, 250.1);
ok(Math.abs(ecBeforeSnap - 3251) < 0.01 && ecAfterSnap >= ecBeforeSnap - 0.01 && ecAfterSnap - ecBeforeSnap < 1, "play-start latency realigns without a visible backward jump");
ok(clockLib.readEditorClock(ecPlay, 300) > ecAfterSnap, "the clock keeps moving forward after absorbing the realign");
clockLib.syncEditorClock(ec, 1500, false, 1, 300);
ok(clockLib.readEditorClock(ec, 999) === 1500, "paused editor clock reports the snapshot position");
clockLib.syncEditorClock(ec, 1500, true, 2, 300);
ok(clockLib.readEditorClock(ec, 400) === 1700, "a playback-rate change realigns and runs at the new rate");
ec.seekTarget = 800;
ec.seekDeadline = 5000;
clockLib.syncEditorClock(ec, 800, true, 2, 410);
ok(clockLib.readEditorClock(ec, 500, 800, true) === 800 && clockLib.readEditorClock(ec, 570, 800, true) === 800, "seek target holds while the decoder is still seeking");
ok(clockLib.readEditorClock(ec, 580, 812, false) === 812 && ec.seekTarget === undefined && clockLib.readEditorClock(ec, 590) === 832, "seek resumes extrapolation from actual playback once the decoder lands");
// 向后 seek 时旧位置天然 > target，落地前的旧 live 不能解除锁定（播放中跳转闪回旧位置的真回归）。
ec.seekTarget = 400; ec.seekDeadline = 5000;
ok(clockLib.readEditorClock(ec, 600, 900, true) === 400 && clockLib.readEditorClock(ec, 620, 900, false) === 400, "stale pre-seek position never releases a backward seek early");
ok(clockLib.readEditorClock(ec, 630, 420, false) === 420 && ec.seekTarget === undefined, "backward seek releases once the decoder reaches the target");
ec.seekTarget = 400; ec.seekDeadline = 10;
ok(clockLib.readEditorClock(ec, 700, 900, false) === 900 && ec.seekTarget === undefined, "a seek that never lands releases at its deadline and adopts the real position");
ec.seekTarget = 400;
clockLib.syncEditorClock(ec, 400, false, 2, 600);
ok(ec.seekTarget === undefined && ec.seekDeadline === undefined && clockLib.readEditorClock(ec, 610, 900) === 400, "pause cancels a pending live seek");
const clockHookSrc = readFileSync(root + "editor/hooks/useEditorClock.ts", "utf8");
ok(clockHookSrc.includes("syncEditorClock(clockRef.current") && clockHookSrc.includes("readEditorClock(clockRef.current") && !clockHookSrc.includes("> 300"), "useEditorClock goes through the realigning pure clock");
// F8: 时钟同步移到 layout effect（提交后），render 期不再改 ref；同帧多渲染/丢弃渲染不会让时钟错位。
const clockSyncEffect = clockHookSrc.slice(clockHookSrc.indexOf("useLayoutEffect(() => {"), clockHookSrc.indexOf("}, []);", clockHookSrc.indexOf("useLayoutEffect(() => {")));
ok(clockHookSrc.includes("useLayoutEffect") && clockHookSrc.split("syncEditorClock(").length - 1 === 1 && clockSyncEffect.includes("syncEditorClock(clockRef.current, snap.positionMs, playingNow, liveRate, now)") && clockSyncEffect.includes("if (!playingNow) visualRef.current.land(now)"), "F8: useEditorClock calls syncEditorClock and lands the visual seek clock only inside useLayoutEffect (no ref mutation during render)");
ok(!/const visualRef = useRef\(createSeekVisualClock\(\)\);[\s\S]{0,120}?if \(!playingNow\) visualRef\.current\.land\(performance\.now\(\)\);/.test(clockHookSrc), "F8: the visual clock no longer lands during render");
// ---- E6/E7/E8：波形对比与设计页的 rAF 只在播放中持续；空闲置 0 帧；波形对比 key 覆盖整组行 ----
const wfcSrc = readFileSync(root + "editor/features/WaveformComparison.tsx", "utf8");
const dvSrc = readFileSync(root + "editor/features/DesignView.tsx", "utf8");
const timingModalSrc2 = readFileSync(root + "editor/features/TimingModal.tsx", "utf8");
ok(!wfcSrc.includes("raf = requestAnimationFrame(draw);") && wfcSrc.includes("if (playing) raf = requestAnimationFrame(frame);") && wfcSrc.includes("useEffect(() => { requestPaintRef.current?.(); });") && timingModalSrc2.includes("getCurrentTime={getCurrentTime} playing={isPlaying}"), "E6: WaveformComparison only loops while playing and repaints once on demand after prop/state changes");
ok(wfcSrc.includes("layout.rows.map((r) =>") && wfcSrc.includes("layout.beatMs") && wfcSrc.includes("rowSig"), "E7: waveform comparison repaint key covers every row (next red line included) and beatMs");
ok(!dvSrc.includes("frame = requestAnimationFrame(paint);") && dvSrc.includes("if (playing) frame = requestAnimationFrame(tick);") && dvSrc.includes("useEffect(() => { paintRef.current?.(); });") && dvSrc.includes("scene.subscribe("), "E8: DesignView stops its permanent rAF loop; it paints while playing or when the scene/time changes");
// ---- E9：ManiaEditor 鼠标移动不再无条件重绘；hover 命中按列分桶，目标变化才更新状态/重绘 ----
const meE9 = readFileSync(root + "editor/features/ManiaEditor.tsx", "utf8");
const meHover = meE9.slice(meE9.indexOf("const handleMove = (event: React.MouseEvent)"), meE9.indexOf("const handleUp = (event: React.MouseEvent)"));
const mePointerMove = meE9.slice(meE9.indexOf("const handlePointerMove = (event: React.PointerEvent"), meE9.indexOf("const handlePointerUp = (event: React.PointerEvent"));
const meNoteUnder = meE9.slice(meE9.indexOf("const noteUnder = ("), meE9.indexOf("// 长条远端：拖着改长度"));
const meTailUnder = meE9.slice(meE9.indexOf("const tailUnder = ("), meE9.indexOf("const endHandleUnder = ("));
ok(meE9.includes("const notesInColumn = (column: number): ManiaNote[] =>") && meNoteUnder.includes("notesInColumn(hitColumn)") && !meNoteUnder.includes("for (let i = notes.length - 1") && meTailUnder.includes("notesInColumn(hitColumn)") && !meTailUnder.includes("for (let i = notes.length - 1"), "E9: ManiaEditor hit tests scan only the pointer's column bucket instead of the whole chart");
ok(!/if \(event\.pointerType === "mouse"\) \{\s*invalidate\(\);/.test(mePointerMove) && /if \(event\.pointerType === "mouse"\) \{[\s\S]{0,200}?handleMove\(event\);/.test(mePointerMove), "E9: mouse pointermove no longer invalidates unconditionally before handleMove");
const meHoverLf = meHover.replace(/\r\n/g, "\n");
ok(/if \(hoverEndIdRef\.current !== \(hoveredEnd\?\.id \?\? null\)\) \{[\s\S]{0,200}?setEndHover\(!!hoveredEnd\);\s*invalidate\(\);/.test(meHoverLf) && meHoverLf.includes("applyBoxSelection(box);\n      }\n      invalidate();") && meHoverLf.includes("grab.moved = true;\n      }\n      invalidate();"), "E9: hover updates and invalidates only when the target changes, while drag branches invalidate their own previews");
// ---- D8：App 只订阅曲目/播放中/时长派生视图，positionMs 高频变化不再整树重渲 ----
const appD8 = readFileSync(root + "app/App.tsx", "utf8");
ok(!appD8.includes("() => media.getSnapshot()") && appD8.includes("useSyncExternalStore(subscribeAppMedia, appMediaView)") && appD8.includes("c.track === s.track && c.playing === s.playing && c.durationMs === s.durationMs") && !/mediaSnap\.(positionMs|volume|playbackRate|preservesPitch|owner|error)/.test(appD8), "D8: App subscribes to a stable derived media view (track/playing/duration only), so positionMs updates cannot re-render the App tree");
// ---- D11/D4/D5：Rate 草稿先读后写；非预览 keepPitch 跟随设置；关掉底部时间轴不跑技能计算 ----
ok(shellSaveText.includes("rateDraftsLoadedRef") && shellSaveText.includes("rateDraftsPendingKeyRef") && shellSaveText.includes("if (createdDiffs !== loaded.list) return;") && /if \(rateDraftsPendingKeyRef\.current === rateDiffsKey\)/.test(shellSaveText), "D11: Rate-draft writeback waits until the read list for the active key has reached state, so the mount pass cannot overwrite stored drafts");
ok(!shellSaveText.includes("media.setPreservesPitch(true);") && shellSaveText.includes("media.setPreservesPitch(cielSettings.keepPitchWhenSlowed);") && shellSaveText.includes("media.setPreservesPitch(ratePreview.keepPitch);") && shellSaveText.includes("media.setPreservesPitch(keepPitchRef.current);"), "D4: non-preview pitch preservation follows keepPitchWhenSlowed while the Rate preview keeps its own toggle");
ok(shellSaveText.includes("useRealSkillset(notes, keys, cielSettings.showSkillsetGraph && cielSettings.showBottomTimeline && !skillsetCollapsed, skillDocument)"), "D5: hiding the bottom timeline stops the real skillset computation");
// ---- G8/G9：About 打开链接失败可复位并显示正确地址；检查更新按钮 aria-busy ----
const aboutG8 = readFileSync(root + "app/AboutDialog.tsx", "utf8");
ok(!aboutG8.includes("setFailed(true)") && aboutG8.includes("setFailedUrl(\"\")") && aboutG8.includes("setFailedUrl(repo + \"/releases\")") && aboutG8.includes("setFailedUrl(repo)") && aboutG8.includes("{failedUrl &&") && aboutG8.includes("aria-busy={check === \"checking\"}") && aboutG8.includes("if (request.current) return;"), "G8/G9: About resets link failures, reports the releases URL (not the repo home) on failure, and marks the checking button busy without allowing re-entry");
// ---- 平滑滚动：跳转时画面从上一个视觉位置滑向目标，而不是硬切 ----
const seekLib = await import(pathToFileURL(join(dir, "seekVisualClock.js")).href);
const svc = seekLib.createSeekVisualClock();
ok(seekLib.SEEK_EASE_PER_SECOND === 18 && seekLib.SCRUB_EASE_PER_SECOND === 30, "seek glide constants: smooth slower than scrub");
ok(svc.read(1000, 0) === 1000 && !svc.active(0), "visual clock follows the live time while idle");
svc.begin(1000, 3000, "smooth", 100);
ok(svc.read(3000, 100) === 1000, "a smooth seek starts from the previous visual position");
ok(Math.abs(svc.read(3000, 116.7) - 1000) < 0.06 * 2000, "a smooth seek eases in: the first frame moves only a few percent of the distance");
const svMid = svc.read(3000, 250);
ok(svMid > 1000 && svMid < 3000 && svc.active(250), "a smooth seek glides toward the target instead of cutting");
let svSettleAt = 0;
for (let t = 260; t < 2000; t += 16) { if (svc.read(3000, t) === 3000 && !svc.active(t)) { svSettleAt = t; break; } }
ok(svSettleAt > 0 && svSettleAt < 1200, "a smooth seek settles on the target within a second");
svc.begin(3000, 0, "smooth", 1300);
ok(svc.read(0, 1300) === 3000 && svc.read(0, 1330) < 3000 && svc.read(0, 1330) > 0, "backward seeks glide from the previous position too");
svc.begin(svc.read(0, 1400), 500, "instant", 1400);
ok(svc.read(500, 1400) === 500 && !svc.active(1400), "instant seeks cancel the glide and land immediately");
svc.begin(1000, 2000, "smooth", 2000);
ok(svc.active(2000), "glide reports active for the render loops");
svc.cancel();
ok(svc.read(2000, 2010) === 2000 && !svc.active(2010), "cancel snaps the visual clock back to the live time");
svc.begin(1000, 2000, "scrub", 3000);
const scrubMid = svc.read(2000, 3050);
svc.begin(1000, 2000, "smooth", 4000);
const smoothMid = svc.read(2000, 4050);
ok(scrubMid > smoothMid, "scrub glides faster than smooth");
// ---- 播放中 seek：飞行期外推、落地后零初速吸收领先量，速度不反向（不出现“先回滑再掉头弹回”） ----
const playClock = seekLib.createSeekVisualClock();
const playTarget = 1000 - 138;
playClock.begin(1000, playTarget, "smooth", 0, 1000);
const inflightExpected = playTarget + 1000 * 0.03 + 138 * (1 + 18 * 0.03) * Math.exp(-18 * 0.03);
const inflight = playClock.read(playTarget, 30);
ok(Math.abs(inflight - inflightExpected) < 1e-6 && inflight > 1000, "a playing seek extrapolates from the target while the decoder is in flight");
ok(playClock.active(30), "an in-flight playing seek stays active");
playClock.land(30);
ok(Math.abs(playClock.read(playTarget, 30) - inflight) < 1e-6, "landing keeps the visual position continuous");
let playPrev = inflight, playMinStep = Infinity, playMaxStep = -Infinity;
for (let n = 1; n <= 60; n++) {
  const t = 30 + n * 16.7;
  const vis = playClock.read(playTarget + 16.7 * n, t);
  const step = vis - playPrev;
  if (step < playMinStep) playMinStep = step;
  if (step > playMaxStep) playMaxStep = step;
  playPrev = vis;
}
ok(playMinStep > -0.5, "after landing a playing seek never reverses direction (no bounce)");
ok(playMaxStep < 100, "after landing a playing seek never lurches forward");
for (let n = 61; n <= 300; n++) { const t = 30 + n * 16.7; playClock.read(playTarget + 16.7 * n, t); }
ok(!playClock.active(30 + 300 * 16.7), "a playing seek settles back onto live");
const bigBack = seekLib.createSeekVisualClock();
bigBack.begin(1000, 734, "smooth", 0, 1000);
bigBack.land(20);
let bigPrev = bigBack.read(734, 20), bigMin = Infinity;
for (let n = 1; n <= 80; n++) { const t = 20 + n * 16.7; const vis = bigBack.read(734 + 16.7 * n, t); bigMin = Math.min(bigMin, vis - bigPrev); bigPrev = vis; }
ok(bigMin < -0.2, "a large backward playing seek still glides backward smoothly");
const stillPlay = seekLib.createSeekVisualClock();
stillPlay.begin(1000, 1000 - 80, "smooth", 0, 500);
stillPlay.land(10);
let stillPrev = stillPlay.read(920, 10), stillMax = 0;
for (let n = 1; n <= 20; n++) { const t = 10 + n * 16.7; const vis = stillPlay.read(920 + 0.5 * 16.7 * n, t); stillMax = Math.max(stillMax, Math.abs(vis - stillPrev)); stillPrev = vis; }
ok(stillMax < 12, "playback-rate scaling keeps the playing glide bounded when the rate is not 1x");
const shellVisualSrc = readFileSync(root + "editor/EditorShell.tsx", "utf8");
ok(shellVisualSrc.includes("getVisualCurrentTime={getVisualCurrentTime}") && shellVisualSrc.includes("isVisualSeekActive={isVisualSeekActive}") && !shellVisualSrc.includes("isVisualSeekActive={() => false}") && shellVisualSrc.includes("smoothScrolling={settings.smoothScrolling}") && shellVisualSrc.includes("beginVisualSeek(previousVisual, target"), "EditorShell wires the seek visual clock into the canvases and bottom timeline");
ok(clockHookSrc.includes("createSeekVisualClock") && clockHookSrc.includes("readVisual") && clockHookSrc.includes("beginVisualSeek") && clockHookSrc.includes("cancelVisualSeek"), "useEditorClock owns the seek visual clock");
ok(clockHookSrc.includes("playingNow ? liveRate * 1000 : 0") && (clockHookSrc.match(/visualRef\.current\.land\(now\)/g) || []).length >= 2 && !clockHookSrc.includes("visualRef.current.land(performance.now())"), "useEditorClock feeds the playback rate to the visual clock and reports landing (now after commit / on seek release)");
// ---- 波形缓存：完整 PCM 只保留最近一首，切歌后旧的 AudioBuffer 不再滞留 ----
const waveformMod = await import(pathToFileURL(join(dir, "waveform.js")).href);
const oldWindow = globalThis.window, oldFetch = globalThis.fetch;
let waveformFetches = 0;
globalThis.window = { AudioContext: class { async decodeAudioData() { return { length: 8, duration: 0.5, numberOfChannels: 2, getChannelData: () => new Float32Array(8) }; } async close() {} } };
globalThis.fetch = async () => { waveformFetches++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }; };
try {
  await waveformMod.decodeWaveform("https://example.invalid/a.mp3", 4);
  await waveformMod.decodeWaveform("https://example.invalid/a.mp3", 4);
  ok(waveformFetches === 1, "waveform cache still reuses the current audio");
  await waveformMod.decodeWaveform("https://example.invalid/b.mp3", 4);
  await waveformMod.decodeWaveform("https://example.invalid/a.mp3", 4);
  ok(waveformFetches === 3, "waveform cache evicts the previous audio's full PCM after switching songs");
  const wf = await waveformMod.decodeWaveform("https://example.invalid/a.mp3", 4);
  ok(wf && wf.peaks.length === 4 && wf.buffer && wf.durationMs === 500, "waveform decode still returns peaks and the decoded buffer");
  let calls = 0, concurrent = 0, peak = 0;
  globalThis.fetch = async () => ({ ok: ++calls > 1, arrayBuffer: async () => new ArrayBuffer(16) });
  ok(!await waveformMod.decodeWaveform("retry") && !!await waveformMod.decodeWaveform("retry"), "failed waveform fetch is retryable");
  window.AudioContext = class {
    async decodeAudioData() {
      peak = Math.max(peak, ++concurrent);
      await new Promise(resolve => setTimeout(resolve, 10));
      return wf.buffer;
    }
    async close() { concurrent--; }
  };
  const beforeBurst = calls;
  const first = waveformMod.decodeWaveform("slow");
  await new Promise(resolve => setTimeout(resolve, 1));
  const jobs = await Promise.all([first, ...Array.from({length:11}, (_,i) => waveformMod.decodeWaveform("switch"+i))]);
  ok(peak === 1 && !concurrent && jobs.filter(Boolean).length === 1 && jobs.at(-1), "rapid switches serialize decoding and discard obsolete results");
  ok(calls - beforeBurst === 2, "waveform skips obsolete fetches in a burst while the decoder is busy");
  await waveformMod.decodeWaveform(null);
  ok(waveformMod.waveformStats.waveformBytes === 0, "empty source detaches the previous waveform");
  waveformMod.releaseWaveform();
  // F6/G12: 波形缓存按消费者归属/引用计数；多消费者并发不互相中断，全部释放后字节数归零
  const wstats = waveformMod.waveformStats;
  const wBytes = () => wstats && typeof wstats.waveformBytes === "number" ? wstats.waveformBytes : -1;
  const ownerA = Symbol("wf-a"), ownerB = Symbol("wf-b"), ownerC = Symbol("wf-c");
  globalThis.fetch = async () => { calls += 1; waveformFetches++; return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }; };
  window.AudioContext = class { async decodeAudioData() { return { length: 8, duration: 0.5, numberOfChannels: 2, getChannelData: () => new Float32Array(8) }; } async close() {} };
  const [wa, wb] = await Promise.all([waveformMod.decodeWaveform("https://example.invalid/shared.mp3", 4, ownerA), waveformMod.decodeWaveform("https://example.invalid/shared.mp3", 4, ownerB)]);
  ok(!!wa && !!wb && wa.buffer === wb.buffer, "F6: two consumers of the same audio share one decoded waveform");
  ok(wBytes() === 8 * 2 * 4 + 4 * 4, "G12: waveformBytes counts the shared PCM once");
  waveformMod.releaseWaveform(ownerA);
  ok(wBytes() === 8 * 2 * 4 + 4 * 4, "F6: releasing one consumer keeps the shared buffer for the other");
  waveformMod.releaseWaveform(ownerB);
  ok(wBytes() === 0, "G12: waveformBytes drops to zero once the last owner releases");
  const fetchesBefore = waveformFetches;
  const [wa2, wc2] = await Promise.all([waveformMod.decodeWaveform("https://example.invalid/a2.mp3", 4, ownerA), waveformMod.decodeWaveform("https://example.invalid/b2.mp3", 4, ownerC)]);
  ok(!!wa2 && !!wc2 && waveformFetches === fetchesBefore + 2, "F6: concurrent decodes for different consumers are not aborted by each other");
  ok(wBytes() === 2 * (8 * 2 * 4 + 4 * 4), "G12: waveformBytes sums all live decoded buffers");
  waveformMod.releaseWaveform();
  waveformMod.releaseWaveform();
  ok(wBytes() === 0, "G12: releasing all consumers zeroes waveformBytes without double counting");
  esbuild.buildSync({ entryPoints: [root+"main/mapping/audioConcat.ts",root+"editor/storyboard/scene.ts"], bundle:true, platform:"node", format:"esm", outdir:dir, entryNames:"[name]" });
  const {marathonBlocks} = await import(pathToFileURL(join(dir,"audioConcat.js")).href);
  const parts = [{url:"a",durationMs:100},{url:"b",durationMs:1200}];
  let samples = 0, largest = 0;
  const before = calls;
  for await (const block of marathonBlocks(parts, 100)) {
    if (!samples) ok(calls === before+1, "marathon decodes only the first track before encoding");
    samples += block[0].length;
    largest = Math.max(largest, block[0].length);
  }
  ok(samples === 44100*2.4 && largest <= 44100 && parts[0].durationMs === 1000, "bounded audio blocks align with minimum chart span");
  globalThis.fetch = async () => ({ok:false});
  let rejected = false;
  try { await marathonBlocks(parts,100).next(); } catch { rejected = true; }
  ok(rejected, "bad audio cannot silently produce a partial marathon");
  // ---- A12: 马拉松音频可取消 / 抗混叠 / 缺段明确错误（含段名） ----
  let missingMsg = "";
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
  try {
    for await (const _ of marathonBlocks([{ url: "u1", durationMs: 100, name: "Seg A" }, { url: null, durationMs: 100, name: "Seg B" }], 100)) { /* consume */ }
  } catch (e) { missingMsg = String(e && e.message || e); }
  ok(/missing audio/i.test(missingMsg) && missingMsg.includes("Seg B"), "A12: missing audio error names the failing segment");
  globalThis.fetch = async () => ({ ok: false });
  let decodeFailMsg = "";
  try { await marathonBlocks([{ url: "u2", durationMs: 100, name: "Broken Seg" }], 100).next(); } catch (e) { decodeFailMsg = String(e && e.message || e); }
  ok(/decode failed/i.test(decodeFailMsg) && decodeFailMsg.includes("Broken Seg"), "A12: decode failure error names the failing segment");
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
  const abortAc = new AbortController();
  abortAc.abort();
  let abortedBefore = false;
  try { await marathonBlocks([{ url: "u3", durationMs: 100, name: "Seg C" }], 0, abortAc.signal).next(); } catch (e) { abortedBefore = !!e && (e.name === "AbortError" || /abort/i.test(String(e.message))); }
  ok(abortedBefore, "A12: an already-aborted signal stops marathon blocks immediately");
  const abortAc2 = new AbortController();
  const abortIter = marathonBlocks([{ url: "u4", durationMs: 5000, name: "Long Seg" }], 0, abortAc2.signal);
  const abortFirst = await abortIter.next();
  abortAc2.abort();
  let abortedMid = false;
  try { await abortIter.next(); } catch (e) { abortedMid = !!e && (e.name === "AbortError" || /abort/i.test(String(e.message))); }
  ok(!abortFirst.done && abortedMid, "A12: aborting mid-encode stops the next block immediately");
  const { resampleChannel } = await import(pathToFileURL(join(dir, "audioConcat.js")).href);
  const mkSine = (len, rate, freq) => { const s = new Float32Array(len); for (let i = 0; i < len; i++) s[i] = Math.sin(2 * Math.PI * freq * i / rate); return s; };
  const passSrc = mkSine(9600, 96000, 1000);
  const passOut = resampleChannel(passSrc, 96000 / 44100);
  let passPeak = 0; for (let i = 200; i < passOut.length - 200; i++) passPeak = Math.max(passPeak, Math.abs(passOut[i]));
  ok(passOut.length === Math.floor(9600 * 44100 / 96000) && passPeak > 0.9 && passPeak < 1.1, "A12: resampler preserves passband (1kHz @96k -> 44.1k) gain");
  const aliasSrc = mkSine(9600, 96000, 35000);
  const aliasOut = resampleChannel(aliasSrc, 96000 / 44100);
  let aliasPeak = 0; for (let i = 200; i < aliasOut.length - 200; i++) aliasPeak = Math.max(aliasPeak, Math.abs(aliasOut[i]));
  ok(aliasPeak < 0.1, "A12: resampler low-passes a 35kHz tone above target Nyquist instead of aliasing it (peak=" + aliasPeak.toFixed(4) + ")");
  const sameRate = resampleChannel(new Float32Array([0.5, -0.25, 1]), 1, 1, 2);
  ok(sameRate.length === 2 && sameRate[0] === -0.25 && sameRate[1] === 1, "A12: ratio 1 copies the exact source range without filtering");
  const marathonUiSrc = ["main/mapping/MarathonPanel.tsx", "main/mapping/MappingPage.tsx", "main/mapping/useProjectActions.ts"].map((p) => readFileSync(root + p, "utf8")).join("\n");
  ok(marathonUiSrc.includes("new AbortController()") && marathonUiSrc.includes("controller.signal") && marathonUiSrc.includes("abortRef.current?.abort()") && marathonUiSrc.includes("concatAudio(audioParts, gap, signal)"), "A12: marathon UI exposes cancel and threads its AbortSignal down to concatAudio");
  const {Storyboard} = await import(pathToFileURL(join(dir,"scene.js")).href);
  const doc = globalThis.document, image = globalThis.Image;
  try {
    globalThis.document = {createElement:()=>({})};
    globalThis.Image = class {naturalWidth=3840; naturalHeight=2160; removeAttribute(){}};
    const scene = new Storyboard([], p=>p, ()=>{});
    for (let i=0;i<8;i++) scene.image("img"+i);
    for (const item of [...scene.images.values()]) item.onload();
    ok(scene.pixels <= 32000000 && scene.images.size === 3 && !scene.pending, "concurrent image completions respect storyboard pixel budget");
    scene.clear();
    ok(!scene.images.size && !scene.pixels && !scene.retryAt.size, "storyboard release drops images and retry state");
  } finally { globalThis.document=doc; globalThis.Image=image; }
} finally {
  globalThis.window = oldWindow;
  globalThis.fetch = oldFetch;
}
const waveformSrc = readFileSync(root + "media/waveform.ts", "utf8");
ok(waveformSrc.includes("consumerKeys") && waveformSrc.includes("dropEntry(entry)") && waveformSrc.includes("stats.waveformBytes = Math.max(0, stats.waveformBytes - entry.bytes)") && !waveformSrc.includes("MAX_CACHE_ENTRIES"), "F6/G12: waveform PCM cache is owned per consumer, evicted with its last owner, and waveformBytes is decremented on eviction");
const useWaveformSrc = readFileSync(root + "editor/hooks/useWaveform.ts", "utf8");
ok(useWaveformSrc.includes("releaseWaveform(owner)") && useWaveformSrc.includes("decodeWaveform(url, buckets, owner)") && useWaveformSrc.includes("useRef<WaveformConsumer | null>"), "F6: useWaveform acquires and releases its own consumer lease instead of aborting every consumer's waveform");
// ---- A1: per-note 采样段在 parse → ManiaNote → serialize 的 round-trip ----
const ratingsMod = await import(pathToFileURL(join(dir, "useSetRatings.js")).href);
const sampleSrc = [
  "osu file format v14", "", "[General]", "AudioFilename: a.mp3", "Mode: 3", "",
  "[Metadata]", "Title:Sample", "Artist:A", "Creator:C", "Version:Hard", "",
  "[Difficulty]", "CircleSize:4", "OverallDifficulty:8", "HPDrainRate:8", "",
  "[TimingPoints]", "1000,500,4,1,0,100,1,8", "",
  "[HitObjects]",
  "64,192,1000,1,0,2:3:5:60:custom-a.wav",
  "192,192,1500,128,0,2200:1:2:7:80:hold-sample.ogg", "",
].join("\n");
const sampleChart = os.parseOsu(sampleSrc);
const s0 = sampleChart.notes[0], s1 = sampleChart.notes[1];
ok(s0.sampleSet === 2 && s0.additionSet === 3 && s0.sampleIndex === 5 && s0.sampleVolume === 60 && s0.sampleFile === "custom-a.wav",
  "parseOsu keeps per-note sample fields on rice notes");
ok(s1.endTime === 2200 && s1.sampleSet === 1 && s1.additionSet === 2 && s1.sampleIndex === 7 && s1.sampleVolume === 80 && s1.sampleFile === "hold-sample.ogg",
  "parseOsu keeps per-note sample fields on holds");
const sampleNotes = ratingsMod.chartToManiaNotes(sampleChart);
ok(sampleNotes[0].sampleSet === 2 && sampleNotes[0].additionSet === 3 && sampleNotes[0].sampleFile === "custom-a.wav" && sampleNotes[1].sampleVolume === 80 && sampleNotes[1].sampleFile === "hold-sample.ogg",
  "chartToManiaNotes carries per-note samples into ManiaNote");
const sampleText = oe.serializeOsuText(sampleSrc, sampleNotes, 4);
ok(sampleText.includes("64,192,1000,1,0,2:3:5:60:custom-a.wav") && sampleText.includes("192,192,1500,128,0,2200:1:2:7:80:hold-sample.ogg"),
  "serializeOsuText writes the per-note sample fields back unchanged");
// ---- F4/F5: 冷启动定位走 MediaService.startAtMs；seek 失败不提前 markSeek ----
const f4f5Shell = readFileSync(root + "editor/EditorShell.tsx", "utf8");
const togglePlaybackBlock = f4f5Shell.slice(f4f5Shell.indexOf("function togglePlayback"), f4f5Shell.indexOf("/* ------------------------- 视图 / 布局设置"));
ok(togglePlaybackBlock.includes("s.durationMs > 0") && togglePlaybackBlock.includes("startAtMs") && togglePlaybackBlock.includes('media.play(playbackTrack, { owner: "editor", startAtMs })') && !togglePlaybackBlock.includes('start: "start"'), "F4: togglePlayback hands the pending chart position to media.play(startAtMs) instead of restarting from 0 while metadata is not ready");
ok((f4f5Shell.match(/const seekResult = media\.seek\(target \* timeScale\);/g) || []).length >= 2 && /if \(seekResult\.ok\) \{[\s\S]{0,160}?markSeek\(target\);/.test(f4f5Shell) && !/markSeek\(target\);\s*media\.seek\(target \* timeScale\);/.test(f4f5Shell), "F5: EditorShell only marks the clock after media.seek reports ok and keeps the pending target otherwise");
ok(f4f5Shell.includes("pendingSeekRetryRef") && /if \(!seekResult\.ok\) \{[\s\S]{0,300}?pendingSeekRetryRef\.current < 2/.test(f4f5Shell), "F5: failed pending seek keeps the target and retries instead of dropping it");
const pendingSeekEffect = f4f5Shell.slice(f4f5Shell.indexOf("// 音源元数据就绪后"), f4f5Shell.indexOf("/** 保存已落盘"));
ok(/if \(!seekResult\.ok\)[\s\S]{0,900}?pendingSeekRef\.current = null;[\s\S]{0,200}?const actual = media\.getSnapshot\(\);[\s\S]{0,120}?localMsRef\.current = clamp\(actual\.positionMs \/ timeScale/.test(pendingSeekEffect) && pendingSeekEffect.includes("cancelVisualSeek();"), "ui-review: after pending-seek retries are exhausted EditorShell clears pendingSeekRef, resyncs the cursor to the real media position and cancels the stale visual seek");
// ---- F7: 慢放键与 Rate 面板试听共用一个派生源 ----
ok(playbackRateMod.derivePlaybackRate({ baseRate: 1, previewRate: null, slowMo: false }) === 1 && playbackRateMod.derivePlaybackRate({ baseRate: 1, previewRate: 1.5, slowMo: false }) === 1.5 && playbackRateMod.derivePlaybackRate({ baseRate: 1, previewRate: 1.5, slowMo: true }) === 0.25 && playbackRateMod.derivePlaybackRate({ baseRate: 0.75, previewRate: null, slowMo: true }) === 0.25 && playbackRateMod.derivePlaybackRate({ baseRate: 0.75, previewRate: null, slowMo: false }) === 0.75 && playbackRateMod.derivePlaybackRate({ baseRate: Number.NaN, previewRate: null, slowMo: false }) === 1, "F7: derived playback rate = slow-mo (highest priority) else preview else base");
const slowKeySrc = readFileSync(root + "editor/hooks/useEditorHotkeys.ts", "utf8");
ok(!slowKeySrc.includes("media.setPlaybackRate") && slowKeySrc.includes("setSlowMoHeld(true)") && slowKeySrc.includes("setSlowMoHeld(false)"), "F7: the slow-mo hotkey only toggles the derived-source state and never writes playbackRate");
ok(!f4f5Shell.includes("slowPrevRateRef") && !f4f5Shell.includes("ppRateBeforePreviewRef") && (f4f5Shell.match(/media\.setPlaybackRate\(/g) || []).length === 2 && f4f5Shell.includes("const derivedPlaybackRate = derivePlaybackRate({") && f4f5Shell.includes("media.setPlaybackRate(derivedPlaybackRate)"), "F7: EditorShell writes playbackRate once from the derived value (plus unmount restore)");
// ---- D10/D12: Relay autoStart 即时生效；播放集合身份跟 track.setKey 而非 folder 猜测 ----
const relayHookText = readFileSync(root + "editor/hooks/useRelay.ts", "utf8");
ok(/useEffect\(\(\) => \{\s*setEnabled\(autoStart\);\s*\}, \[autoStart\]\);/.test(relayHookText), "D10: changing relay autoStart toggles the running relay immediately instead of only seeding useState");
const appIdentityText = readFileSync(root + "app/App.tsx", "utf8");
ok(/setKey:\s*setKey\(set\)/.test(appIdentityText) && appIdentityText.includes("mediaSnap.track?.setKey") && !appIdentityText.includes("playKeyRef"), "D12: playing-set identity resolves the library set from track.setKey instead of guessing by folder");
// ---- E10/E11: timing marker 排序缓存 + id 隐藏；时间轴滚轮不再空吞 ----
const mkMarker = (id, time, uninherited, sv, kiai) => ({ id, time, uninherited, bpm: 120, sv, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100, kiai });
const sameTimeMarks = [mkMarker("g1", 1000, false, 1, true), mkMarker("g2", 1000, false, 2, true), mkMarker("r1", 500, true, 1, false)];
const hiddenIds = timingLib.hiddenSpeedMarkerIds(sameTimeMarks);
ok(hiddenIds.has("g1") && !hiddenIds.has("g2") && hiddenIds.size === 1, "E10: kiai-only SV marker hidden by id; another SV marker at the same timestamp is not hidden");
ok(timingLib.sortedPoints(sameTimeMarks) === timingLib.sortedPoints(sameTimeMarks) && timingLib.sortedPoints(sameTimeMarks)[0].id === "r1", "E10: timing marker ordering reuses the per-array cached sorted list");
const layersSrc = readFileSync(root + "editor/features/playfieldLayers.ts", "utf8");
ok(layersSrc.includes("hiddenSpeedMarkerIds(timingPoints)") && !layersSrc.includes("[...timingPoints].sort("), "E10: drawTimingMarkers uses the cached order and id-based hidden set");
const bottomTimelineSrc = readFileSync(root + "editor/features/BottomTimeline.tsx", "utf8");
ok(/if \(event\.altKey \|\| event\.deltaY === 0\) return;[\s\S]{0,80}?event\.preventDefault\(\);/.test(bottomTimelineSrc) && !bottomTimelineSrc.includes("event.preventDefault();\n      if (event.altKey) return;"), "E11: timeline wheel ignores Alt/zero deltas without swallowing the event");
ok(f4f5Shell.includes("const [timelineSensitivity, setTimelineSensitivity] = useState(1)") && f4f5Shell.includes("sensitivity={timelineSensitivity}") && f4f5Shell.includes("onSensitivity={setTimelineSensitivity}") && !f4f5Shell.includes("onSensitivity={noop}"), "E11: EditorShell keeps timeline sensitivity state instead of a constant + noop");
// ---- E5: 音符拖拽/拉伸/放置长条也捕获指针，失焦清理 grab/hold ----
const maniaE5Src = readFileSync(root + "editor/features/ManiaEditor.tsx", "utf8");
ok(maniaE5Src.includes("gestureCapturedRef") && /if \(boxDragRef\.current \|\| holdDragRef\.current \|\| grabDragRef\.current\) \{[\s\S]{0,260}?setPointerCapture/.test(maniaE5Src) && maniaE5Src.includes("if (!gestureCapturedRef.current) {"), "E5: mouse pointer capture covers note move/resize/hold-drag and leave only clears gestures that are not captured");
const contextMenuBlock = maniaE5Src.slice(maniaE5Src.indexOf("const handleContextMenu"), maniaE5Src.indexOf("const meanPointerY"));
const blurCaptureBlock = maniaE5Src.slice(maniaE5Src.indexOf("const onWindowBlur = () => {"), maniaE5Src.indexOf("window.addEventListener(\"dragend\", cancelClipDrag)"));
const lostCaptureBlock = maniaE5Src.slice(maniaE5Src.indexOf("onLostPointerCapture={(event) => {"), maniaE5Src.indexOf("onPointerLeave={handlePointerLeave}"));
const canvasBlurBlock = maniaE5Src.slice(maniaE5Src.indexOf("delete event.currentTarget.dataset.pointerFocus"), maniaE5Src.indexOf("onPointerDown={handlePointerDown}"));
ok(contextMenuBlock.includes("gestureCapturedRef.current = false;") && contextMenuBlock.includes("boxCapturedRef.current = false;")
  && blurCaptureBlock.includes("gestureCapturedRef.current = false;") && blurCaptureBlock.includes("boxCapturedRef.current = false;")
  && lostCaptureBlock.includes("gestureCapturedRef.current = false;") && lostCaptureBlock.includes("boxCapturedRef.current = false;")
  && canvasBlurBlock.includes("gestureCapturedRef.current = false;") && canvasBlurBlock.includes("boxCapturedRef.current = false;"),
  "ui-review: context-menu cancel, window/canvas blur and lost pointer capture all reset gestureCapturedRef/boxCapturedRef");
const e5KeysSrc = readFileSync(root + "editor/features/useEditorKeys.ts", "utf8");
ok(/const onBlur = \(\) => \{[\s\S]{0,320}?dragRef\.current = null;[\s\S]{0,160}?moveDragRef\.current = null;/.test(e5KeysSrc), "E5: window blur clears hold-drag/grab-drag refs as well as box selection");
// ---- F10: 底部时间轴波形按 bucketMs/durationMs 与 graphDuration 对齐 ----
const wfShort = { peaks: new Float32Array(10), bucketMs: 6000, durationMs: 60000 };
ok(typeof waveformMod.waveformBucketAt === "function"
  && waveformMod.waveformBucketAt(0, 100, 120000, wfShort) === 0
  && waveformMod.waveformBucketAt(25, 100, 120000, wfShort) === 5
  && waveformMod.waveformBucketAt(49, 100, 120000, wfShort) === 9
  && waveformMod.waveformBucketAt(50, 100, 120000, wfShort) === -1
  && waveformMod.waveformBucketAt(99, 100, 120000, wfShort) === -1
  && waveformMod.waveformBucketAt(99, 100, 60000, wfShort) === 9
  && waveformMod.waveformBucketAt(50, 100, 120000, { peaks: wfShort.peaks, bucketMs: 6000 }) === -1,
  "F10: bottom timeline waveform buckets follow bucketMs/durationMs over graphDuration and stop at the audio end");
const bottomTimelineF10 = readFileSync(root + "editor/features/BottomTimeline.tsx", "utf8");
ok(bottomTimelineF10.includes("waveformBucketAt(x, width, timelineDurationMs, waveform)") && bottomTimelineF10.includes("paintWaveBands(layerCtx, width, wave, zoom, middleY, total * timeScale)") && bottomTimelineF10.includes("timeScale = 1") && bottomTimelineF10.includes("prior.timeScale !== timeScale"), "F10: BottomTimeline paints waveforms aligned to graphDuration and rescales the chart timeline by timeScale");
ok(waveformMod.waveformBucketAt(49, 100, 30000 * 2, wfShort) === 4 && waveformMod.waveformBucketAt(99, 100, 30000 * 2, wfShort) === 9
  && waveformMod.waveformBucketAt(50, 100, 120000 * 0.5, wfShort) === 5 && waveformMod.waveformBucketAt(99, 100, 120000 * 0.5, wfShort) === 9,
  "F10: Rate≠1 rescales the chart timeline by timeScale so waveform buckets align with audio time");
const bottomTimelineCall = f4f5Shell.slice(f4f5Shell.indexOf("<BottomTimeline"), f4f5Shell.indexOf("/>", f4f5Shell.indexOf("<BottomTimeline")));
ok(bottomTimelineCall.includes("duration={graphDuration}") && bottomTimelineCall.includes("timeScale={timeScale}"), "F10: EditorShell passes the current Rate timeScale alongside graphDuration to BottomTimeline");
// ---- F9: enterEditor/exitEditor 注释与实际一致；未用的 requestFocus/releaseFocus 移除 ----
const mediaSvcSrc = readFileSync(root + "media/MediaService.ts", "utf8");
const sceneSrc = readFileSync(root + "media/scenes.ts", "utf8");
ok(!mediaSvcSrc.includes("requestFocus") && !mediaSvcSrc.includes("releaseFocus"), "F9: unused requestFocus/releaseFocus focus-override API is removed");
ok(mediaSvcSrc.includes("退出编辑器回曲库：只把 owner 交回 library") && !mediaSvcSrc.includes("从预览点起播") && sceneSrc.includes("不自动起播预览"), "F9: enterEditor/exitEditor docs match the pure handoff behaviour");
// ---- G6/G7/G11: Debug 事件 id、cachedRatings 语义、设置页页面级 busy ----
const devDiagSrc = readFileSync(root + "app/devDiagnostics.ts", "utf8");
const debugSectionSrc = readFileSync(root + "main/settings/DebugSection.tsx", "utf8");
ok(devDiagSrc.includes("id: number") && devDiagSrc.includes("nextEventId") && debugSectionSrc.includes("key={id}") && !debugSectionSrc.includes("key={at + (events.length - index)}"), "G6: debug event rows are keyed by a monotonic id instead of list position (no remount when the log shifts)");
const ratingsHookSource = readFileSync(root + "editor/useSetRatings.ts", "utf8");
ok(/setRatings\(\{\}\);[\s\S]{0,200}?stats\.cachedRatings = 0;/.test(ratingsHookSource) && ratingsHookSource.includes("stats.cachedRatings = Object.keys(result).length") && ratingsHookSource.includes("stats.cachedRatings = 0;"), "G7: cachedRatings resets per set change and reflects the number of currently cached ratings");
ok(settingsPageSrc.includes("const [pageBusy, setPageBusy] = useState(false)") && settingsPageSrc.includes("onBusyChange={setPageBusy}") && settingsPageSrc.includes("aria-busy={pageBusy}") && settingsPageSrc.includes("disabled={pageBusy}") && settingsPageSrc.includes("if (pageBusy) return;"), "G11: settings operations lift busy to the page (aria-busy, back/tab/navigation guards)");
const generalBusySrc = readFileSync(root + "main/settings/GeneralSection.tsx", "utf8");
ok(generalBusySrc.includes("onBusyChange") && generalBusySrc.includes("backupBusy || storageBusy || busy") && /onBusyChange\?\.\(busyAny\)/.test(generalBusySrc), "G11: GeneralSection reports combined backup/storage/background busy state to the page");
// ---- B6/B8/B9: Rust 主线程同步 IO 后台化 ----
const rustMainSrc = readFileSync(root + "src-tauri/src/main.rs", "utf8");
ok(["ciel_load_library", "ciel_store_save", "ciel_store_relocate", "ciel_detect_bpm", "ciel_load_chart", "ciel_open_chart_text", "ciel_store_load"].every((name) => new RegExp("async fn " + name + "\\b").test(rustMainSrc)) && (rustMainSrc.match(/spawn_blocking\(/g) || []).length >= 7, "B6/B8/B9: heavy library/chart/store/bpm commands are async and run in spawn_blocking instead of the Tauri main thread");
rmSync(dir, { recursive: true, force: true });
if (fail) { console.error("check:audit " + pass + " passed, " + fail + " failed"); process.exit(1); }
console.log("check:audit " + pass + " passed, 0 failed");
