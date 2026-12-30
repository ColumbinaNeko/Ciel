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
esbuild.buildSync({ entryPoints: [root + "editor/lib/designReaders.ts", root + "editor/lib/editorClock.ts", root + "editor/lib/seekVisualClock.ts", root + "editor/useSetRatings.ts", root + "media/waveform.ts", root + "editor/lib/avcOrder.ts", root + "editor/storyboard/script.ts", root + "editor/lib/chartVideo.ts", root + "editor/lib/bookmarks.ts", root + "editor/lib/timelineKeys.ts", root + "editor/difficultyRail.ts", root + "editor/osuEdit.ts", root + "editor/osu.ts", root + "shared/backup.ts", root + "shared/chartFile.ts", root + "main/library/import.ts", root + "editor/lib/saveEditedSet.ts", root + "shared/convert.ts", root + "editor/lib/rateId.ts", root + "editor/versionStore.ts", root + "app/capabilities.ts", root + "app/setIdentity.ts", root + "app/libraryRoot.ts", root + "app/recentActivity.ts", root + "app/storage.ts", root + "app/projectRepository.ts", root + "editor/lib/documentHistory.ts", root + "editor/lib/documentCollect.ts", root + "editor/editStore.ts", root + "editor/lib/keyMapping.ts", root + "editor/lib/chartExport.ts", root + "shared/settingsSchema.ts", root + "app/libraryKeybinds.ts", root + "app/libraryCommands.ts", root + "app/storageLayout.ts", root + "editor/lib/sv.ts", root + "editor/lib/snapState.ts", root + "editor/lib/snapPresets.ts", root + "editor/lib/referenceSnapshot.ts", root + "editor/lib/referenceDifficulty.ts", root + "editor/lib/projectSnapshot.ts", root + "editor/lib/editorKeybinds.ts", root + "shared/keyboardScope.ts"], bundle: true, format: "esm", platform: "node", outdir: dir, entryNames: "[name]", logLevel: "silent" });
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
let pass = 0, fail = 0; const ok = (c, name) => { if (c) pass++; else { fail++; console.error("FAIL", name); } };
esbuild.buildSync({ entryPoints: [root + "app/releaseCheck.ts"], format: "esm", outdir: dir });
const { newerRelease } = await import(pathToFileURL(join(dir, "releaseCheck.js")).href);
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
ok(!rateUiSource.includes("media.setPlaybackRate(open ? rate : 1)") && !rateUiSource.includes("updateCielSettings({ keepPitchWhenSlowed: checked })") && rateUiSource.includes("onPreviewChange?.({ rate, keepPitch })") && rateUiSource.includes("useState(true)") && rateUiSource.includes("ratePreviewActive") && rateUiSource.includes("disabled={ratePreviewActive}") && rateUiSource.includes("playbackRate={ppRateAtOpen ??") && rateUiSource.includes("media.setPlaybackRate(ratePreview.rate)") && rateUiSource.includes("media.setPreservesPitch(ratePreview.keepPitch)") && rateUiSource.includes("media.setPreservesPitch(true)") && rateUiSource.includes("disabled={disabled}"), "rate preview is handed to EditorShell, bottom speed is disabled/preserved during preview, restored on close, and always preserves pitch");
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
class MemStorage {
  store = new Map();
  failValue = null;
  get length() { return this.store.size; }
  key(i) { return [...this.store.keys()][i] ?? null; }
  getItem(k) { return this.store.has(k) ? this.store.get(k) : null; }
  setItem(k, v) { if (this.failValue !== null && String(v).includes(this.failValue)) throw new Error("quota"); this.store.set(k, String(v)); }
  removeItem(k) { this.store.delete(k); }
  clear() { this.store.clear(); }
}
globalThis.localStorage = new MemStorage();
const backupFile = async (data) => { const zip = new JSZip(); zip.file("ciel-backup.json", JSON.stringify({ app: "ciel", version: 1, exportedAt: 1, data })); const buf = await zip.generateAsync({ type: "arraybuffer" }); return { arrayBuffer: async () => buf }; };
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
saved = []; let r3 = await sv.saveEditedSet(mkInput({}), { loadChart: async (_f, file) => { if (file === "a.osu") throw new Error("read fail"); return "x"; }, storeLocalChart: async () => { saved.push(1); } });
ok(!r3.ok && r3.failedFiles.includes("a.osu") && saved.length === 0, "sibling read failure aborts save plan without writing anything");
saved = []; let r4 = await sv.saveEditedSet(mkInput({}), { loadChart: async (_f, file) => "orig-" + file, storeLocalChart: async (_fo, file) => { if (file === "a.osu") throw new Error("quota"); saved.push(file); } });
ok(!r4.ok && r4.failedFiles.includes("a.osu") && saved[0] === "b.osu", "write failure reports failed file after staging active first");
saved = []; let r5 = await sv.saveEditedSet(mkInput({ editedTexts: { "a.osu": "EDITED-A" } }), { loadChart: async () => { throw new Error("should not load edited sibling"); }, storeLocalChart: async (_f, file, text) => { saved.push({ file, text }); } });
ok(r5.ok && saved.some((w) => w.file === "a.osu" && w.text === "EDITED-A"), "save plan writes edited text for other dirty difficulties instead of loading original");
const osuText = (version, audio) => ["osu file format v14", "", "[General]", "AudioFilename: " + audio, "Mode: 3", "", "[Metadata]", "Title:Imp Song", "Artist:Imp Artist", "Creator:M", "Version:" + version, "", "[Difficulty]", "CircleSize:4", "", "[TimingPoints]", "0,500,4,1,0,100,1,0", "", "[HitObjects]", "64,192,1000,1,0,0:0:0:0:"].join("\n");
const impFiles = [{ name: "map.osu", text: osuText("Hard", "a.mp3") }, { name: "map.osu", text: osuText("Insane", "a.mp3") }];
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
localStorage.setItem("ciel.a", "old-a"); localStorage.setItem("ciel.b", "old-b");
localStorage.failValue = "new-b";
let threw = false; try { await bk.restoreBackup(backupFile({ "ciel.a": "new-a", "ciel.b": "new-b" })); } catch { threw = true; }
ok(threw && localStorage.getItem("ciel.a") === "old-a" && localStorage.getItem("ciel.b") === "old-b", "backup restore rolls back previous keys on write failure");
localStorage.failValue = null;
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
ok(appSaveText.includes("await commitLocalProjects(next, writes)") && !appSaveText.includes("ok = saveLocalProjects(next);") && !appSaveText.includes("saveRecentEdits(updated);") && appSaveText.includes("saveRecentEdits(updatedEdits);") && shellSaveText.includes("await onSaveSet(result.set, result.activeFile, result.writes, await openingBase.current?.pending ?? null)"), "explicit save awaits durable commit before exit and recent-edit side effects are outside React updaters");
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
ok(idAppSrc.includes("resolveWriteBackTarget(activeSet") && idAppSrc.includes("tagLibrarySets(batch, libraryId)") && idAppSrc.includes("tagLocalSets(loadLocalProjects())") && !idAppSrc.includes("remoteSetsRef.current.find((item) => item.folder === activeSet.folder)") && idAppSrc.includes('source: { kind: "local" }'), "App verifies write-back target by identity, tags scanned/local sets, and stores local copies as local");
ok(idAppSrc.includes("favs.has(key)") && idAppSrc.includes("toggleFavorite(key)") && idAppSrc.includes("migrateLegacyKeys") && idAppSrc.includes("folder={picker.key}") && idAppSrc.includes("setByKey.get(f)") && !idAppSrc.includes("favs.has(s.folder)") && !idAppSrc.includes("favs.has(x.folder)"), "favorites, picker, playlists and legacy migration use scoped identity keys in App");
ok(idAppSrc.includes("setByKey.get(selected.key)") && idAppSrc.includes("key: targetKey") && idAppSrc.includes("key: localKey") && idAppSrc.includes("source: source.source"), "selection and post-save state are keyed by set identity");
ok(idShellSrc.includes('"project::" + setKey(suite)') && !idShellSrc.includes('"project::" + suite.folder') && idShellSrc.includes('ratings[setKey(suite) + "::" + item.file]') && !idShellSrc.includes("ratings[suite.folder") && idShellSrc.includes('loadChartFor(suiteSourceKind === "library"') && idShellSrc.includes("STORAGE_PREFIXES.rateDiffs + setKey(songSet)"), "editor reads charts by fixed source, keys versions/ratings/Rate drafts by identity");
ok(idRatingSrc.includes("loadChartFor(source") && idRatingSrc.includes("const scope = suite ? setKey(suite)") && idRatingSrc.includes('scope + "::" + d.file') && !idRatingSrc.includes('folder + "::" + d.file'), "set ratings cache and chart reads are scoped by set identity and source");
ok(idSaveSrc.includes("loadChartFor(input.suite?.source") && !idSaveSrc.includes("io?.loadChart ?? loadChart)"), "save plan reads sibling charts by the opened source instead of local-first loading");
ok(idQuerySrc.includes("liked.has(setKey(song))") && !idQuerySrc.includes("liked.has(song.folder)"), "liked-only query matches scoped identity keys, so same-name sets stay separate");
// 复审补丁：旧记录迁移时序、fallback 来源、参考星级 scope、旧 Rate/书签歧义、映射面板来源读取与最近编辑。
ok(idAppSrc.includes('if (scan !== "ok" || sets.length === 0) return;') && idAppSrc.includes('}, [scan, sets, favs, playlists]);') && idAppSrc.includes("legacyRateDraftsAllowed={!activeSet || sets.filter((s) => s.folder === activeSet.folder).length <= 1}") && idAppSrc.includes("rememberEdit(recentEditsRef.current, targetKey)") && idAppSrc.includes("rememberEdit(recentEditsRef.current, localKey)"), "legacy favorites/playlists wait for a completed library scan; legacy Rate/bookmark fallback is disabled on same-name ambiguity; recent edits use identity keys");
ok(idShellSrc.includes('import { hashLibraryRoot, setKey, tagLibrarySets } from "../app/setIdentity"') && idShellSrc.includes("tagLibrarySets(list, libraryId)") && idShellSrc.includes("const legacyRateDiffsKey = songSet && legacyRateDraftsAllowed ?") && idShellSrc.includes("useEditorBookmarks(suite, currentDiff, (n) => t(\"shell.defaultBookmark\", { n }), bookmarkIO, legacyRateDraftsAllowed, loadedText)"), "EditorShell fallback library sets carry a library source and legacy Rate drafts/bookmarks are read only when unambiguous");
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
ok(p04Shell.includes("|| createdDiffs.length > 0") && p04Shell.includes("!savedIds.has(c.id)") && p04Shell.includes("shell.exitBodyRateLibrary") && p04Shell.includes("shell.exitBodyRateLocal") && p04Shell.includes("d.name === c.name && (d.rate ?? 1) === c.rate"), "creating a Rate marks the document dirty; saved drafts are cleared only after a successful save and already-saved drafts are filtered out; exit dialog names the destination");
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
ok(projActionsSrc.includes("const parsed = parseOsuFile(entry.name, rawText);") && projActionsSrc.includes("text: rawText") && projActionsSrc.includes("entry = byPath.get(rel) ?? uniqueByBase(baseNameOf(clean));") && projActionsSrc.includes("return hit && hit.count === 1 ? hit.entry : undefined;") && !projActionsSrc.includes("parseOsuChart(rawText)"), "zip import keeps native .osu text verbatim with mania-only validation and resolves assets by relative path before a unique base-name fallback");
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
ok(saveExitBlock.includes("shell.saveCurrentUnavailable") && saveExitBlock.includes("clearRecovery(versionStoreKey ?? undefined)") && saveExitBlock.indexOf("shell.saveCurrentUnavailable") < saveExitBlock.indexOf("clearRecovery(versionStoreKey ?? undefined)"), "an unavailable current difficulty explains itself, returns before clearing recovery, and never claims a save");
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
globalThis.localStorage = oldStorage;
globalThis.window = fakeDesktopWindow;
for (const reason of ["store-pointer", "store-unavailable", "store-migration", "store-format", "store-backup"]) {
  const commands = [];
  globalThis.__TAURI_INTERNALS__ = { invoke: async cmd => { commands.push(cmd); throw reason + ":X:/example"; } };
  const failure = await freshStore(reason).then(() => null, e => e.message);
  ok(failure === reason + ":X:/example" && commands.join() === "ciel_store_load", reason + " stops desktop boot before first-run import");
}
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
ok(clockHookSrc.includes("playingNow ? liveRate * 1000 : 0") && clockHookSrc.includes("visualRef.current.land(now)") && clockHookSrc.includes("visualRef.current.land(performance.now())"), "useEditorClock feeds the playback rate to the visual clock and reports landing");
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
  const first = waveformMod.decodeWaveform("slow");
  await new Promise(resolve => setTimeout(resolve, 1));
  const jobs = await Promise.all([first, ...Array.from({length:11}, (_,i) => waveformMod.decodeWaveform("switch"+i))]);
  ok(peak === 1 && !concurrent && jobs.filter(Boolean).length === 1 && jobs.at(-1), "rapid switches serialize decoding and discard obsolete results");
  waveformMod.releaseWaveform();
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
ok(waveformSrc.includes("MAX_CACHE_ENTRIES = 1") && waveformSrc.includes("cache.delete(oldest)") && waveformSrc.includes("cache.delete(key)"), "waveform PCM cache is bounded to the most recent audio");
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
rmSync(dir, { recursive: true, force: true });
if (fail) { console.error("check:audit " + pass + " passed, " + fail + " failed"); process.exit(1); }
console.log("check:audit " + pass + " passed, 0 failed");
