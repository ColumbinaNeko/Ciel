# Ciel 未来版本路线图（草案）

> 状态：**调研草案，未提交**。基线：2026-12-30，`main` HEAD `0144506`，调研时 `package.json` 版本 `1.0.0-alpha.4`（2026-12-31 已按牧姐指示升至 `1.0.0-alpha.5`，未提交，见 §7）。
> 依据：根 `AGENTS.md`、`docs/WORKFLOW.md`、`docs/BUILD.md`、`docs/USAGE.md`、`README.md`、`docs/AUDIT-2026-12-30.md`、`CIEL_DSH_REVIEW.md`、当前源码抽查与门禁脚本实测。
> 方法：只读调研；未启动桌面实例、未改源码、未碰个人曲库。审计条目为静态审查，本文未做运行态复现；状态请以当前源码为准（审计文档基于 `0c93359`，行号/结论可能漂移）。

## 0. 调研时现状（2026-12-30 19:1x）

| 项 | 实际情况 |
| --- | --- |
| git | `main...origin/main [ahead 1]`；HEAD `0144506 Unify Windows builds on MSVC and bump Ciel to 1.0.0-alpha.4`；`origin/main` 在 `d5c08ee` |
| 版本 | `package.json` = `1.0.0-alpha.4`；`rust-toolchain.toml` 锁 `1.100.0-x86_64-pc-windows-msvc`；`.node-version` = `24.18.0`；`packageManager` = `npm@12.0.2` |
| 标签/发布 | 最新 tag 仍为 `v1.0.0-alpha.3`；GitHub Release 最新也是 `v1.0.0-alpha.3`（Pre-release，资产 `Ciel-Setup.exe`，已核对含 `WebView2Loader.dll`）；alpha.4 尚未打 tag/发布 |
| 本地产物 | `src-tauri/target/release/ciel.exe` = 16,399,360 bytes，2026-12-30 19:09:20（0144506 的 MSVC 构建）；旧单文件/安装包是否同源需按需重编核实 |
| 门禁实测 | `tsc --noEmit` 通过；`check-audit` 325 passed；`check-core` 40；`check-formats` 72；`check-mapcheck` 13；`check-i18n` 15；均 0 失败 |
| 未跑 | Rust 单测（需 MSVC 环境）、`vite build`、桌面 E2E/安装器实跑（本轮只读调研不启动实例） |
| 构建 | 本地与 GitHub Actions 共用 MSVC（`scripts/msvc.cmd`）；MSVC 下 `webview2-com-sys` 静态链接 WebView2 Loader，`check-toolchain.mjs --binary` 用 dumpbin 拒绝依赖 `WebView2Loader.dll` 或 MinGW 运行库的 exe |
| 规模 | TS/TSX 约 231 文件：app 27/4090 行、editor 153/21023、media 6/936、main 34/4969、shared 11/1525；Rust 8 文件约 3374 行（`src-tauri/src/{main,library_save,relay,storyboard}.rs` + `crates/ciel-bpm`） |

近期已落地的关键提交：`44d400f`（审计 P0/P1 修复 + 格式往返 + 存储 generation token/关窗 flush/迁移回退 + 安装器打包）、`7c88a45`（平滑滚动视觉时钟 + 快照残差平滑 + 时钟回归）、`d5c08ee`（bundle 脚本查找 Loader DLL 的回退）、`0144506`（统一 MSVC、升 1.0.0-alpha.4）。

## 1. 审计问题收口（AUDIT-2026-12-30：82 条 = P0 5 + P1 19 + P2 58）

### 1.1 P0 / P1（24 条）—— 判定为「已实现、待逐条复核 + 补足运行态验收」

`44d400f` 提交说明覆盖了：per-note 采样字段、马拉松跨键数重映射、SM/Malody/Quaver 多段 BPM/SV、uninherited 判定统一、新式背景事件、存储 generation token/失败重试/关窗 flush/迁移原子化/硬链接回退、换曲库失败回滚、损坏 meta.json 恢复、加载期撤销保护、下载不清脏、扫描刷新回滚、seek 锁、兄弟难度 track（adoptTrack）、方向键不抢滑条、shuffle 换键（KeyV）、tap-tempo 定时器。抽查当前源码已确认：`storage.ts` 的 generation token 与重试、`EditorShell` 的 `currentDocReady` 守卫、`MediaService.adoptTrack`/`isSeekInFlight`、`editorKeybinds.ts` 的 `slowMo: KeyS` / `shuffleSelection: KeyV`。

**需要在 alpha.5 前补做的人工/自动验收（高风险，均属数据安全）：**

| 编号 | 验证动作（隔离夹具） | 通过标准 |
| --- | --- | --- |
| B1 | 双开两个 Ciel 指向同一数据根，交替改收藏/设置/项目 | 后写者收到 external-change 并重载/提示，不静默覆盖；不会丢前者的改动 |
| B3 | 保存并退出/Alt+F4 前 200ms 内制造最后一次设置/收藏改动 | 关窗前等待 flush 完成；重启后改动仍在 |
| B5 | 在 exFAT/FAT32 U 盘或网络盘上的测试副本保存 | 硬链接不可用时回退成功或明确失败并回滚，不损坏原文件 |
| D2 | 更换目录选到无权限/IO 错误的目录 | 旧曲库列表与旧 root 保留，错误可重试，不持久化坏路径 |
| D3/C5 | 仅改音符后 Ctrl+S 再退出 | Ctrl+S 走真正保存（写回/项目），不再只下载 `.osu` 并清 dirty |
| A1–A9 | 真实夹具往返（debug/fixtures 的 Quaver 两份、多 BPM SM、多 time Malody、per-note 采样、新式背景、合谱重名） | 字段/时间轴/事件保持；`check-formats` golden 断言通过 |
| A6 | 合谱同名难度文件 | 不互相覆盖、索引与内容一致 |

若复核发现仍有遗漏：按原审计的「确认/高疑」标注逐条补回归，**先证伪再修**，不盲目重写。

