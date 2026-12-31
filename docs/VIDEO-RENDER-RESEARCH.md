# Ciel 离线渲染谱面视频（新功能）调研笔记

> 性质：**新功能**（非 bug 修复）。基线：2026-12-31，只读源码静态调研（未启动桌面实例、未运行编码、未改源码）。涉及路径均相对 `Ciel/`。

## 0. 结论摘要
- 可行，且不必依赖录屏：用 **OffscreenCanvas 2D 逐帧绘制 → `mediabunny` 1.66.8（CanvasSource + AudioBufferSource）→ WebCodecs 编码 → MP4 封装**。mediabunny 已在项目内使用（`editor/lib/aviPreview.worker.ts`），Worker 路径已被证明可用。
- 核心难点不在编码，而在 **从 `ManiaEditor.tsx` 的 `paintFrame` 抽出一套「无编辑器态、可喂 t」的纯绘制函数**：当前 `paintFrame`（1335–2141）读 `latestRef.current`、`skinColumnsRef`、`shownClock()`、`easedZoomRef` 等十几个实时 ref，与交互状态强耦合，但**真正与编辑器交互绑定的只有少数几块（选中/拖拽/光标/闪轨/FPS/KIAI 文字/波形叠加）**，剔除后剩余都是可复制的画法。
- 建议首版范围：1080p/60fps、H.264、原音频混入、支持静态背景图/皮肤/故事板（主线程预加载后进 worker）、不含 hitsound、不含 Rate 变调、背景视频二期。预计 **8–13 人日**。

## 1. 现有画布渲染的耦合程度与可复用纯函数

### 1.1 入口与耦合点（`editor/features/ManiaEditor.tsx`）
- `paintFrame`（L1335–2141）是唯一整帧绘制入口，依赖：`boxRef`（画布尺寸/dpr）、`latestRef.current`（notes/timingPoints/view/keyCount/skin/timeScale/getCurrentTime/upscroll/hitPosition/svPreview/playfieldScale/snapColours/…）、`skinColumnsRef`/`skinStageArtRef`、`shownClock()`（帧时钟）、`easedZoomRef`/`easedSpeedRef`/`warpMixRef`/`driftRef`（缓动动画态）、`orderedNotesRef`（排序缓存）、`markedIdsRef`/`grabDragRef`/`holdDragRef`/`swapOfferRef`/`boxDragRef`（交互态）、`backdropImgRef`（背景图+淡入计时）、`wavePeaksRef`、`fpsMeterRef`。
- 编辑器态/与成片无关、抽取时**删掉**的块：`markedIdsRef` 选中框（L1780–1806）、交换蓝/红描边（L1808–1833）、尾把手 `drawTailHandle`（L1985–1987、L1932–1936）、拉伸标签（L1991–1998）、拖拽预演 `dropDraftRef`/`placeDrag`/`boxDragRef`（L2023–2081）、`live.laneFlash` 轨道闪光（L1576–1590）、`wavePeaksRef` 波形叠加（L1592–1634）、FPS 水印（L2109–2127）、KIAI 的 `performance.now()` 相位闪烁（L2091–2107，可改为确定性 sin(t) 或整块去掉）、`designVisible` 早退（L1409）、`live.readOnly` 判断。
- 与编辑器运行态耦合、离线要替换为固定值的：`shownClock()`→固定 t；`advanceMotion` 的全部缓动（L1056–1145）→ 直接给 `easedZoom=playfieldScale`、`easedSpeed=view.scrollSpeed`、`warpMix = svPreview?1:0`、`drift=0`、`sideInset=0`；背景淡入 `backdropBornAtRef`（L1453–1460）→ 固定 1；`designVisible`/`transparentBackground`/`backgroundStage` 双栏逻辑 → 离线只走单画布 `stage=undefined` 分支；`playbackRate`/`videoElement` 的实时 seek（L1354–1406）→ 换成离线取帧源（见 §2.4）。
- `paintFrame` 尾部依赖的 `laneLayout()`、`yForTime`、`lineY`、`laneColourAt` 等已改为调用**纯函数**（见 1.2），只是在组件内用 refs 包了一层。

