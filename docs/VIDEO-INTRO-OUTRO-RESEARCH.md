# 片头 / 片尾动画调研（谱面视频）

> 性质：新功能子课题，接 `docs/VIDEO-RENDER-RESEARCH.md` 的离线渲染基线。只读静态调研（未运行、未联网实测编码），2026-12-31。

## 1. 数据来源（能拿到的字段）
- `editor/osu.ts` `parseOsu`（L91–228）解析 `[General]/[Metadata]/[Difficulty]/[Events]/[TimingPoints]/[HitObjects]`，产出 `OsuChart`：`title/titleUnicode/artist/artistUnicode/creator/version/source/tags/beatmapId/beatmapSetId`（L205–214）、`keys`（`CircleSize`，L193）、`od`、`hp`、`previewTimeMs`、`backgroundFilename`、`notes`、`timingPoints`、`anchor`、`baseBpm/bpmMin/bpmMax`（L224–226）。
- 可编辑元数据：`MapSettingsMeta`（`features/MapSettingsPanel.tsx` L9–18：title/titleUnicode/artist/artistUnicode/creator/source/tags/beatmapSetId）、`MapSettingsDiff`（name/overallDifficulty/hpDrainRate/keyCount/beatmapId）；`EditorShell.tsx` L1545 起 `mapSettingsMeta` 是当前显示值，应优先于 `chart` 原值。
- 曲目集：`SongSet`（`app/contracts/model.ts`：folder/title/artist/creator/cover/audio/bpm/diffs/design）；`SongDiff`：`name/keys/od/hp/bpm/rate`（rate 难度）；`coverUrl`（EditorShell L143）、设计背景 `designBgUrl`（L1298）、有 `backgroundRemoved` 开关。
- 统计：`osu.ts` `chartStats`（L244+）给物量 `count`、`lnCount`、`lnPercent`、`firstMs`、`lastEndMs`、`spanMs`、`avgNps`、`peakNps`；星数 `computeStarRating(notes, keyCount, clockRate)`（`lib/starRating.ts` L27），`useSetRatings.ts` 的 SR 缓存可参考。时长：`durationMs = snap.durationMs / timeScale`（EditorShell L419）、`totalMs`（L420），`timeScale = rate`（L415）。
- 拿不到 / 未解析：osu `Length`（可由音频时长替代）、`AudioLeadIn`（`general` 有存但未输出字段）、`ApproachRate`、`TitleUnicode` 缺省回退需自己判断；曲绘主色需自取；谱面「难度颜色」无——用 `sampleAccent` 现取。