### 1.2 P2（58 条）现状与分级

#### 1.2.1 计数对账：正文可核对的 51 条 + 缺失的 7 条（B6–B12）

- **已核实**：审计正文 P2 小节可数出 **51 条**——A 组 10（A10–A12 + A13–A19 七条备选）、C 组 7（C2、C3、C4/D6、C7、C8、C9、C10）、D 组 8、E 组 8、F 组 8、G 组 10；加上 P0 的 5 条与 P1 的 19 条（`D3/C5` 合并标题按 2 条计），只有 75 条，与摘要「82 条 = 5 + 19 + 58」相差 7 条。
- **缺失的 7 条 = B6–B12**（B 组在 P0/P1 已出现 B1–B5）。审计全文只在三处提到其中 4 条：
  - §1 第 6 点：「`ciel_store_save`/`ciel_store_load`/`ciel_detect_bpm` 是同步命令（主线程）…（B1/B2/B3/B8/B9）」→ **B8、B9** 属“同步 Rust 命令阻塞主线程”类；
  - §6 批次 4：「优先 E6/E8/E9…、D8、**B9/B8/B6（主线程同步 IO）**、G6」→ **B6** 亦为主线程同步 IO 类（具体落点未写）；
  - §5 测试缺口：「…WEB 配额临界回滚腾位（**B12**）」→ **B12** 属 Web localStorage 配额临界时的提交/回滚；
  - **B7、B10、B11 在审计全文中没有任何描述**，不可凭空编造。
- **处理方式（行动项）**：① 已尝试找回原文：`old/reviews/Ciel/CIEL_BUG_AND_COUPLING_AUDIT.md` 是 2026-12-22 的旧审计（2cb166b 基线，内容为 P0 01–05、P1 等，与本次 82 条无关）；`docs/` 与工作区其它 md 中也没有 B6–B12 的定义，**原文找不回**。② 已按源码做只读「B 组存储/持久化复核」并重建条目（**推断，非原文，待牧姐确认处置**），见 §1.3。③ 在牧姐确认前，B 组 P2 只按 §1.3 的重建条目立任务，不得把重建内容当作审计原文引用。
- 建议在 `AUDIT-2026-12-30.md` 顶部加一行说明该缺口（本轮未改该文件）。

#### 1.2.2 现行源码抽查状态（基线 `0144506`，只读、非全量）

- **抽查确认已修复（从 M1/M2 待办移出）**：
  - **A10**：`shared/convert.ts:21`（`charAt(0) !== "1"`）、`editor/osu.ts:138`（`charAt(0) === "1"`）、`main/library/import.ts:87`（`charAt(0) === "1"`）已统一。
  - **D7**：`editor/hooks/usePhoneViewport.ts:8-9` 把同一个 `MediaQueryList` 捕获为 `m` 并在 cleanup 里 `m?.removeEventListener`，不再每次新建。
- **抽查确认仍存在（保留在 M1/M2）**：C2（`restoreSnapshot` 指纹不含设计资源状态）、C3（恢复后未见清理多余 store）、C4/D6（`mapPatches` 无“等于基线即删槽”）、C7（`songSet` 为空时 `rateDiffsKey=null`；`saveAndExit` 仍传 `songSet ?? { folder: "", diffs: [] }`）、C8（清理草稿的 `writeJSON` 未校验返回值；过滤草稿仍按 `name+rate`）、C9（`GeneralSection` 直接 `restoreBackup`/`relocateStorage`，无未保存拦截）、A13（`scaleRateEventsAndBookmarks` 只缩放 `2,`/`Video|1,` 与书签，不含 4/5/6 故事板行）、A14（`restoreBackup` 仍只写 manifest 中存在的键、无 manifest.app 校验）、A16（`chartToOsuText` 仍先 `redLines` 后拼 svs、未合并排序）、D4（非预览分支仍无条件 `setPreservesPitch(true)`）、D5（技能图/`useRealSkillset` 只看 `showSkillsetGraph`，未联动 `showBottomTimeline`）、D8（`App.tsx:513` 内联 subscribe/getSnapshot，全量快照含 `positionMs`）、D10（`useRelay`：`useState(autoStart)` 仅初值）、D11（Rate 草稿读/写两个 effect 先写空数组再读）、E4（`recordUndoSnapshot` 不比较内容）、E6/E8（`WaveformComparison`、`DesignView` 的 rAF 自续）、E11（`sensitivity={1}`/`onSensitivity={noop}`）、F3（`findDistinctStep` 跳过同 audioKey）、F4（`EditorShell` 仍 `start: "start"`）、F5（`MediaService.seek` 仍返回 void）、F6（`useWaveform` cleanup 无条件 `releaseWaveform()`）、F8（`useEditorClock` 在 render 里调用 `syncEditorClock`）、F9（`requestFocus/releaseFocus` 仍在）、F10（`BottomTimeline` 仍 `x/width*peaks.length`）、G6（Debug key 仍 `at + (events.length - index)`、1s interval）、G9（按钮仍 `disabled={check === "checking"}`）、G11（`GeneralSection` busy 仍是局部状态）。
- **轮第二批抽查又确认仍存在**：A12（`audioConcat` 遇缺段直接 `throw new Error("missing audio")`、无取消信号）、D9（`App.tsx:836` 仍是 `if (playingSet) setSelected(...)`）、E10（`drawTimingMarkers` 每次 `[...timingPoints].sort(...)`，`hiddenSpeedMarks` 仍按 `time`）、G2（`backup_before_upgrade` 缺 `.complete` 即 `Err`，`ciel_store_load` 以 `?` 中止启动）、G3（`backup_before_upgrade` 仍在同步 `ciel_store_load` 内执行，`main.rs:1152-1168`）。
- **第三批核实（§1.2.3）**：原“待核实”的 15 条（A11、A15、A17、A18、A19、C10、D12、E5、E7、E9、F7、G4、G5、G8、G10）逐条核对后**全部确认仍存在**。至此审计正文 51 条 P2 全部有结论：A10、D7 已修，其余 49 条仍存在；B6–B12 见 §1.3 重建。