### 1.2 可直接复用的纯函数（无需 React/ctx 状态）
- `editor/features/playfieldTransform.ts`：`hitLineInset`、`pixelsPerMs`、`playheadY`、`scrollDirection`、`timeToScreenY`、`screenYToTime`、`laneGeometryFor`、`ScrollAxis` 类型（L24–160）。**离线只需构造 `ScrollAxis{currentTime:t, playheadY: playheadY(H, hitPosition, upscroll, inset), direction, pixelsPerMs, svBlend, svAnchorPos, svMap}`**；SV 预览时 `svAnchorPos = svPositionAt(map, t, blend)`，使判定线始终锚在当前帧（与编辑器每帧重锚一致）。`svMap` 用 `editor/lib/sv.ts` 的 `buildSvMap`/`svPositionAt`/`svTimeAt`（L224/290/301）生成。
- `editor/features/canvasDraw.ts`（全文件纯绘制，签名 `ctx + 参数`）：`drawSprite`（L240）、`drawHoldBody`（L199）、`drawReceptor`（L362）、`drawReceptorGlow`（L420）、`drawCover`（L445）、`roundRect`（L166）、`drawHitsoundLetters`（L49）、`stageFrame`/`skinUnit`/`columnUnits`（L98/135/144）、`opaqueBounds`（L315）、`drawTailHandle`/`drawTailTimeLabel`（编辑器专用，离线不用）。
- `editor/features/playfieldLayers.ts`：`drawLaneMask`（L131）、`drawSnapGrid`（L146）、`drawPlayfieldBounds`（L172）、`drawTimingMarkers`（L257）、`firstPointFrom`（L90）、`laneMaskRect`（L113）——全部 `ctx + PlayfieldFrame + 数据`，可直接用（成片是否显示网格/时间线由「显示设置」决定）。
- `editor/storyboard/script.ts` 的 `parseStoryboard`/`sample`（L90/226）是纯函数；`editor/storyboard/scene.ts` 的 `Storyboard.draw(ctx, timeMs, w, h, stage?)`（L138）本身只依赖自己的图片缓存。
- 编辑器里的「判定键按下/命中余辉」是按音符时间算的（L1678–1730，`intensities` 由 notes 推），**不依赖玩家输入**，可直接搬进离线渲染；`snapColours`/`noteSnapColour`、`laneColourAt` 同理由 notes+timing 推。

### 1.3 抽取落点建议
- 新建 `editor/render/maniaFrame.ts`：一个 `drawManiaFrame(ctx, spec, tMs)`，`spec` 为纯数据快照（notes、keyCount、timingPoints、previewTime、view、upscroll、hitPosition、playfieldScale、dimBackground、backgroundBlur、noteHeightScale、longNoteBodyScale、showTimingLines、hitLight、waves 等），代码主体从 `paintFrame` 复制后删编辑器块，约 450–700 行。
- `canvasDraw.ts` 的图片类型目前是 `HTMLImageElement`（`drawSprite`/`drawReceptor`/`opaqueBounds`/`drawCover`），worker 内只有 `ImageBitmap`。需把类型放宽为 `HTMLImageElement | ImageBitmap | OffscreenCanvas`（运行时只用 width/height 与 `drawImage`），并把 `opaqueBounds`（L315–353）里 `document.createElement('canvas')` 改为可注入的探针工厂（worker 用 `OffscreenCanvas`，或主线程预计算后传入）。**这是唯一必须改到现有绘制模块文件的地方，改动小且向后兼容。**
- `ManiaEditor.paintFrame` 保持不动，不强行让编辑器也切到新纯函数（避免回归）；后续可选地去重。

## 2. 离线逐帧渲染路径

