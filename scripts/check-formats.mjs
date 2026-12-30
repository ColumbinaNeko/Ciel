import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const esbuild = require("esbuild");
const dir = mkdtempSync(join(tmpdir(), "ciel-format-check-"));
const entry = (rel) => new URL("../" + rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
esbuild.buildSync({
  entryPoints: [entry("shared/convert.ts"), entry("editor/osu.ts"), entry("main/library/import.ts"), entry("editor/lib/osuChartTiming.ts"), entry("editor/osuEdit.ts"), entry("editor/lib/timingEdit.ts")],
  bundle: true, format: "esm", platform: "node", outdir: dir, entryNames: "[name]", logLevel: "silent",
});
const m = await import(pathToFileURL(join(dir, "convert.js")).href);
const ed = await import(pathToFileURL(join(dir, "osu.js")).href);
const im = await import(pathToFileURL(join(dir, "import.js")).href);
const ot = await import(pathToFileURL(join(dir, "osuChartTiming.js")).href);
const oe = await import(pathToFileURL(join(dir, "osuEdit.js")).href);
const te = await import(pathToFileURL(join(dir, "timingEdit.js")).href);
let pass = 0, fail = 0; const ok = (c, name) => { if (c) pass++; else { fail++; console.error("FAIL", name); } };
const src = ["osu file format v14","","[General]","AudioFilename: a.mp3", "Mode: 3","","[Metadata]","Title:Test Song","Artist:Test Artist","Creator:Mapper","Version:Hard","","[Difficulty]","CircleSize:4","OverallDifficulty:8","HPDrainRate:8","","[TimingPoints]","0,500,4,1,0,100,1,0","","[HitObjects]","64,192,1000,1,0,0:0:0:0:","448,192,1000,1,0,0:0:0:0:","192,192,1500,128,0,2500:0:0:0:0:","320,192,3000,1,0,0:0:0:0:"].join("\n");
const chart = m.parseOsuChart(src);
ok(chart.title === "Test Song" && chart.keys === 4 && chart.bpm === 120 && chart.notes.length === 4, "parse metadata/notes");
ok(chart.notes[0].column === 0 && chart.notes[1].column === 3 && chart.notes[2].end === 2500, "parse columns and LN");
const sm = m.chartToSm(chart); ok(sm.includes("#BPMS:0=120;") && sm.includes("#TITLE:Test Song;") && /[23]/.test(sm), "sm header and holds");
ok(sm.split("\n").filter((l) => /^[0-9]+$/.test(l.trim()) && l.trim().length === 4).length >= 12, "sm rows 4 columns");
const qua = m.parseQuaChart(m.chartToQua(chart)); ok(qua.keys === 4 && qua.title === "Test Song" && qua.notes.length === 4, "qua metadata/objects");
ok(qua.notes.some((h) => h.column === 3 && h.start === 1000) && qua.notes.some((h) => h.end === 2500), "qua lane and LN");
ok(Math.abs(qua.bpm - 120) < 0.01, "qua timing");
const mcRaw = JSON.parse(m.chartToMalody(chart)); ok(mcRaw.meta.song.title === "Test Song" && mcRaw.note.length === 5 && mcRaw.time[0].bpm === 120, "malody meta/notes");
ok(mcRaw.note.some((n) => n.endbeat && n.column === 1) && mcRaw.note.some((n) => n.column === 3) && mcRaw.note[0].type === 1, "malody LN and column");
const back = m.parseOsuChart(m.chartToOsuText(chart)); ok(back.title === "Test Song" && back.keys === 4 && back.notes.length === 4, "osu text roundtrip");
ok(back.notes.some((n) => n.column === 1 && n.end === 2500) && back.notes.some((n) => n.column === 3), "osu roundtrip LN/column");
const other = { ...chart, title: "Second", notes: [{ column: 0, start: 100 }, { column: 2, start: 500, end: 900 }] };
const merged = m.concatCharts([chart, other], 1500);
ok(merged.notes.length === 6 && merged.title === "Test Song + Second" && merged.version === "Marathon", "marathon concat meta");
ok(merged.notes.some((n) => n.start === 3000 + 1500 + 100) && merged.notes.some((n) => n.end === 3000 + 1500 + 900), "marathon offset shift");
const seven = { ...chart, title: "Seven", keys: 7, notes: [{ column: 6, start: 100 }, { column: 3, start: 500 }] };
const mixed = m.concatCharts([chart, seven], 1500);
ok(mixed.keys === 7 && mixed.notes.every((n) => n.column >= 0 && n.column <= 6), "marathon widens to the max key count and keeps every column in range");
const sevenNotes = mixed.notes.filter((n) => n.start > 3000);
ok(sevenNotes.some((n) => n.start === 3000 + 1500 + 100 && n.column === 6) && sevenNotes.every((n) => n.column < 7), "later 7K segment keeps its right lane in a 4K->7K marathon");
const backMixed = m.parseOsuChart(m.chartToOsuText(mixed));
ok(backMixed.keys === 7 && backMixed.notes.length === mixed.notes.length && backMixed.notes.every((n) => n.column >= 0 && n.column < 7), "cross-key marathon serializes to legal osu columns");
const rawMixed = m.chartToOsuText(mixed);
ok(rawMixed.split("\n").filter((l) => l.includes(",192,")).every((l) => { const x = Number(l.split(",")[0]); return x >= 0 && x <= 511; }), "cross-key marathon x stays within 0..511");
const quaBack = m.parseQuaChart(m.chartToQua(chart)); ok(quaBack.keys === 4 && quaBack.notes.length === 4 && quaBack.title === "Test Song", "qua roundtrip");
ok(quaBack.notes.some((n) => n.end === 2500 && n.column === 1), "qua roundtrip LN");
const mcBack = m.parseMalodyChart(m.chartToMalody(chart)); ok(mcBack.notes.length === 4 && mcBack.title === "Test Song", "malody roundtrip");
const smBack = m.parseSmChart(sm); ok(smBack.notes.length === 4 && smBack.keys === 4 && smBack.title === "Test Song" && Math.abs(smBack.bpm - 120) < 0.01, "sm roundtrip");
ok(smBack.notes.some((n) => n.column === 1 && n.end !== undefined && Math.abs(n.end - 2500) < 1), "sm roundtrip LN");
const chart7 = { ...chart, version: "Insane", keys: 7, notes: chart.notes.map((n) => ({ ...n, column: Math.min(6, n.column + 2) })) };
const sm2 = m.chartToSmSet([chart, chart7]);
ok((sm2.match(/#NOTES:/g) || []).length === 2, "sm set has two difficulty blocks");
ok(sm2.includes("     Easy:") && sm2.includes("     Hard:") && sm2.includes("kb7-single:"), "sm set has valid difficulty classes and style");
const smSetBack = m.parseSmCharts(sm2);
ok(smSetBack.length === 2 && smSetBack[0].notes.length === 4 && smSetBack[1].notes.length === 4 && smSetBack[1].keys === 7, "sm set parse keeps notes and key counts");
ok(smSetBack[0].version === "Hard" && smSetBack[1].version === "Insane", "sm set keeps difficulty names");
ok(smSetBack[1].notes.some((n) => n.column === 3 && n.end !== undefined && Math.abs(n.end - 2500) < 1) && smSetBack[1].notes.some((n) => n.column === 5), "sm set second difficulty columns and LN");
// SM offset / SV / 负时间音符（goal 3）
const shifted = m.parseOsuChart(src.replace("0,500,4,1,0,100,1,0", "506,500,4,1,0,100,1,0"));
ok(shifted.offset === 506, "osu first red becomes SM offset");
const smOff = m.chartToSm(shifted);
ok(smOff.includes("#OFFSET:-0.506;"), "sm writes first red as #OFFSET");
const smOffBack = m.parseSmChart(smOff);
ok(smOffBack.notes.length === 4 && smOffBack.notes.some((n) => n.column === 0 && Math.abs(n.start - 1000) < 30), "sm offset roundtrip keeps note time");
const svChart = m.parseOsuChart(src.replace("0,500,4,1,0,100,1,0", "0,500,4,1,0,100,1,0\n600,-50,4,1,0,100,0,0"));
const smSv = m.chartToSm(svChart);
ok(/^#SCROLLS:.*=2;/m.test(smSv), "sm exports SV as #SCROLLS");
ok(m.parseSmChart(smSv).svs?.[0]?.sv === 2, "sm parses SCROLLS back to SV");
const neg = m.chartToSm({ ...chart, offset: -500, notes: [{ column: 0, start: -500 }, { column: 3, start: 1000 }] });
ok(neg.includes("#OFFSET:0.5;"), "sm shifts offset for negative-time notes");
ok(m.parseSmChart(neg).notes.length === 2 && m.parseSmChart(neg).notes.some((n) => n.start === -500), "sm keeps negative-time notes");
// ---- 跨实现 fixture 契约：editor/osu.parseOsu、shared/convert.parseOsuChart、main/library/import.parseOsuFile 读同一份 7K 谱面 ----
const fixtureLines = [
  "osu file format v14", "",
  "[General]", "AudioFilename: cross.mp3", "PreviewTime: 1234", "Mode: 3", "",
  "[Metadata]", "Title:Cross Fixture", "Artist:Fixer", "Creator:Maker", "Version:Insane 7K", "BeatmapID:111", "BeatmapSetID:222", "",
  "[Difficulty]", "HPDrainRate: 6", "CircleSize: 7", "OverallDifficulty: 8.5", "",
  "[Events]", '0,0,"fixture-bg.jpg",0,0', "",
  "[TimingPoints]",
  "506,500,4,1,0,100,1,0",
  "800,-50,4,1,0,70,0,0",
  "2500,400,4,2,1,80,1,0",
  "3000,-100,4,1,0,100,0,1",
  "3100.5,-200,4,1,0,100,0,0", "",
  "[HitObjects]",
  "36,192,506,1,0,0:0:0:0:",
  "475,192,1000,128,0,2500:0:0:0:0:",
  "256,192,2500,128,0,3100:0:0:0:0:",
  "402,192,3100.5,1,0,0:0:0:0:",
  "109,192,-500,1,0,0:0:0:0:",
];
const fixture = fixtureLines.join("\n");
const edc = ed.parseOsu(fixture);
const cvc = m.parseOsuChart(fixture);
const impRes = im.parseOsuFile("fixture.osu", fixture);
ok(edc.title === "Cross Fixture" && edc.artist === "Fixer" && edc.creator === "Maker" && edc.version === "Insane 7K" && edc.keys === 7 && edc.od === 8.5 && edc.hp === 6, "cross fixture: editor parser reads metadata/difficulty");
ok(edc.audioFilename === "cross.mp3" && edc.backgroundFilename === "fixture-bg.jpg" && edc.previewTimeMs === 1234, "cross fixture: editor parser reads audio/bg/preview");
ok(cvc.title === "Cross Fixture" && cvc.artist === "Fixer" && cvc.creator === "Maker" && cvc.version === "Insane 7K" && cvc.keys === 7 && cvc.bpm === 120 && cvc.offset === 506, "cross fixture: convert parser reads metadata/first bpm/first red offset");
ok(impRes.ok && impRes.data.title === "Cross Fixture" && impRes.data.artist === "Fixer" && impRes.data.creator === "Maker", "cross fixture: import parser reads metadata");
ok(impRes.ok && impRes.data.diff.keys === 7 && impRes.data.diff.name === "Insane 7K" && impRes.data.diff.od === 8.5 && impRes.data.diff.hp === 6 && impRes.data.diff.bpm === 120 && impRes.data.diff.previewTimeMs === 1234, "cross fixture: import parser reads difficulty/preview");
ok(impRes.ok && impRes.data.audioName === "cross.mp3" && impRes.data.backgroundName === "fixture-bg.jpg" && impRes.data.diff.file === "fixture.osu", "cross fixture: import parser reads declared media names");
const normEditor = edc.notes.map((n) => ({ column: n.column, start: n.time, end: n.isHold ? n.endTime : null }));
const normConvert = cvc.notes.map((n) => ({ column: n.column, start: n.start, end: n.end ?? null }));
ok(JSON.stringify(normEditor) === JSON.stringify(normConvert), "cross fixture: editor and convert parsers agree on notes (columns, fractional/negative times, LN ends)");
ok(normEditor.length === 5 && normEditor[0].start === -500 && normEditor[0].column === 1 && normEditor[2].column === 6 && normEditor[2].end === 2500 && normEditor[4].start === 3100.5, "cross fixture: normalized note contract matches expected 7K columns/LN/negative/fractional");
ok(edc.timingPoints.length === 5 && edc.baseBpm === 120 && edc.bpmMin === 120 && edc.bpmMax === 150, "cross fixture: editor parser keeps all 5 timing rows and multi-BPM range");
const edReds = edc.timingPoints.filter((p) => p.uninherited).map((p) => ({ time: p.time, bpm: p.bpm }));
const cvReds = cvc.timings?.map((t) => ({ time: t.time, bpm: t.bpm })) ?? [];
ok(JSON.stringify(edReds) === JSON.stringify(cvReds) && edReds.length === 2, "cross fixture: editor and convert parsers agree on red-line times/BPMs");
const edSvs = edc.timingPoints.filter((p) => !p.uninherited).map((p) => ({ time: p.time, sv: p.sv }));
const cvSvs = cvc.svs ?? [];
ok(JSON.stringify(edSvs) === JSON.stringify(cvSvs) && edSvs.length === 3 && edSvs[0].sv === 2 && edSvs[2].sv === 0.5, "cross fixture: editor and convert parsers agree on green-line SV (kiai bit stays separate)");
ok(edc.timingPoints[0].rawTokens?.length === 8 && edc.timingPoints[0].effects === 0 && edc.timingPoints[3].effects === 1 && edc.timingPoints[3].kiai === true, "cross fixture: editor parser keeps raw timing tokens/effects/kiai");
const edTiming = ot.toTimingPoints(edc);
ok(edTiming.length === 5 && edTiming[0].bpm === 120 && edTiming[0].sv === 1 && edTiming[1].bpm === 120 && edTiming[1].sv === 2 && edTiming[2].bpm === 150 && edTiming[3].bpm === 150 && edTiming[4].sv === 0.5, "cross fixture: toTimingPoints propagates parent BPM and normalizes red SV to 1");
const negPreview = fixture.replace("PreviewTime: 1234", "PreviewTime: -1");
ok(ed.parseOsu(negPreview).previewTimeMs === -1, "cross fixture: editor keeps sentinel PreviewTime -1");
ok(impRes.ok && im.parseOsuFile("neg.osu", negPreview).ok && im.parseOsuFile("neg.osu", negPreview).data.diff.previewTimeMs === 0, "cross fixture: import normalizes negative preview to 0");
// ---- 非 SV 时序保真：rawTokens 不吞编辑；effects bit3 回填/写回；解析对齐 lazer 的 uninherited ----
const tpModel = ot.toTimingPoints(edc);
ok(tpModel.every((p) => p.omitFirstBarline === (((p.effects ?? 0) & 8) !== 0)), "timing model derives omitFirstBarline from effects bit3");
const serializeTiming = (points) => oe.serializeOsuText(fixture, [], 7, { timingPoints: points });
const volOut = serializeTiming(tpModel.map((p, i) => i === 0 ? { ...p, volume: 65 } : p));
ok(volOut.includes("506,500,4,1,0,65,1,0"), "editing volume regenerates the timing row instead of reusing rawTokens");
const meterOut = serializeTiming(tpModel.map((p, i) => i === 0 ? { ...p, meter: 7 } : p));
ok(meterOut.includes("506,500,7,1,0,100,1,0"), "editing meter regenerates the timing row");
const sampleOut = serializeTiming(tpModel.map((p, i) => i === 0 ? { ...p, sampleSet: 3, sampleIndex: 2 } : p));
ok(sampleOut.includes("506,500,4,3,2,100,1,0"), "editing sampleSet/sampleIndex regenerates the timing row");
ok(serializeTiming(tpModel).includes("3100.5,-200,4,1,0,100,0,0"), "unchanged timing rows keep raw tokens verbatim");
const omitFixture = fixture.replace("3000,-100,4,1,0,100,0,1", "3000,-100,4,1,0,100,0,9");
const omitModel = ot.toTimingPoints(ed.parseOsu(omitFixture));
const omitPoint = omitModel.find((p) => p.time === 3000);
ok(omitPoint && omitPoint.kiai === true && omitPoint.omitFirstBarline === true, "effects bit3 populates omitFirstBarline while keeping kiai");
const omitSame = oe.serializeOsuText(omitFixture, [], 7, { timingPoints: omitModel });
ok(omitSame.includes("3000,-100,4,1,0,100,0,9"), "unchanged kiai+omit row is preserved verbatim");
const omitOff = oe.serializeOsuText(omitFixture, [], 7, { timingPoints: omitModel.map((p) => p.time === 3000 ? { ...p, omitFirstBarline: false } : p) });
ok(omitOff.includes("3000,-100,4,1,0,100,0,1"), "toggling omitFirstBarline updates effects bit3 and keeps kiai");
const omitOn = oe.serializeOsuText(fixture, [], 7, { timingPoints: tpModel.map((p) => p.time === 3000 ? { ...p, omitFirstBarline: true } : p) });
ok(omitOn.includes("3000,-100,4,1,0,100,0,9"), "toggling omitFirstBarline on sets effects bit3 alongside kiai");
const bitSrc = fixture.replace("506,500,4,1,0,100,1,0", "506,500,4,1,0,100,1,12");
const bitModel = ot.toTimingPoints(ed.parseOsu(bitSrc));
const bitOut = oe.serializeOsuText(bitSrc, [], 7, { timingPoints: bitModel.map((p, i) => i === 0 ? { ...p, volume: 55 } : p) });
ok(bitOut.includes("506,500,4,1,0,55,1,12"), "editing volume preserves unrelated effects bits (12 -> 12)");
const flagSrc = [
  "osu file format v14", "", "[General]", "Mode: 3", "PreviewTime: -1", "", "[Metadata]", "Title: Flags", "",
  "[Difficulty]", "CircleSize: 4", "", "[TimingPoints]",
  "0,500,4,1,0,100,1,0",
  "1000,-50,4,1,0,100,0,0",
  "2000,500,4,1,0,100,0.0,0",
  "3000,500,4,1,0,100,2,0",
  "4000,500,4,1,0,100,1.0,0",
  "5000,500,4,1,0,100,1,0",
  "6000,500,4,1,0,100",
  "", "[HitObjects]", "",
].join("\n");
const flagPoints = ed.parseOsu(flagSrc).timingPoints;
ok(flagPoints.length === 7 && flagPoints.map((p) => p.uninherited).join(",") === "true,false,false,false,true,true,true", "parser: only first-char '1' is red; '0.0'/'2' green; missing column defaults red");
// ---- 新建时序点继承当前生效状态（避免插入红/绿线意外重置 Kiai/音量/采样/effects） ----
const redA = te.makeRedPoint(0, 120, { kiai: true, sampleSet: 2, sampleIndex: 3, volume: 64, omitFirstBarline: true, effects: 9 });
const greenA = te.makeGreenPoint(500, 2, { kiai: false, sampleSet: 4, sampleIndex: 1, volume: 30, effects: 0 });
const stateMid = te.activeTimingStateAt(800, [redA, greenA]);
ok(stateMid.kiai === false && stateMid.sampleSet === 4 && stateMid.sampleIndex === 1 && stateMid.volume === 30 && stateMid.effects === 0 && stateMid.omitFirstBarline === false, "active timing state at a time uses the latest point at/before it");
const stateEarly = te.activeTimingStateAt(-100, [redA, greenA]);
ok(stateEarly.kiai === false && stateEarly.sampleSet === 1 && stateEarly.sampleIndex === 0 && stateEarly.volume === 100 && stateEarly.omitFirstBarline === false, "active timing state before the first point falls back to defaults");
const legacyState = te.activeTimingStateAt(0, [{ ...redA, omitFirstBarline: undefined, effects: 9 }]);
ok(legacyState.kiai === true && legacyState.omitFirstBarline === true && legacyState.sampleSet === 2 && legacyState.volume === 64, "active timing state derives omitFirstBarline from effects when field is missing");
const newRed = te.makeRedPoint(800, 120, { meter: 4, ...stateMid });
const newGreen = te.makeGreenPoint(800, 2, stateMid);
ok(newRed.kiai === false && newRed.sampleSet === 4 && newRed.sampleIndex === 1 && newRed.volume === 30 && newGreen.volume === 30 && newGreen.kiai === false && newGreen.sampleSet === 4, "new red/green points inherit active state fields");
// ---- A3：SM 多段 BPM + STOPS 导入；A4/A9：Malody 多段 time 与 768 分度导出；A8：Quaver 多段 BPM + SV ----
const smMulti = ["#TITLE:Multi;", "#ARTIST:A;", "#CREDIT:C;", "#OFFSET:0.000;", "#BPMS:0=120,4=240;", "#STOPS:4=1.000;", "#NOTES:", "dance-single:", ":", "Hard:", "12:", "1000", "0000", "0000", "0000", ",", "1000", "0000", "0000", "0000", ",", "1000", "0000", "0000", "0000", ";",].join("\n");
const smMultiChart = m.parseSmChart(smMulti);
ok(Math.abs(smMultiChart.bpm - 120) < 1e-6 && smMultiChart.timings?.length === 2 && Math.abs(smMultiChart.timings[1].bpm - 240) < 1e-6, "sm parse keeps every BPM change");
ok(smMultiChart.timings && Math.abs(smMultiChart.timings[0].time) < 1 && Math.abs(smMultiChart.timings[1].time - 2000) < 1, "sm BPM change beat is integrated at the prior tempo");
ok(smMultiChart.notes.length === 3 && Math.abs(smMultiChart.notes[0].start) < 1 && Math.abs(smMultiChart.notes[1].start - 2000) < 1 && Math.abs(smMultiChart.notes[2].start - 4000) < 1, "sm notes after a BPM change + stop land at the integrated time");
const smMultiOsu = m.chartToOsuText(smMultiChart);
ok(/^2000,250,4,1,0,100,1,0$/m.test(smMultiOsu) && !/^4000,250,/m.test(smMultiOsu), "sm->osu writes the later 240 BPM red line at its absolute time");
const mcMulti = JSON.stringify({ meta: { version: "Hard", creator: "C", mode_ext: { column: 4 }, song: { title: "Multi", artist: "A", creator: "C" } }, time: [{ beat: [0, 0, 4], bpm: 120 }, { beat: [1, 0, 4], bpm: 240 }], note: [{ beat: [0, 0, 4], column: 0 }, { beat: [1, 0, 4], column: 1 }, { beat: [2, 0, 4], column: 2 }] });
const mcMultiChart = m.parseMalodyChart(mcMulti);
ok(mcMultiChart.timings && Math.abs(mcMultiChart.timings[1].time - 2000) < 1 && mcMultiChart.notes.map((n) => Math.round(n.start)).join(",") === "0,2000,3000", "malody parses BPM changes and places notes on the integrated timeline");
const mcExportBack = m.parseMalodyChart(m.chartToMalody(mcMultiChart));
ok(mcExportBack.notes.length === 3 && Math.abs(mcExportBack.notes[1].start - 2000) < 8 && Math.abs(mcExportBack.notes[2].start - 3000) < 8 && mcExportBack.timings?.length === 2, "malody export keeps multiple BPM segments within sub-frame precision");
const quaMultiChart = { ...chart, timings: [{ time: 0, bpm: 120 }, { time: 2000, bpm: 240 }], svs: [{ time: 1000, sv: 0.5 }, { time: 2000, sv: 2 }] };
const quaMulti = m.chartToQua(quaMultiChart);
ok(/Bpm: 240/.test(quaMulti) && /Multiplier: 0\.5/.test(quaMulti) && /StartTime: 2000/.test(quaMulti), "qua export writes every BPM change and SV");
const quaMultiBack = m.parseQuaChart(quaMulti);
ok(quaMultiBack.timings?.length === 2 && quaMultiBack.timings[1].time === 2000 && quaMultiBack.bpm === 120 && quaMultiBack.svs?.length === 2 && quaMultiBack.svs[1].sv === 2, "qua import keeps BPM changes, first-timing offset and SVs");
// ---- A15: SM 难度名读取 description，空 description 用 difficulty class + meter 消歧 ----
const smMeterDup = ["#TITLE:Meter;", "#ARTIST:A;", "#CREDIT:C;", "#BPMS:0=120;", "#NOTES:", "     dance-single:", "     :", "     Hard:", "     8:", "     0,0,0,0,0:", "1000", "0000", "0000", "0000", ";", "#NOTES:", "     dance-single:", "     :", "     Hard:", "     12:", "     0,0,0,0,0:", "1000", "0000", "0000", "0000", ";"].join("\n");
const smMeterCharts = m.parseSmCharts(smMeterDup);
ok(smMeterCharts.length === 2 && smMeterCharts[0].version === "Hard 8" && smMeterCharts[1].version === "Hard 12" && smMeterCharts[0].version !== smMeterCharts[1].version, "A15: empty SM description falls back to difficulty class + meter so same-class difficulties stay distinct");
ok(m.parseSmChart(sm).version === "Hard", "A15: SM description (difficulty name) still wins over class and meter when present");
// ---- A17: mergeImportedSets 大小写不敏感去重 ----
const mergePrev = [{ folder: "PackA", title: "T", artist: "A", creator: "C", cover: null, audio: null, updated: 1, diffs: [{ file: "Map.osu", name: "Hard", keys: 4, od: 8, hp: 8 }] }];
const mergeInc = [{ folder: "packa", title: "T", artist: "A", creator: "C", cover: null, audio: null, updated: 2, diffs: [{ file: "map.osu", name: "Hard", keys: 4, od: 8, hp: 8 }, { file: "NEW.OSU", name: "Insane", keys: 4, od: 8, hp: 8 }] }];
const mergedCase = im.mergeImportedSets(mergePrev, mergeInc, [{ folder: "packa", file: "NEW.OSU", text: "new-content" }]);
ok(mergedCase.addedSets === 0 && mergedCase.addedDiffs === 1 && mergedCase.duplicateDiffs === 1 && mergedCase.sets.length === 1 && mergedCase.sets[0].diffs.length === 2 && mergedCase.sets[0].diffs[0].file === "Map.osu" && mergedCase.sets[0].diffs[1].file === "NEW.OSU" && mergedCase.writes.length === 1 && mergedCase.writes[0].folder === "PackA" && mergedCase.writes[0].text === "new-content", "A17: mergeImportedSets matches folders and difficulty files case-insensitively");
// ---- A19: Malody 校验 mode 与键数上限 ----
let malodyModeRejected = false;
try { m.parseMalodyChart(JSON.stringify({ meta: { mode: 1, mode_ext: { column: 4 }, song: { title: "X" } }, time: [], note: [] })); } catch { malodyModeRejected = true; }
ok(malodyModeRejected, "A19: malody parser rejects non-key modes (meta.mode !== 0)");
const malodyHuge = m.parseMalodyChart(JSON.stringify({ meta: { mode: 0, mode_ext: { column: 999 }, version: "X", song: { title: "X" } }, time: [{ beat: [0, 0, 4], bpm: 120 }], note: [{ beat: [0, 0, 4], column: 500 }] }));
ok(malodyHuge.keys === 18 && malodyHuge.notes.every((n) => n.column >= 0 && n.column <= 17), "A19: malody column count is capped at 18 keys and note columns stay in range");
ok(m.parseMalodyChart(mcMulti).notes.length === 3, "A19: legacy malody files without meta.mode still parse");
rmSync(dir, { recursive: true, force: true });
console.log(`check:formats ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