#### 1.2.3 第三批核实：15 条全部确认仍存在（基线 `0144506`，只读）

| 编号 | 源码证据 |
| --- | --- |
| A11 | `useProjectActions.ts:192-193` 直接 `JSZip.loadAsync` 后取全部 entries，无解压大小/条目上限；`readAsset` 219-234 行在声明资源找不到时 `if (!entry) entry = kind === "audio" ? uniqueAudio : uniqueImage`（227）仍回退“唯一资源”；`.qua` 的 AudioFile/BackgroundFile 只 `trim()` 未去引号 |
| A15 | `convert.ts:400-402` 解析 `parts`：难度名 `parts[1] || parts[2] || "Normal"`，仍忽略 `parts[3]`（meter），description 为空时多难度重名 |
| A17 | `main/library/import.ts:240-270` `mergeImportedSets`：`byFolder.get(inc.folder)` 与 `x.file === d.file` 仍大小写敏感 |
| A18 | `convert.ts:177-196` `chartToOsuText` 无 `[Events]` 段、`AudioFilename: audio.mp3` 写死；`chartExport.ts:42-65` 导出 osz 直接打包源文本 → 非 osu 来源缺背景；缺失资源已由上层提示（“静默”部分改善） |
| A19 | `convert.ts:325-362` `parseMalodyChart` 不校验 `meta.mode===0`；`keys = Math.max(1, Math.round(mode_ext.column ?? 4))` 无上限 |
| C10 | `EditorShell.tsx:948-995` `makeSnapshot`：`currentText` 在 `await collectEditedDocumentTexts` 之前序列化（950/954），设计资源取当前闭包，均无并发指纹/放弃机制；只有 `restoreSnapshot` 有指纹（1041-1069） |
| D12 | `App.tsx:537-545` `playingSet` 先用 `playKeyRef`（仅 play 时更新），不匹配则回退 `index.byFolder.get(playingFolder)`；同名 folder 多来源仍可能选错集合 |
| E5 | `ManiaEditor.tsx:2883-2895` 鼠标仅 `boxDragRef` 时 `setPointerCapture`（2901 为触摸）；hold/grab 拖拽未捕获；`useEditorKeys.ts:327-332` blur 只清 `selectionDragRef` |
| E7 | `WaveformComparison.tsx:75-79` 布局 key 只含 `layout.red.*`、`rows[0].beat`、zoom、timeScale，不含 `rows.length`/下一红线；暂停时编辑下一红线不重绘 |
| E9 | `ManiaEditor.tsx` `handlePointerMove`：仅播放+故事板+无按键的被动 hover 早退（44d400f 的缓解），其余每次移动仍 `invalidate()` + `handleMove`（hover 命中 O(n) 扫音符） |
| F7 | `useEditorHotkeys.ts:51-57` 慢放 `release()` 直接 `media.setPlaybackRate(previous)`，仍与 `EditorShell.tsx:706-729` 的 Rate 预览面板互相覆盖 |
| G4 | `main.rs:1117-1148` `backup_before_upgrade`：`target.exists()` 检查后写临时目录再 `fs::rename(stage,target)`（1144）；双开同时首次升级时后者 rename 失败直接 `Err(failure())`，未复查 `target/.complete` |
| G5 | `main.rs:1188-1210` relocate 用 `publish_copied_dir` 复制整个数据根（`copy_dir_contents` 986-1002 不过滤 `upgrade-backups`）；`upgrade-backups/before-<ver>` 随迁移复制，无保留策略 |
| G8 | `AboutDialog.tsx:13,63,70` `failed` 只 `setFailed(true)` 从不复位；releases 链接打开失败时提示里的仓库地址仍是主页而非发布页 |
| G10 | `app/releaseCheck.ts:10-27` `newerRelease` 把“无更新 / 全部过滤 / 非法数据”都归一为 null 或 throw；`AboutDialog.tsx:30-31` 把 null 显示为 `about.current`，无法区分解析失败/资产名不符与确实无更新 |

注：本轮全部为只读静态核对（未运行复现）；行号对应 `0144506`。

### 1.3 B 组 P2（B6–B12）重建：**推断，非审计原文**（只读源码复核，基线 `0144506`）

> 说明：审计原文缺失（见 §1.2.1）。下表按“B 组 = 存储/持久化”的编号域，从现行源码中挑出 7 个可对应的问题；**B6/B8/B9 对应原文“主线程同步 IO”线索，B12 对应原文“WEB 配额临界回滚腾位”线索，B7/B10/B11 没有原文依据，属推断**。牧姐确认前只作候选任务，不当作 82 条的原文条目。