### 2.1 帧循环
给定 fps 与总时长 durationMs：`N = ceil(durationMs/1000*fps)`；第 i 帧 `t_i = i*1000/fps`（谱面时间，ms）。每帧 `ctx.clearRect` → 画背景/故事板/压暗（可复用 `paintFrame` L1424–1563 背景段）→ 轨道蒙版/网格/时间线 → 判定键+光晕 → 音符 → 判定线（L2084–2089）。画布用 `OffscreenCanvas(W,H)`（或主线程 `document.createElement('canvas')`），`getContext('2d', {alpha:true})`。canvas 像素 = 输出分辨率（1080p 时逻辑宽 1920、dpr=1），不需缩放，避免 `ctx.scale(dpr,dpr)` 的混杂。

### 2.2 需要预加载的资源
- 皮肤（`skin` 为 `ManiaKeymodeSkin`，`editor/types/index.ts` L69–98）：每列 `noteUrl/holdHeadUrl/holdBodyUrl/holdTailUrl/keyUrl/keyDownUrl` 与 `stage.{left,right,bottom,hint}`（含 `frames/fps` 逐帧动画、`scale`）。加载逻辑抄 `ManiaEditor.tsx` L989–1052（`new Image` → `onload` 存入 `ColumnRender`/`StageRender`；worker 内改为 `fetch(url)→blob→createImageBitmap`，把 url 字段映射为图）。注意 **必须等全部图片 loaded** 再起帧；缺图走默认音符分支（L1940–1961 的纯色圆角块）。
- 背景图：`backgroundUrl`（`EditorShell.tsx` L1298）；单张图，`drawCover`。
- 故事板：`useStoryboard.ts` L8–22 的解析来源（桌面 `ciel_load_storyboard` command / Web `/api/storyboard`）+ `chartVideo.ts` 的 `[Events] Video` 解析。故事板图是懒加载的（`scene.ts` L76–121，`Image` + `document` 探针 `scratch`），**离线要全量/按时间窗预加载**：给 `Storyboard` 加离线模式或预取接口，把 `image()` 的加载方式换成 `ImageBitmap`（worker 用 `createImageBitmap(fetch(url).blob)`），并把 `scratch` 换成 `OffscreenCanvas`；或把 `draw()` 的 ~60 行循环复制进离线渲染器，`sample(o,t)` 仍复用。
- 背景视频：`useChartVideo.ts`（AVI → `aviPreview.worker.ts` remux → mp4）已给出 AVI 可用路径；`.mp4` 直读。
- 音频：原始音频文件。`media/waveform.ts` L104–118 已有 `fetch + AudioContext.decodeAudioData` 的范本（但用 `window.AudioContext`，worker 不可用，离线放在主线程解）。

### 2.3 音频-时间换算
`EditorShell.tsx` L414–431：谱面时间 = 音频时间 ÷ `timeScale`（Rate 难度）。编辑器里 `timeScale = rate`，音频以 `playbackRate * timeScale` 播放、保持音高（`preservesPitch`）。**成片建议：只做 rate=1；若做 rate，视频仍按谱面时间 t 渲染，音频按 `timeScale` 重采样（变调，和 osu 原速语义一致），或加 `detune=0` 保持音高，成本另估。** 视频背景的时间：`videoTimeSeconds = (t - videoOffsetMs) * timeScale / 1000`（`ManiaEditor.tsx` L1363），超出 `[0, video.duration)` 不画视频。

### 2.4 背景视频离线取帧（不能只靠 `<video>.currentTime`）
- 现有编辑器是让 `<video>` 实时播放并 seek 纠偏（`paintFrame` L1354–1406）；离线逐帧 seek 会慢且不精确（seek 粒度、解码队列）。
- 方案 A（推荐）：`mediabunny` 的 `Input` + `VideoSampleSink.getSample(videoSeconds)`（`media-sink.d.ts` L139–172）在 worker 内用 WebCodecs `VideoDecoder` 解码到 `VideoSample`/canvas，按每帧目标时间取最近样本（视频帧率低于 fps 时取上一帧）；AVI 先走已有 remux worker 转 mp4 再解。也可用 `CanvasSink`。
- 方案 B：主线程隐藏 `<video>` 逐帧 seek 等 `seeked` 再 `drawImage`——实现简单但慢、会卡顿，只作兜底。
- 方案 C：一期不做背景视频，只做静态背景图 + 故事板 + 音频（最易落地的首版）。