## 2. 同类工具与社区做法（来源）
- [p3ppee/osu-replay-studio](https://github.com/p3ppee/osu-replay-studio)：片头动画含 player+谱面信息、HUD、result card；可选合成开场音效（升调 sweep、pop、boom）；离线混音歌曲+hitsound；导出 MP4 H.264+AAC（浏览器不能编 AAC 时用 ffmpeg）。
- [agneswd/osu-replay-studio](https://github.com/agneswd/osu-replay-studio)（[layout](https://github.com/agneswd/osu-replay-studio/blob/main/docs/layout.md)）：可加 overlay、intro、outro 与 CPOL 式缩略图；outro 带短促入场音；默认 1920×1080@60；布局用 1920×1080 设计画布（分辨率无关）。
- [eiewm/Miru-Renderer](https://github.com/eiewm/Miru-Renderer)：`--no-intro`、`--intro-user-json`（片头可配置）、`--lead-in`、背景 blur/opacity、HUD、FFmpeg 输出。
- [northgreen/osu-map-render](https://github.com/northgreen/osu-map-render)：Remotion 渲染 osu!mania 谱面/回放视频，1080p60、完整故事板、分层渲染（无片头卡，作结构对照）。
- [osu! wiki · Storyboard General Rules](https://osu.ppy.sh/wiki/en/Storyboard/Scripting/General_Rules)：故事板时间从主音频起点算（可为负）——片头/片尾本质是时间轴前后的附加段。
- 常见元素（以上工具 + 社区谱面展示视频惯例，属经验判断未逐片统计）：全屏曲绘压暗、曲名/艺术家（Unicode 优先）、难度名、谱师、键数/BPM/SR/物量、淡入淡出/滑入/缩放、转入正片、结尾简卡与水印；片头常见 2–4 秒。

## 3. Ciel 内可复用的素材与动效
- 缓动：`editor/storyboard/ease.ts` `ease(id,t)`（id 1–34，osu storyboard 全套缓动，含 bounce/back/elastic）可直接用于任何 0→1 插值；`editor/lib/motion.ts` 只是 CSS cubic-bezier 字符串常量（canvas 里不能直接用，别把两个混一起）。
- 文字与字体：`editor/lib/fontStack.ts` `FONT_STACK`（Inter/Segoe UI/system-ui/Microsoft YaHei/sans-serif）；项目无 `@font-face`，全靠系统字体（worker 与主线程一致的前提是字体名可解析）。文字测量用 `ctx.measureText`，长标题要自己截断/折行。
- 曲绘/背景画法：`editor/features/canvasDraw.ts` `drawCover`（L445）；`CoverBackdrop.tsx` 与 `ManiaEditor.tsx` L1452–1513 的「cover + `ctx.filter=blur` + 黑幕 alpha 压暗 + `drawLaneMask`」同一套（`paintFrame` 里 `DRIFT_REACH_PX`、`dimBackground`）。
- 取色：`editor/hooks/useCoverTheme.ts` L5–25 的 `sampleAccent`（24×24 采样、跳过暗/白/低饱和、返回 `r g b` 字符串，132–226 区间）是私有函数，离线复制一份改成接收 `ImageBitmap`/`OffscreenCanvas` 即可；`accentColor.ts` 的 `accentRgbCss` 读 CSS 变量依赖 document，离线用不了，直接传色值。
- 卡片排版参考：`editor/lib/shareCard.ts`（L14–24）：底色 `#14151d`、主文字 `#e8ecff` `600 16px`、副文字 `#7c93e8`（`难度 · 键数`）；无边框/圆角。

## 4. 时间轴如何接进离线渲染
- 三段同一时间轴 T（ms，从输出第 0 帧起算）：`intro [0, introMs)` → `drawIntro(T)`；`body [introMs, introMs+bodyMs)` → 正片 `drawManiaFrame(T-introMs)`（body 的谱面时间 0 对齐 `introMs`）；`outro [introMs+bodyMs, +outroMs)` → `drawOutro(T-introMs-bodyMs)`。**同一 canvas、同一编码器、同一时间戳序列**，无缝衔接、无接缝关键帧。
- 每帧先提全局时间 `T_i = i/fps*1000` 再按区间选择绘制函数（不是各段各自编码）；段落切换可重叠 300ms 做淡入淡出（intro 尾 → body 头直接切或黑幕渐隐；body 末帧 × alpha 渐隐到 outro 卡）。
- 音频：把音频缓冲放在时间轴 `introMs/1000` 秒处起播（`AudioBufferSource.start(introMs/1000)`，或用 `OfflineAudioContext` 渲染前置静音），片头默认静音；可选「片头淡入垫音」= 音频在 `introMs` 前 300ms 以 gain 0→1 淡入；outro 期间让尾音自然收或 600ms 淡出；总时长 = `introMs+bodyMs+outroMs`，音频流同长（尾部补静音）。**不做开场合成音效（二期）。**
- 时长快照：总帧数 `ceil((introMs+bodyMs+outroMs)/1000*fps)`；进度 = 当前帧/总帧（片头片尾也计入）；`cancel` 在每帧检查；片头片尾绘制很轻（文字+曲绘），不必单独线程。若想拍点对齐，`introMs` 可取整拍（`activeTimingAt(0, timingPoints)` 的 bpm → `60000/bpm × N` 拍），非必需。

## 5. 可配置项与默认值建议
- 开关：`intro`（默认开）、`outro`（默认开）；`introMs` 默认 2500 ms（可选 1–6s）、`outroMs` 默认 2000 ms。
- 信息项（各带勾选，默认全开）：曲名（Unicode 优先，失败回退原 `title`）、艺术家（Unicode 优先）、难度名 `version`、谱师 `creator`、`keyCount`（如 `4K`）、`BPM`（baseBpm × rate 取整，或 bpmMin–bpmMax 范围）、SR（1 位小数）、物量（notes.length / LN 数）、时长、rate（≠1 才显示）。
- 样式：曲绘背景默认「全屏 cover + 模糊 + 压暗」；主题色默认封面 `sampleAccent` 自动取色（失败回退 `#7c93e8` / 默认蓝 124,147,232）；转场默认淡入淡出（`ease` 平滑），滑入/缩放做开关；片头布局：曲绘压暗 + 居中标题 + 副标题（艺术家）+ 信息行；`outro` 简卡：曲名 + 谱师 + 水印。
- 水印：默认文案「Ciel 制作」（可关/可改文字）；英文界面「Made with Ciel」。**文案进 `editor/i18n/{zh,en}.ts`，受 `check-i18n.mjs` 约束。**
- 首版建议：全屏曲绘压暗 + 标题/艺术家/难度/谱师/键数/BPM/物量 + 淡入淡出 + 末尾水印卡；不做逐字打字机、不做起音效、不做多套主题模板；转场仅「淡入淡出」。

## 6. 风险与工作量
- 风险：① 曲绘缺失（`backgroundRemoved`）要有纯色/渐变兜底，不能空白帧；② 长标题/中文/Unicode 宽度与折行（CJK 没有断词，按字符折行）；③ 素材加载完成前不能起编，否则片头空图；④ 音频偏移必须与视频同一时间轴，否则整片错位（建议统一用「时间轴 ms → 帧索引」的单函数）；⑤ 总体帧数增加 270 帧左右（2.5+2s@60），耗时很小；⑥ 配置项本身的环境（i18n、保存设置项）要遵循现有设置/持久化方式。
- 工作量（新增在基线渲染之上，人日）：`drawIntro`/`drawOutro` 纯函数（曲绘/文字/取色/淡入淡出，约 150–250 行）1–2；时间轴接线 + 音频整体偏移 + 总帧数/进度/取消 0.5–1；配置 UI + i18n + 持久化 1–2；验证（tsc、i18n、逐帧截图对比、真机导出）0.5–1。**首版合计约 2–4 人日（含预览与自定义约 4–6）。**
- 未验证：`ctx.filter`/字体在 worker OffscreenCanvas 的表现、封面取色在 worker 的结果与主线程一致性、`AudioBufferSource.start(offset)` 在 1.66.8 的行为、`drawCover` 对 ImageBitmap 的类型兼容（当前类型写 HTMLImageElement）。