| 重建编号 | 候选定义（推断） | 源码依据（0144506） | 建议优先级 | 验收方向 |
| --- | --- | --- | --- | --- |
| B6 | 主线程同步 IO（一）：`ciel_load_library`、`ciel_load_chart`、`ciel_open_chart_text` 等在 Tauri 主线程同步读盘/解析/写临时文件 | `main.rs:584`、`1307`、`1621` 都是同步 `fn`（非 async）；`ciel_open_chart_text` 用 `std::io::Write` 写文件 | P2-中 | 大曲库/大谱面下列表、打开、导出文本快照不冻结 UI（改 async/`spawn_blocking`）；记录操作耗时；加 Rust/脚本断言 |
| B7 | **待定（原文无描述，未能从源码唯一对应）**：存储域复核中未找到与 B1–B5、G3/G5 不重叠的独立缺陷。候选方向仅记录：升级/备份或 external-change 逃生（后者见 B10）。**需牧姐/lead 确认是否接受“B7 空缺”或指派方向重查** | — | 待定 | 定义确认后再写验收；不得凭空编造 |
| B8 | 同步 `ciel_store_load`/`ciel_store_save` 在 Tauri 主线程做全量 store 校验/写代/逐字节回读（大 `charts.json`/`versions.json` 时阻塞 UI） | `main.rs:1152`（load 同步 `fn`，内含升级备份）、`1176`（save 同步 `fn`）、`934-968`（`commit_store_files` 逐文件写+回读校验）；前端 `storage.ts:341` 通过 `invoke` 调用 | P2-中 | 大 store 下保存/启动帧间隔不超过约定阈值；改 async/后台线程或返回任务句柄；Rust 测试（已有 `commit_store_files` 相关测试需保持通过） |
| B9 | 同步 `ciel_detect_bpm`（读音频/解码/分析）与 `ciel_store_relocate`（递归复制目录）在主线程执行，长操作阻塞 UI | `main.rs:1241`（detect_bpm 同步 `fn`）、`1188`（relocate 同步 `fn`）、`986-1002`（`copy_dir_contents` 递归 `fs::copy`） | P2-中 | 检测/迁移期间 UI 不冻结（后台化/进度）；记录耗时；relocate 可失败回滚并重试 |
| B10 | 桌面 external-change 后 `blocked` 永久化：提示“请重启 Ciel”，没有“重新载入磁盘数据 / 导出当前内存数据 / 放弃”的逃生口，未保存改动有丢失风险 | `storage.ts:346-351`（`message.includes("store-external-change")` 时设 `blocked` 并返回 false）；`writeStorage`/`removeStorage` 开头 `if (blocked) return false`（393/407）；`blocked` 只在模块初始化重置 | P2-高（数据） | 冲突时用户有明确选择（重载/导出内存/放弃），不必被迫重启；导出可用；补回归测试（模拟两次加载+generation 变化） |
| B11 | Web 存储按单次 `writeStorage`/`removeStorage` 触发完整事务提交：多键操作逐键各自 `publishWebFiles`（非原子），每次全量 `serializeStorageFiles`+manifest 重写，性能/配额开销大 | `storage.ts:393-402`、`407-416` 每次写→`persistWebFiles`→`publishWebFiles`→`serializeStorageFiles`（188）；只有 `projectRepository.commitEntries` 有批量事务 | P2-中 | 提供批量事务 API（一次提交多键），让保存/清理等多键操作原子；测写入/序列化次数；失败全量回滚 |
| B12 | Web 配额临界：`publishWebFiles` 提交新代前不释放旧代/退休 key（清理在成功之后），临界配额下新代写不进去；失败回滚只删本次 `written` 键并尝试恢复 `PREVIOUS`（可能再遇配额），缺“腾位”策略与临界配额测试 | `storage.ts:206-222`（写新代→catch 只删 written、恢复 PREVIOUS）、`224-232`（成功后才清理 retired 与旧平铺 key）；`check-audit.mjs:701-709` 只测单 key 抛错回滚 | P2-中 | 配额临界时先释放旧代/退休 key 再写新代；回滚后可继续写；新增配额临界单测（模拟 localStorage 容量上限/临界） |

> 说明：以上为只读静态复核，未做运行态复现；行号对应 `0144506`。B7 保留空缺待确认。

#### 里程碑 M1（alpha.5）：数据安全、恢复与格式正确性（P2-高优先）

| 编号 | 任务 | 验收标准 |
| --- | --- | --- |
| C7 | `?editor` 直达/刷新 `songSet=null` fallback 时统一用 `suite`，按 `suiteSourceKind` 决定可写/禁用 | 直达编辑 A 难度保存后不会只剩当前难度/另存单难度项目 |
| C8 | 保存后清理 Rate 草稿校验 `writeJSON` 结果；草稿身份不再依赖可改的 name+rate | 保存失败草稿保留；改名草稿不复活成重复难度 |
| C9 | 编辑器内嵌设置「恢复备份/迁移存储」走未保存拦截 | 有未保存编辑时先提示/阻止重载或搬移；确认后才 reload/迁移 |
| C2/C10 | 快照/自动快照包含设计资源状态（audio/bg/video/removed 标记）与并发指纹；恢复期间锁定重复操作 | 恢复期间改资源不被覆盖；异步读取不产出混合快照 |
| C3/C4/D6 | 恢复旧快照清理多余 store/docHistory；`mapPatches` 等于基线即删槽 | 恢复删 Rate 后不永久 dirty；patch 改回原值不误报、不重写兄弟难度 |
| E4/C6 | 撤销栈：无变化不入栈、输入合并/防抖、数字输入清空瞬间不写 0/1 | 改名 20 字符只占 1 步；清空输入框不产生 0ms/1BPM 数据；Undo 历史不被冲掉 |
| F8 | `syncEditorClock` 不在 render 期改 ref（移到 layout effect/提交后） | 取消/丢弃渲染或同帧多渲染后时钟不短期错位；现有 325 条审计测试保持通过 |
| A13 | Rate 缩放同步处理 `4/5/6` 故事板事件与 Sprite/command 内部时间 | 带故事板谱面建 1.5× Rate 后动画时序同步 |
| A14 | 备份恢复改为完整还原语义并校验 `manifest.app` | 恢复后多余旧键不残留；manifest 不匹配时拒绝并提示 |
| A16 | `chartToOsuText` 时序红线/绿线按时间合并排序 | 导出文件时序点有序；回合解析不重排 |
| A11 | `.osz/.zip` 解压体积/条目/嵌套上限；资源缺失不静默回退到“唯一资源”；`.qua` 去引号 | 超限 zip 拒绝；A 缺音频时不挂 B 的音频；加导入回归 |
| A18 | 非 osu 来源项目导出 `.osz` 写 `[Events]` 背景、缺失资源提示 | 导出 zip 含背景/引用正确；缺失时可见 |
| G2 | 升级前备份失败提供只读逃生/导出入口，不再永久锁死启动 | 模拟 `before-<ver>` 不完备/磁盘只读：可进入只读恢复或手动导出，不无限中止 |
| G5 | 升级备份不随存储迁移复制（或设保留策略与迁移失败清理） | 迁移后新目录无旧 `upgrade-backups`；多代备份不无限膨胀 |
| G10 | 更新检查区分「解析失败/全部过滤」与「确实无更新」 | 过滤为空时显示“无法解析发布信息”；宽容匹配 `Ciel-Setup.exe`/`Ciel.exe` |
| G3/G4 | 升级备份移出同步 `ciel_store_load`（后台/异步）；rename 竞态复查 `.complete` | 大 store 启动窗口不卡顿；双开首次升级不误报 `store-backup` |
| B10（重建） | 桌面 external-change 后 `blocked` 永久化，提供“重新载入 / 导出内存数据 / 放弃”逃生口（见 §1.3） | 冲突后不必被迫重启；导出可用；补回归测试 |