## 3. 编码与封装（mediabunny 1.66.8）

### 3.1 项目现状
- 只有 `package.json` 依赖与 `editor/lib/aviPreview.worker.ts`（`Output` + `Mp4OutputFormat` + `EncodedVideoPacketSource` + `BufferTarget`，纯封装不重编码）。**项目内无任何 `VideoEncoder`/`AudioEncoder`/`OffscreenCanvas`/WebCodecs 探测代码，也没有 ffmpeg。**
- `mediabunny` 自带探测：`canEncodeVideo(codec, opts)` / `canEncodeAudio` / `getFirstEncodableVideoCodec([...])` / `getFirstEncodableAudioCodec`（`node_modules/mediabunny/dist/modules/src/encode.d.ts` L409–555）；`Quality`/`QUALITY_*` 常量、`bitrate?: number | Quality`、`keyFrameInterval`、`latencyMode`（L25–158）。可直接照搬该模式做能力探测与回退。

### 3.2 WebView2（Chromium）上 Windows 的编码器可用性
- 结论（需实测确认）：WebView2 是 Chromium 内核，WebCodecs 可用；**H.264（avc）编码在 Windows Chromium 上走系统 Media Foundation，是首选**；VP8/VP9 有 Chromium 内置软件编码器；AV1 编码视硬件/版本，不保证；**H.264 为默认、VP9 为回退、AV1 不做默认**。`canEncodeVideo('avc', {width, height})` 可运行时判定（按目标分辨率探测）。
- 音频：`AudioEncoder` 在 Chromium 上 opus 稳定；AAC 可用性/封装兼容需实测（MP4 内 opus 兼容性一般，AAC 兼容性最好）。建议先 `getFirstEncodableAudioCodec(['aac','opus'])`，输出 `.mp4` + AAC（实测不过则 opus 或回退到「只出视频流 + 外部换音轨」）。

### 3.3 推荐 API 路线
`Output({format: new Mp4OutputFormat(), target})` → `out.addVideoTrack(new CanvasSource({canvas, fps, codec: 'avc', bitrate}), {frameRate: fps})` → 逐帧 `add(timeSec, frameDuration)` → `out.addAudioTrack(new AudioBufferSource({buffer: audioBuffer, codec: 'aac', bitrate: 128_000}))` → `out.start()` → 逐帧渲染+add → `out.finalize()`。`BufferTarget` 会把整片放内存（60s 1080p 约 60–150MB，可接受；长谱面改用 `StreamTarget` 分块写出，`target.d.ts` L68/111）。**具体 add 签名/时间戳语义需按 1.66.8 源码核对（本次只读 d.ts）。**

### 3.4 音频解码/混音
- 主线程：`fetch(audioUrl)` → `AudioContext.decodeAudioData`（`media/waveform.ts` L104–118 的写法）。得到 `AudioBuffer`（mp3/ogg/wav 支持同浏览器）。
- 混音：`OfflineAudioContext` 把原 Buffer 按 `playbackRate=timeScale`、按偏移（trimStart）重采样成目标采样率缓冲（48kHz），再交给 `AudioBufferSource`。**hitsound 在项目内完全没有播放/混音实现**（全仓 grep `AudioContext` 只命中 `waveform.ts`；`hitsound` 只有类型与 W/F/C 字母绘制），混入 hitsound 属新开发（音效文件定位、分层、音量），不列入首版。

