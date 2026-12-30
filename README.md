<div align="center">
  <img src="public/ciel.png" alt="Ciel" width="128" />

  # Ciel

  **本地优先的 osu!mania 曲库管理与谱面编辑器**

  浏览曲库、试听收藏、编辑 4K/7K 谱面，也能管理时序、生成变速难度与转换格式。
</div>

---

## 快速使用（推荐）

Ciel 是面向 osu!mania 玩家和谱师的本地桌面工具：读取本机 osu! 的 `Songs` 曲库，用来看谱、听歌、改谱和转换格式。桌面版基于 **Tauri 2 + React + TypeScript**，另有一套供开发与预览的 Web 版。曲库、项目与设置都保存在本机，不需要账号，也不依赖云端服务。主界面左侧栏的「关于」可查看当前版本并打开 GitHub 仓库。

### 运行

1. **系统要求**：Windows 10/11，需要 WebView2 Runtime（Windows 11 自带；Windows 10 通常随 Edge 已安装）。
2. 从 [GitHub Releases](https://github.com/ColumbinaNeko/Ciel/releases) 下载并运行 **Ciel-Setup.exe**，安装到当前 Windows 用户。自己编译的单文件版可直接运行 ciel.exe。
3. **选择曲库**：第一次打开若曲库为空或提示失败，点曲库标题右侧的「更换目录」，选中你的 osu! `Songs` 文件夹（例如 `C:\Users\<你>\AppData\Local\osu!\Songs`）；选一次后会记住。想先用仓库自带的测试谱面试手，可以选 `debug/Songs`（三套：Theoi、AIZO、How To Play Jumpstream）。
4. 目前没有代码签名，首次运行可能被 SmartScreen 提示，选择「仍要运行」即可。

### 能做什么

**曲库**

- **多视图浏览**：谱面集、艺术家、歌单、最近播放、最近编辑；支持搜索、键数/收藏等筛选、多种排序与列表/紧凑/网格布局。
- **本地曲库扫描**：读取本地 osu! `Songs` 目录；Rust 后台线程分批扫描并缓存结果，启动直接读缓存，手动「重新扫描」时按文件指纹做增量刷新。
- **播放**：试听、进度拖动、音量与倍速；顺序播放、列表循环、单曲循环，播放队列跟随当前可见列表。同一套谱面的多个音频可分别作为曲目播放。
- **整理与记录**：收藏、歌单与歌单详情；最近播放（按音频去重）和最近编辑；右侧检查器快速查看曲目信息。
- **曲库导入**：可直接拖入 `.osu` 文件；支持切换曲库目录并记住上次选择。

**谱面编辑器**

- **三个工作视图**：
  - **编辑**：mania 画布、音符工具与底部时间轴/播放控制；
  - **设计**：替换或移除曲目背景、音频、视频，并预览设计效果；
  - **时序**：时序点列表、BPM 测量、节拍器、预览时间与波形/时间轴校对。
- **写谱工具**：Note / Hold（长条）、选择与放置工具、矩形框选、Shift 叠选、拖动/微调、批量工具（镜像、倒转、缩放、位移等）。
- **网格与吸附**：分度设为 0 时隐藏网格，仍可按上次分度吸附。选择「自由」才会关闭吸附，网格可继续显示。
- **变速难度（Rate）**：基于原谱创建不同倍率的难度；试听支持 25/50/75/100% 速度，可保持音高。
- **撤销/重做与版本**：每个文档维护编辑历史；版本快照覆盖整套项目，可手动或定时创建并恢复；支持关闭/返回时的未保存保护。
- **参考模式**：选择另一难度作为只读参考并排查看，也可交换当前与参考位置。
- **书签与检查**：时间点书签与跳转、谱面检查、PP 计算。
- **技能分布**：4K、6K、7K 使用 MinaCalc 分析。图例百分比表示各技能主导的有效时长占比，空白段不计入。悬停查看主次技能和各项 MSD，点击柱子跳转。
- **编辑器外观**：在「设置 → 图形」选择自动强调色，编辑器会从谱面背景取色。灰度图或无法取色时使用默认蓝紫色，也可手动固定颜色。
- **BPM 辅助检测（桌面版）**：从当前音频估算整首单一 BPM 与 offset，或给定 BPM 只测 offset；结果先预览，确认后才应用到红线。适合整首节拍稳定的曲目，变速/多 BPM 仅作参考。
- **故事板预览**：编辑器合并曲库中当前难度的 `.osu` 事件和曲目目录下按文件名排序的首个 `.osb`。在「设计」中开关预览，跟随播放和时间轴跳转。支持图片、序列帧、移动、旋转、缩放、淡入淡出、染色、翻转、加法混合和循环。默认预览通过状态，暂不执行触发器或故事板音效。仅供预览，不编辑或打包外置故事板。
- **设计资源持久化**：替换的背景、音频、视频随曲目保存并在重新打开时恢复；以 set 为单位作用于整套谱面。
- **保存**：桌面端确认来源后，将谱面和替换的资源一起写回原曲目目录，新增 Rate 难度单独生成文件。检测到外部修改时会停止写回，写入中途失败会尝试回滚。Web 版、本地项目或无法确认原曲库时保存为本地项目。保存前请查看弹窗中的目标位置。

**项目与格式**

- **项目页**：新建项目、导入谱面包、把多套谱面合成一套，或按时间轴拼接成马拉松谱面。
- **导入**：`.osu`、`.osz`、StepMania `.sm`、Quaver `.qua`、Malody `.mc`，以及项目级 `.mcz` / `.qp` / `.zip`。
- **导出**：`.osu`、`.osz`、StepMania `.sm`、Quaver `.qua`、Malody `.mc` 等，可导出整套谱面的多个难度。

### Ciel Relay（桌面版）

通过本地端口向第三方工具提供谱面数据。

在主界面左侧栏点击 `Relay` 即可开启或关闭。曲库中共享当前选中的难度，进入编辑器后同步当前谱面、背景和未保存的修改。切换页面不会关闭服务。

在「设置 → 通用 → Ciel Relay」中可调整两项设置。

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 启动时自动开启 | 关闭 | 下次启动 Ciel 时生效。侧栏开关仅控制当前会话。 |
| 监听端口 | 24050 | 输入 1–65535 的整数，按 Enter 或移开焦点确认。运行中修改会重启监听。 |

Relay 只监听一个本机端口。端口被占用时，服务会停止并提示，不会自动改用其他端口。释放端口或修改设置后，点击侧栏开关重试。

**连接 MMA**

使用默认端口时，退出 tosu 和 osu! 后开启 Relay，再启动原版 MMA。MMA 默认连接 `localhost:24050`。使用自定义端口时，将 MMA 的 `wsEndpoint` 改为 `127.0.0.1:端口号`。Relay 实现了部分 tosu 接口，目前已用 MMA 前端验证。

**接口范围**

- `ws://<host>/websocket/v2`：约每 90ms 推送一次 tosu v2 格式的状态帧；`GET /json/v2` 取同一份 JSON。
- `GET /files/beatmap/file`：当前 `.osu` 文本（编辑器里是内存中未保存的版本）；`GET /files/beatmap/background`：当前背景的 JPEG 预览（缩到 1280×720 以内）。
- 内容只覆盖选图/编辑场景的谱面信息：歌名、难度、对象数、时序时间、实时播放位置、背景等。不提供成绩、判定、音频文件或远程控制；tosu 的 `/websocket/commands` 命令通道没有实现（MMA 会去请求它，控制台里会有个 404，但不影响读谱）。
- 只监听 `127.0.0.1`；带 Origin 的浏览器请求只放行本机 http(s) 页面，`file://` 页面会被拒绝。开启期间本机其它程序能读到你当前打开的谱面，不共享时请关掉。

### 数据与备份

- **本地优先**：桌面版数据和设置默认位于 `%APPDATA%\app.ciel.desktop\ciel_data\`，可在「设置 → 通用 → 存储与备份」修改位置。Web 版保存在浏览器本地。
- **事务式桌面持久化**：保存时先写入完整的新数据代并校验，再切换指针；保留最近几代，减少写到一半损坏数据的风险。
- **备份**：设置页可导出/恢复 `ciel-backup-YYYYMMDD.zip`，包含 Ciel 的设置、收藏、歌单、本地项目、书签、版本快照与预设等。

---

## 更新 Windows 版

在「关于 → 检查更新」手动查询 GitHub 最近 30 条发布记录，包括带 `Ciel-Setup.exe` 或旧版 `Ciel.exe` 的测试版。检查不会上传谱面或本地设置，也不会自动下载或运行程序。

1. 在「设置 → 通用 → 存储与备份」确认实际数据路径，导出备份。原曲库和外部媒体请另行备份。
2. 保存编辑并正常退出 Ciel。安装版直接运行新版安装包覆盖更新。旧单文件版首次切换请手动从 Releases 下载安装包。同一 Windows 用户下两种版本共用数据位置配置。
3. 启动新版，核对存储路径、曲库和本地项目。若使用自定义目录，请保留 `%APPDATA%\app.ciel.desktop\storage-location.json`（位置配置）以及实际的 `ciel_data` 目录（数据）。配置里的 `baseDir` 指向它的父目录。通过 `CIEL_DATA_DIR` 启动时，该变量直接指定数据根，优先级最高，更新后也要沿用。
4. 盘符变化、外接盘离线或权限不足时，先恢复原路径再重试。不要删除位置配置或创建空目录代替旧数据。换电脑时需另行迁移数据与位置配置，或在新环境恢复导出的备份。

### 升级保护与恢复

桌面版检测到上次写入的应用版本不同或旧存档未记录版本时，会在载入已有数据前创建 `<实际数据根>\upgrade-backups\before-<新版版本号>\`。每个目标版本保留第一份快照。快照不含外部曲库和缓存，不随日常存档轮换清理。首次空库不生成快照。备份失败或发现不兼容的格式时会停止启动。

自动快照是文件夹，不能当作 ZIP 导入。优先用设置中的手动 ZIP 备份恢复。若需从自动快照恢复，先退出 Ciel，将带有 `.complete` 的快照复制到数据根以外，另存整个现有数据根。将快照内容复制到原路径下的空 `ciel_data` 目录，保留 `meta.json` 和子目录结构（旧单文件存档则保留 `ciel-data.json`）。用兼容版本启动并核对数据。不要直接覆盖已有的 `manifest.json` 和 `generations`，否则应用会优先读取原存档。

## 开发

### 技术栈

| 层 | 选型 |
| --- | --- |
| 桌面壳 | Tauri 2（Rust），无边框窗口、原生对话框 |
| 界面 | React 18 + TypeScript 5.6 + Vite 6，手写 CSS 与设计 token |
| 音频与播放 | Web Audio / `<audio>` 封装，全局唯一 MediaService |
| 曲库与格式 | Rust 后台扫描、缓存与文件读取；前端解析/序列化 osu!、StepMania、Quaver、Malody |
| BPM 检测 | `crates/ciel-bpm`：Symphonia 解码 + rustfft 的独立 Rust 实现 |
| 数据打包 | JSZip、js-yaml |
| 运行平台 | Windows 10/11 桌面版（需要 WebView2 Runtime）；Web 版供开发/预览 |

### 环境要求

- Node.js 18+（建议 20 或 22+）
- Rust 1.77.2+ 与 Windows 上 Tauri 的构建依赖（WebView2；MSVC 或 MinGW 工具链均可）

### 安装与启动

```bash
npm install

# Web 开发版（Vite dev server，默认 http://localhost:5174/）
npm run dev:web

# 桌面开发版（Tauri dev）
npm run dev:desktop
```

仓库自带三套测试谱面。Web 开发服务器和预览服务器通过 Vite 读取 `debug/Songs/`，无需配置个人曲库。测试与数据隔离步骤见[开发与验证流程](docs/WORKFLOW.md)。

### 开发版诊断

通过 `npm run dev:web` 或 `npm run dev:desktop` 启动，在「设置 → 调试」查看本次会话。复现前可清空记录并插入标记，复现后复制报告或导出 JSON，附上复现步骤和预期结果。事件时间使用 UTC，跳转位置使用音频毫秒。

最近 100 条事件仅驻留内存，包括播放状态变化、定位、未捕获异常、未处理的 Promise 拒绝和部分应用警告。报告省略原始错误消息、曲名和本机绝对路径，不自动上传。原生 Rust 崩溃需另查终端。正式构建和 Vite 生产预览不启用此功能。

### 构建

```bash
npm run build          # 类型检查 + 构建 Web 前端到 dist/
npm run build:desktop  # 桌面 release → src-tauri/target/release/ciel.exe
npm run build:installer  # 编译单文件版并生成 NSIS 安装包
```

本地默认只生成单个 ciel.exe。安装包使用独立副本，输出到 `src-tauri/target/installer/release/bundle/nsis/`。GitHub Release 只发布安装包。

### 测试与检查

```bash
npm run check:core      # 核心逻辑、队列、MediaService
npm run check:formats   # osu!/SM/Quaver/Malody 解析与序列化
npm run check:mapcheck  # 谱面检查
npm run check:i18n      # 中英文案完整性与引用
node scripts/check-audit.mjs  # 审计回归
npx tsc --noEmit
npx vite build

# Rust 单测
cargo test --manifest-path src-tauri/Cargo.toml --release
cargo test --manifest-path crates/ciel-bpm/Cargo.toml --release
```

### 项目结构

```text
Ciel/
├─ app/                应用入口、外壳、主题与 i18n、设置存储门面、窗口控制
├─ editor/             编辑器界面、画布、时间轴、编辑状态、版本与设计/时序视图
│  ├─ features/         画布 ManiaEditor、底部时间轴、面板与各种工具
│  ├─ hooks/            时钟、快捷键、波形、节拍器等 React hooks
│  ├─ lib/              解析、序列化、几何、时序、评分、预设、导出等纯逻辑
│  └─ styles/           编辑器样式
├─ main/               曲库与设置界面、播放器、检查器、项目页（合谱/马拉松/导出）
├─ media/              MediaService 与播放队列
├─ shared/             备份、格式转换、设置 schema 等跨模块代码
├─ src-tauri/          Rust 桌面壳：扫描、缓存、文件读写/写回、资源协议、BPM 检测
├─ crates/ciel-bpm/    独立 Rust BPM/offset 检测 crate
├─ scripts/            校验脚本与构建辅助
├─ debug/              测试曲库、夹具与诊断工具，临时截图目录已忽略
├─ public/             图标与静态资源
└─ docs/               开发与审核流程等工作文档
```

更多开发约定见 [开发、验证与审核流程](docs/WORKFLOW.md)。

---

## 许可证

[MIT](LICENSE) © 2026 ColumbinaNeko