#### 里程碑 M2（alpha.6）：交互、播放、性能与诊断（P2-中/低）

| 编号 | 任务 | 验收标准 |
| --- | --- | --- |
| F4 | 未就绪时先 seek 再播放：`play()` 接收 `startAtMs` 走 `pendingSeekMs` | 冷启动定位后播放从目标时间开始，不先从曲首出声再跳 |
| F5 | `MediaService.seek` 失败返回结果并通知 EditorShell，不无条件 `markSeek` | 模拟 seek 抛错：画面/时钟不锁到未成功的位置，原 pendingSeek 不丢 |
| F7 | 慢放键与 Rate 预览面板的 `playbackRate` 收口为单一派生源 | 慢放中打开面板预览再松开慢放：最终速率/面板显示一致 |
| F3 | 同音频队列上/下一首回绕重播或允许同集不同难度 | 单曲队列按“下一首”有明确行为，不无响应 |
| D10 | Relay `autoStart` 设置变化即时生效或文案明确“下次启动生效” | 运行中改设置后行为与文案一致；端口占用停止+提示（按 USAGE.md） |
| D12 | 自动切歌身份用 `setKey` 而非 `byFolder` 猜测 | 同名 folder 多来源自动切歌后高亮/PlayerBar/Relay 指向正确 |
| D4/D5/D11 | keepPitch 尊重 `keepPitchWhenSlowed`；关闭底部时间轴不跑技能计算；Rate 草稿读写先加载后写 | 对应设置实际生效；面板关闭无多余 MinaCalc；挂载首轮不覆盖已存草稿 |
| D8/D9 | App 分字段订阅/useMemo 稳定化；命令面板进入编辑器指向目标曲目 | 播放时 App 不再 ~4Hz 全树重渲；命令面板打开目标与高亮一致（D7 已修） |
| E6/E7/E8/E9/E10 | 取消永久 rAF 轮询（改播放/事件驱动）；波形对比行 key 含 rows.length/nextRed；设计页 rAF 按需；pointermove 仅目标变化才重绘；timing marker 排序缓存 + 用 id 隐藏 | 空闲帧率为 0；暂停编辑音符后波形行刷新；大谱 hover/拖动无 O(n) 全扫；同一时刻多时序点 SV 不再误隐 |
| E11 | 底部时间轴滚轮行为明确：恢复有效灵敏度或删除无操作 preventDefault/`deltaY===0` 分支 | 滚轮不再“吞事件无反应”；有明确文档/验收 |
| E5 | 音符拖拽/拉伸/放置长条加 `setPointerCapture`，失焦清理 grab/hold | 拖出画布再松开/失焦不丢失手势、不残留 ref |
| F10 | 底部时间轴波形按 `bucketMs/durationMs` 与 `graphDuration` 对齐（谱面尾长于音频时） | 波形峰与时间刻度错位消失 |
| F6/G12 | 波形缓存释放按消费者归属（或引用计数），`stats.waveformBytes` 正确 | 多消费者并发不互相中断；淘汰后字节数归零 |
| F9 | 统一 `enterEditor/exitEditor` 注释与实际（移除未用 `requestFocus/releaseFocus`） | 文档与代码一致，无死 API |
| A15/A17/A19 | SM 难度名读取 `meter`、description 空时处理重名；`mergeImportedSets` 大小写不敏感去重；Malody 校验 `meta.mode===0` 与键数上限 | 对应导入样本断言通过 |
| A12 | 马拉松音频拼接可取消、重采样抗混叠、缺段给出明确错误 | 取消立即停止；输出可闻无混叠；缺段错误含段名 |
| G6/G7/G8/G9/G11 | Debug 事件自增 id 不重挂载；`cachedRatings` 语义修正；About `failed` 重置/主页链接；检查更新按钮 `aria-busy`+防重入；设置页 busy 提升到页面级 | 对应界面/日志验收；无重入/焦点丢失 |
| B6/B8/B9 | 主线程同步 IO 后台化：`ciel_load_library`/`ciel_load_chart`/`ciel_open_chart_text`、`ciel_store_load`/`save`、`ciel_detect_bpm`/`ciel_store_relocate`（见 §1.3） | 大库/大谱面/大 store/长音频下 UI 不冻结；记录耗时；Rust/前端测试保持通过 |
| B11/B12 | Web 多键写批量事务；配额临界先腾旧代/退休 key 再写新代（见 §1.3） | 单测覆盖多键原子与配额临界腾位；多键操作不再逐键提交 |

#### 里程碑 M3（beta.1）：稳定化与跨用户验证

- 目标：P0/P1 无回归；P2 高优先清零、P2 中/低只允许有明确记录的延期项（并注明理由与工作区）。
- 真实使用 dogfooding：牧姐按日常流程用一周；每类反馈落到回归用例（Web 无头/节点脚本）或待办；不直接拿个人曲库做自动化测试。
- 关键路径桌面 E2E（隔离 `debug/Songs` + 临时数据目录，写回类先单文件备份后恢复）：
  - 保存写回 / 外部修改冲突 / 写入失败回滚重试 / 新增 Rate 命名与重扫去重；
  - 版本快照/恢复、自动快照、备份导出/恢复、升级备份与只读逃生；
  - 更换曲库目录失败回滚、迁移失败重试、exFAT/FAT32 回退；
  - 安装包真实安装/覆盖/卸载向导实机外观（人工点一遍）；
  - Relay（默认 `127.0.0.1:24050`，可配置端口/自启，占用停止提示）与 MMA 实测；端口冲突/自定义端口场景。