### 3.5 WebCodecs 不可用时的退路
1. `canEncodeVideo('avc')` 失败 → 退 VP9（mp4 内 vp9 可封，或用 `WebMOutputFormat` 输出 `.webm`）。
2. WebCodecs 整体不可用（老旧 WebView2 或 worker 内被禁）→ Worker 内 PNG 序列（`OffscreenCanvas.convertToBlob({type:'image/png'})`）+ 外部 ffmpeg：Rust 侧无 ffmpeg 依赖（`Cargo.toml` 仅 tauri/dialog/serde/windows 等），需引入 ffmpeg 可执行文件（sidecar 或用户自备）或 Rust 绑定，体积/许可证成本高，**不推荐首版**。
3. 浏览器 `MediaRecorder` + `canvas.captureStream`：实时限制、非确定性、帧率不稳，只作兜底不采纳。

## 4. 输出、保存与交互
- 桌面保存：Tauri 权限 `src-tauri/capabilities/default.json` 只开 `dialog:default`（无 fs 插件）；现有保存/导出均走 `invoke` 的 Rust command（`ciel_store_save`、`ciel_save_library_project` 等）或 Blob + `<a download>`（`editor/lib/chartExport.ts`、`osuEdit.ts` L438–446、`EditorShell.tsx` L1334–1342）。**视频体积大，推荐：`@tauri-apps/plugin-dialog` 的 `save()` 拿路径 → 新增一个 Rust command 写文件**（小文件可 `invoke` 传 `Vec<u8>`；大文件建议 `StreamTarget` 分块 append 或 `tauri::ipc::Channel` 流式写，避免一次序列化几百 MB）。Web 版（仅 dev/preview）可降级为 `<a download>` 或不提供。
- 进度/取消/不卡顿：全部放 Worker（`new Worker(new URL(..., import.meta.url), {type:'module'})`，模式同 `aviPreview.worker.ts` 与 `useChartVideo.ts`），`postMessage` 回传 `{frame, total}`、`cancel` 标志在每帧间检查、`terminate()` 中止；主线程只做 UI 进度条与取消按钮。注意加载图片（`Image`/`HTMLImageElement`）需在主线程或 worker 内用 `ImageBitmap` 完成，素材准备好后再进渲染循环。
- 建议输出参数：1920×1080、60fps、H.264 High、yuv420p（无 alpha）、码率 8–12 Mbps（`QUALITY_HIGH` 或 `bitrate: 10_000_000`）、关键帧间隔 60–120 帧；总时长 = 音频（按 timeScale 换算后）时长，帧数 `ceil` 向上对齐，音频流与视频等长；不默认加片头/片尾（可选「前奏 0.5s 黑场/标题卡」二期）。选项建议：分辨率（720p/1080p）、fps（30/60）、是否含背景视频/故事板/音频、可选起止时间（复用编辑器 trim 概念）。
- i18n：任何新文案走 `editor/i18n/{zh,en}.ts` 的 `t()` 静态键，受 `check-i18n.mjs` 约束。