- 性能基线（记录数字）：启动到可用的秒数、打开大谱面（7K、多 BPM/SV）编辑帧耗时、空闲 rAF/FPS、内存峰值、播放时 React 重渲染频率；给 alpha.6 的优化项设回归阈值。
- 文档同步：README/USAGE/BUILD/WORKFLOW 与界面行为一致；4 个 i18n 文案入口同步（check-i18n）。

#### 里程碑 M4（1.0）：发布门槛

- 质量：P0/P1 连续 beta 周期零回归；`check-audit`/`check-core`/`check-formats`/`check-mapcheck`/`check-i18n`、`tsc`、`vite build`、Rust 单测、关键 E2E 全部通过；无非预期 data-loss 缺陷。
- 兼容：Windows 10/11 x64 + WebView2 Runtime（记录最低支持版本）；安装包在干净机器（或干净用户配置）安装/升级/卸载通过；旧数据（单文件/多代/自定义数据目录）升级路径通过并保留 `upgrade-backups`。
- 发布工程：MSVC 本地与 Actions 产物行为一致；tag `v1.0.0` 触发 `Windows release`，CI 上传 `Ciel-Setup.exe`；确认是否改正式版（非 prerelease）与发布说明；决定是否引入代码签名（未签名会有 SmartScreen 提示，需牧姐确认）；更新检查能识别正式版。
- 文档/许可：README 安装/升级指引、USAGE 数据备份与回滚、BUILD 工具链基线、LICENSE 检查。
- 决策项（需牧姐确认）：1.0 的功能冻结范围（是否包含 1.1 的想法）、是否加自动更新/签名、是否把 Web 版列入支持范围（目前仅开发/预览）。

## 2. 分阶段里程碑一览（alpha.4 → 1.0）

| 阶段 | 主题 | 进入条件 | 退出/验收 |
| --- | --- | --- | --- |
| **alpha.4**（当前待发布） | MSVC 构建统一后的首个发布 | `npm run build:desktop`、`npm run build:installer` 本地通过；`check-toolchain.mjs` 与 `--binary` dumpbin 检查通过；文档/门禁通过 | 推送 `main`（0144506 已提交未推）；打 `v1.0.0-alpha.4` 标签并推送，Actions `Windows release` 成功产出并上传 `Ciel-Setup.exe`；更新检查可发现该版本 |
| **alpha.5** | 数据安全/恢复/格式正确性 | alpha.4 发布；M1 任务进入开发 | 1.1 的 P0/P1 复核表全过；M1 的 P2-高全部关闭并有回归；L2 全门禁通过；桌面关键 E2E 通过 |
| **alpha.6** | 交互/播放/性能/诊断 | alpha.5 发布；M2 基本完成 | M2 关闭或明确延期；性能基线相对 alpha.5 不回退且空闲 rAF 明显改善；L2 + 相关 E2E 通过 |
| **beta.1** | 稳定化与真实使用验证 | P0/P1 清零；M3 检查表完成 | dogfooding 无 P0/P1；安装/升级/卸载与数据路径 E2E 全过；文档同步；已知问题清单公开 |
| **1.0** | 正式发布 | beta 周期（建议 ≥1 个完整测试周期）无 P0/P1 回归 | M4 发布门槛全部满足；牧姐确认可发正式版 |

## 3. 验证与发布流程（以新版 AGENTS/WORKFLOW/BUILD 为准）

### 3.1 每次改动前

```powershell
cd Ciel
git status -sb; git log -1 --oneline; node -p "require('./package.json').version"
```

- 核实源码版本、Git 标签、本地 exe 三者可能不同；保留其他会话修改；版本号唯一来源 `package.json`。
- 提交/推送仅在明确授权时进行：按路径 `git add`（禁 `-A`）、`git diff --check` 并自审；作者 `ColumbinaNeko <285763582+ColumbinaNeko@users.noreply.github.com>`；不 force push。

### 3.2 分层验证（L1→L2→L3）

| 层级 | 何时 | 命令 |
| --- | --- | --- |
| L1 改动面 | 每次改代码 | `npx.cmd tsc --noEmit`；相关 `node scripts/check-audit.mjs`；Rust 改动用 `cargo test --manifest-path src-tauri/Cargo.toml --release` / `crates/ciel-bpm` |
| L2 完整门禁 | 代码冻结后一次 | `check-audit`、`check-i18n`、`check-core`、`check-formats`、`check-mapcheck`、`npx.cmd vite build`；Rust 改过再跑完整 Rust 测试 |
| L3 端到端 | 仅验证本次用户可见行为 | Web：`npm run dev:web`(5174) 或 `npm run preview`(6767)，先确认同源 `/api/info` 的 `root` 为 `debug/Songs`，无头浏览器用独立临时 profile；桌面：仅用 `debug/Songs` 夹具 + `CIEL_DATA_DIR`/`CIEL_CACHE_DIR`/`WEBVIEW2_USER_DATA_FOLDER` 临时目录，启动后核对曲库根严格等于 `<repo>/debug/Songs` |

- 记录每条测试的实际结果/数量；未跑过的验证不写“通过”。写回/删除类 E2E 先备份单个 `.osu`/资源、测后恢复；不碰个人曲库；游戏时不启动桌面实例。

### 3.3 构建（MSVC，本地与 Actions 共用 `scripts/msvc.cmd`）

- 工具链基线：Node 24.18.0、npm 12.0.2、Rust `1.100.0-x86_64-pc-windows-msvc`（`rust-toolchain.toml`）、VS 2022 MSVC v143 + Windows SDK（建议 10.0.26100）。
- 禁止：加 MinGW 路径、手工复制 Loader DLL、强制结束应用。**不要绕过工具链检查直接调用打包脚本。**
- 命令：
  - 单 exe：`npm run build:desktop` → `src-tauri/target/release/ciel.exe`（报告路径/大小/耗时）；`build.cmd` 是同一入口（先请求关闭当前项目旧程序、输出日志与计时）。
  - 完整安装包：`npm run build:installer`（= build:desktop + bundle:installer）→ `src-tauri/target/installer/release/bundle/nsis/*-setup.exe`。
  - 仅改安装界面且已有**同版本 MSVC** 程序时：`npm run bundle:installer`。
- 剥离检查：`scripts/check-toolchain.mjs --binary` 跑 dumpbin，若 exe 依赖 `WebView2Loader.dll` 或 MinGW 运行库则失败（MSVC 下 Loader 应静态链接）。`webview2-com-sys` 的 Loader DLL 打包回退逻辑见 `scripts/bundle-installer.mjs`（仅用于安装包载荷）。

### 3.4 升版与发布

- 升版：`npm version --no-git-tag-version <版本号>`（同步 `package-lock.json`、两个 crate 的 `Cargo.toml`/`Cargo.lock`），再 `node scripts/sync-version.mjs --check`；仅升版不提交、不打 tag、不发布。
- 发布：tag 必须严格等于 `v<package.json version>`；推送 `v*` tag 触发 `.github/workflows/release.yml`（`windows-2022`，按 `rust-toolchain.toml` 使用 MSVC；`npm ci` → `npm run build:installer` → 以 `Ciel-Setup.exe` 创建 GitHub Pre-release，说明“这是一个测试版本。”）。也支持 `workflow_dispatch` 指定已存在 tag。
- 发布前检查：tag 指向的提交含当前修复与 `package.json` 版本一致；**重跑旧 tag 不会带入 main 上的新修复**；先不要手动建 release（workflow 会 `gh release create`，已存在会失败）；发布后核对 Release 资产是否为 CI 产物且包含 `ciel.exe`（MSVC，无 WebView2Loader/MinGW 动态依赖）+ 内嵌静态 Loader。
- 当前待办：`0144506` 仍在本地 `main`（ahead 1 未推送）；`v1.0.0-alpha.4` 未打 tag，属于 alpha.4 里程碑范围。

## 4. 风险与依赖

| 类别 | 风险/依赖 | 缓解/触发条件 |
| --- | --- | --- |
| 工具链 | Rust `1.100.0`、Node 24.18.0、npm 12.0.2、VS 2022 MSVC + SDK 任意升级都会改变产物；本地与 CI 补丁/SDK 可能不同，不保证逐字节一致 | 按 BUILD.md 同步升表/版本文件；升级后分别验证桌面构建与安装包；检查 dumpbin 依赖与安装包实装 |
| CI | `windows-2022` runner 预装环境变化、npm/rustup 首次下载耗时；workflow 未缓存 cargo 依赖（历史运行约 5–7 分钟，timeout 45 分钟） | 每次发版前看 CI 日志；必要时用缓存或锁定 runner 镜像说明；发布后确认 `Ciel-Setup.exe` 来自 Actions |
| 安装/分发 | 未做代码签名 → SmartScreen 警告；NSIS 首次构建需联网下载 | 在 1.0 决策项里确认是否签名；安装向导真实外观/覆盖安装需人工验收 |
| 数据安全 | 写回原曲库、升级备份、迁移、快照恢复仍是高风险路径；审计为静态审查，多依赖真实运行态验证 | 高风险改动必须独立复审；写回类 E2E 先备份夹具；P0/P1 复核表未过不得发 alpha.5 |
| 并发/存储 | B1 以 generation token 防覆盖；双开、崩溃中断、磁盘满、exFAT/FAT32/网络盘行为需实测 | alpha.5 的 B1/B3/B5 验收；失败展示与重试语义保持可恢复（不永久 blocked） |
| 架构债 | 巨型文件与耦合（ManiaEditor ~3.8k 行、EditorShell ~1.9k 行、main.rs ~2.2k 行；媒体单例、三套键盘/多份身份事实） | 不在 alpha 阶段做无谓重构；优先修 P2 + 补回归；1.0 后再评估拆分，拆分前先有行为回归网 |
| 测试 | 很多 P2/格式项只有静态结论；现无完整桌面 E2E 自动化；Rust 单测需 MSVC 环境 | 按 M1/M2/M3 验收逐条补回归；本次调研未跑 Rust 单测/桌面 E2E，已如实记录 |
| Relay/兼容 | 仅实测过 MMA；接口范围有限（无 commands、成绩等）；默认端口 24050，端口占用即停止 | 在 beta 前回归默认/自定义端口与自启；文档说明只读本地、`file://` Origin 拒绝 |
| 需求/范围 | 1.0 的功能冻结范围、是否加签名/自动更新、Web 版定位未定 | M4 决策项由牧姐确认；路线图中的 P2 优先级可据此调整 |

## 5. 建议的执行顺序（接下来）

1. **alpha.4 收尾（马上）**：本地 MSVC `build:desktop`/`build:installer` 已验证产物后，推送 `0144506`；打 `v1.0.0-alpha.4` 并观察 Actions MSVC 构建与发布结果（这一步需牧姐明确授权 push/tag）。
2. **alpha.5 启动**：先补 1.1 的 P0/P1 复核表（B1/B3/B5/D2/D3/A1–A9），过程中把真实缺口先加回归；随后按 M1 表逐项修 P2-高，一提交一问题、各自带测试。
3. **alpha.6 启动**：按 M2 表推进，优先 E6/E8/E9（空闲耗电）、D8（4Hz 重渲）、F4/F5（seek/起播）、F8（render 期改 ref），再其余。
4. **beta.1 前**：跑 M3 全量检查表与真实安装/升级/卸载演练；dogfooding 反馈入账。
5. **1.0 前**：牧姐确认 M4 决策项（签名/更新/范围），改正式发布流程，完成发布 checklist。

## 6. 本轮补缺事项（待确认）