## 5. 风险与坑
- **耦合回归**：`paintFrame` 抽取时极易漏掉一个 `live.*` 字段导致画面偏差；建议逐块对照 L1424–2129 列出字段清单并做逐帧截图对比（编辑器截图 vs 离线帧）。
- **worker 内 DOM 不可用**：`opaqueBounds`、`Storyboard.scratch`、`Image`、`document` 都是主线程 API；要么改造成可注入探针（推荐），要么离线渲染留在主线程。
- **`ctx.filter = 'blur(...)'`**（背景模糊，L1466）：Worker 的 OffscreenCanvas 2D 对 `filter` 支持需实测，不支持则退回主线程或预模糊。
- **字体**：`editor/lib/fontStack.ts` 为 Inter / Segoe UI / system-ui / Microsoft YaHei / sans-serif；项目无 `@font-face`/`document.fonts` 加载（grep 无），实际靠系统字体。Worker 内 `ctx.font` 走系统字体名，与主线程应一致，但 `Inter` 若无安装会有差异；成片里只有 hitsound 字母与 KIAI 文字用字体，影响小。
- **故事板**：`scene.ts` 每帧惰性加载、有 256 张/32M 像素上限与 LRU 淘汰（L60–74），离线可能因预加载顺序不同出现「应显示而未加载」的空帧——必须等全部用到的图就绪或把上限调大；`tinted()` 用 `scratch` 画布做 `multiply` 着色，需迁到 OffscreenCanvas；舞台 `stage` 参数离线应传 `undefined`（单画布）避免黑边。
- **背景视频**：`VideoSampleSink` 取最近帧在 fps 与视频帧率不一致时会有取整抖动；AVI 需先 remux（已有 worker，但限 128MB、仅第一视频流、`fetch` 相对路径）；无背景视频时走静态背景图。
- **长谱面**：帧数 = 时长×fps（5 分钟 60fps = 18000 帧）；总耗时 ≈ 渲染+编码流水，1080p 预计每秒 15–40 帧（硬件编码快、软件编码慢），5 分钟谱约 8–20 分钟；`BufferTarget` 内存峰值需实测，长谱面用 `StreamTarget`。
- **音画同步**：视频帧 t 与音频采样必须用同一时间基准（谱面时间 ms）；音频采样率/声道由 `OfflineAudioContext` 统一到 48kHz；帧边界 `ceil` 与音频尾部补齐，避免最后一帧音频截断。
- **hitsound**：项目无实现，若要做属额外新功能（音效资源解析+混音）。
- **未验证（需实测）**：① WebView2 实际版本上 `canEncodeVideo('avc'/'vp9'/'av1')` 与 `canEncodeAudio('aac'/'opus')` 结果；② `OffscreenCanvas` 在 worker 内 `ctx.filter`/字体/`drawImage(ImageBitmap)` 的表现；③ `CanvasSource`/`AudioBufferSource` 在 1.66.8 的具体 add 签名与时间戳语义；④ `StreamTarget`→Rust 流式写文件的通道方案；⑤ 大 `invoke` 传 bytes 的性能；⑥ 故事板图在 worker 的 `ImageBitmap` 化开销。

## 6. 工作量估算（新功能，人日）
| 工作项 | 内容 | 估时 |
| --- | --- | --- |
| A. 纯绘制层抽取 | `manaFrame.ts`（从 `paintFrame` 抽背景/轨道/皮肤/键/音符/判定线）；`canvasDraw` 图片类型放宽与 `opaqueBounds` 去 DOM | 2–4 |
| B. 离线帧循环+编码 | worker：OffscreenCanvas 渲染 → `CanvasSource` → `Output` MP4；进度/取消；能力探测与回退 | 3–5 |
| C. 资源管线 | 皮肤/背景图（ImageBitmap）；故事板离线预加载+draw 迁移；音频解码与重采样 | 2–3 |
| D. UI 与保存 | 导出入口/选项/进度条、i18n、桌面保存（dialog save + Rust command 或验证 `<a download>`） | 2–3 |
| E. 背景视频（二期） | AVI remux 复用 + `VideoSampleSink` 取帧 + 边界处理 | 2–4 |
| F. 验证 | 截图对比、tsc、check-audit/i18n、真机编码实测（未跑） | 2–3 |
| **合计** | 首版（不含 E、不含 hitsound/rate 变调/片头片尾） | **9–15**（含背景视频 11–19） |

## 7. 待 lead 决策的问题
1. 是否一期就含背景视频（影响 C/E 与工期，且要验证 `VideoSampleSink`）？
2. 成片是否显示网格/时间线/轨道外框（现在编辑器都显示）？建议成片默认像 osu 预览：保留判定线/判定键/皮肤/背景/故事板，隐藏网格与时间线、不显示 W/F/C 字母。
3. 是否支持 Rate 难度（timeScale）？建议首版仅 rate=1 或明确按「变速变调」实现。
4. 保存路径：验证 `<a download>` 在 Tauri WebView2 是否可直接落盘（最省事）；否则走 dialog save + 新增 Rust 写文件 command。
5. 是否要求 Web 版也能导出（仅 dev/preview，建议不要求）。