- **B6–B12 缺口（P2 计数 = 51 + 7 才等于 58）**：详见 §1.2.1。
- **B6–B12 原文找回结果（本轮）**：`old/reviews/Ciel/CIEL_BUG_AND_COUPLING_AUDIT.md` 是 2026-12-22 的旧审计（2cb166b 基线），与本次 82 条无关；docs 中没有 B6–B12 原文。已按源码在 §1.3 重建 7 条候选（B7 无原文依据、标“待定”），**待牧姐决定：接受重建 / 指派 B7 的方向重查 / 继续找原文**。
- **路线图文档自身**：目前是 `Ciel/docs/ROADMAP.md` 的新增未跟踪文件（未提交）；是否纳入版本库、是否在 `AUDIT-2026-12-30.md` 顶部加“B 组 7 条未列”提示，等明确授权后再做。
- **alpha.4 发布**：`main` 领先 `origin` 1 个提交（`0144506` 未推送），且没有 `v1.0.0-alpha.4` 标签；推送/tag/发布需牧姐明确授权。
- **验收方式约定（补入各任务验收的可执行口径）**：
  - 纯逻辑/格式/存储：写成 `scripts/check-audit.mjs`、`check-core.mjs`、`check-formats.mjs` 断言或 Rust `cargo test`（`src-tauri/src/main.rs` 的 `mod tests`、`crates/ciel-bpm`）；
  - UI/交互：Web 预览（`dev:web` 5174 / `preview` 6767，先确认 `/api/info` 的 `root=debug/Songs`）+ 无头浏览器（独立临时用户目录）或桌面隔离夹具（`--songs debug/Songs` + `CIEL_DATA_DIR`/`CIEL_CACHE_DIR`/`WEBVIEW2_USER_DATA_FOLDER` 临时目录，启动后核对曲库根）；玩游戏时不启动桌面实例；
  - 仅人工可验（安装向导外观、真实 U 盘/exFAT、SmartScreen、干净机安装、真实写回）：写入人工 checklist，记录环境/步骤/截图路径/执行人与日期；未执行就标“未跑”。
- **任务间依赖提醒**：F8（render 期改 ref）影响时钟/seek 相关行为，建议与其他 EditorShell 修补同批或先行；C7/C8 与 C9/E4 同属 EditorShell 状态与草稿路径，建议同一迭代；G2/G5/G3/G4 都动升级备份/迁移路径，依赖顺序建议 G3/G5（后台化、迁移不复制备份）→ G2/G4；A11/A12 改导入/拼接，先补 zip/音频夹具测试；E4 的撤销栈改动需覆盖所有调用 `pushUndo` 的路径。
- **修正记录**：初版草稿曾把 **A10** 与 **D7** 列为待办，第二轮抽查源码确认它们已被后续提交修复（见 §1.2.2），已从 M1/M2 移出。第三轮已把剩余 15 条“待核实”全部核对完（§1.2.3，全部仍存在）；路线图正文 51 条 P2 现已全部有结论（2 条已修 + 49 条仍存在），仅 B 组 B7 维持“待定”、B6–B12 为源码重建（§1.3）。

---

### 附：本文核实过的命令基线（2026-12-30）

```text
tsc --noEmit                 : exit 0
node scripts/check-audit.mjs : 325 passed, 0 failed
node scripts/check-core.mjs  : 40 项通过, 0 失败
node scripts/check-formats.mjs : 72 passed, 0 failed
node scripts/check-mapcheck.mjs: 13 passed, 0 failed
node scripts/check-i18n.mjs  : 15 passed, 0 failed
```

未执行：`vite build`、Rust 单测（需 MSVC 环境）、桌面/安装器 E2E。本文为只读调研草案，修复状态以当前源码复核为准。

---

## 7. M1/M2 实现进度记录（2026-12-30，未提交）

- **状态**：M1、M2 全部任务已实现（当前工作树，未提交、未推送）。
  - M1 全部：C7/C8/C9/C2/C10/C3/C4/D6/E4/C6/F8/A11/A13/A14/A16/A18/G2/G3/G4/G5/G10/B10。
  - M2 全部：F4/F5/F7/F3/D10/D12/E10/E11/E5/F10/F6/G12/F9/A15/A17/A19/A12/G6/G7/G11/B6/B8/B9/B11/B12。
- **复审结论**：risk-reviewer 的 store load/save/relocate 并发阻塞、ui-reviewer 的 F10（Rate≠1 波形时间轴）阻塞均已修复，并连同相应建议完成回归与复核；结论：可合入。
- **最终验证基线（2026-12-30，未提交工作树）**：
  - `npx.cmd tsc --noEmit`：exit 0
  - `node scripts/check-audit.mjs`：474 passed / 0 failed
  - `node scripts/check-i18n.mjs`：15 passed / 0 failed
  - `node scripts/check-core.mjs`：48 passed / 0 failed
  - `node scripts/check-formats.mjs`：78 passed / 0 failed
  - `node scripts/check-mapcheck.mjs`：13 passed / 0 failed
  - `npx.cmd vite build`：成功
  - `cargo test --release`：24 passed / 0 failed
  - **未跑**：桌面/Web 运行态 E2E；未重编 `ciel.exe` / 安装包。
- **待牧姐授权的收尾项**：
  1. 提交（`git commit`）；
  2. 推送 `main`（`git push`）；
  3. 版本号：已按牧姐指示升至 `1.0.0-alpha.5`（`npm version --no-git-tag-version 1.0.0-alpha.5`，同步检查通过，未提交）；alpha.5 之后直接进入 beta，不再有 alpha.6；
  4. 打 tag / 发布；
  5. 隔离桌面 E2E（启动前先确认牧姐没在玩游戏）。
- **提交提醒**：按改动路径 `git add`，不要 `git add -A`；须包含未跟踪的 `editor/lib/playbackRate.ts` 与 `docs/ROADMAP.md`（以及本次其他新增未跟踪文件：`app/StorageEscapeBanner.tsx`、`main/mapping/zipGuards.ts`）。

> 上方附录的检查数字是 2026-12-30 只读调研时的旧基线；实现后的最终基线以本节为准。
