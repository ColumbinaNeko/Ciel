# Ciel 开发、验证与审核流程

目标：先定位根因，再用最小改动一次做对；复用现有测试资产，避免重复编译和重复验证；每次交付留下可审计证据。

## 1. 现有测试资产（直接复用，不另造临时库）

Web 界面回归时，先确认同一开发或预览地址的 `/api/info` 返回 `root` 为 `debug/Songs`。浏览器自动化使用系统临时目录下独立的用户配置目录，避免 Vite 监听 Edge 正在锁定的 Cookies 文件。关闭测试浏览器后只清理本次创建的目录。截图仍放在 `debug/screenshots/`。

- **个人曲库与测试完全分开**：`E:\local_data\osu!\Songs`（或牧姐当前配置的曲库根）是她自己用的真实曲库，**不是测试夹具**；测试禁止指向、扫描、写回或清理它。只有牧姐明确要求迁移/修复她的数据时才允许操作，并先备份。
- **曲库夹具**：`debug/Songs/` 是仓库自带的独立测试曲库，已有 3 套可直接用的谱面（Theoi、AIZO、How To Play Jumpstream），含音频/封面/多难度；测试只用它，不碰个人曲库，禁止每次复制整套曲库。
  - 桌面启动示例（在 `Ciel/`）：`ciel.exe --songs <repo>\debug\Songs`。
  - 写回/删除类 E2E 先备份将改动的单个 `.osu`/资源，测试后恢复原样；不改其它夹具，不把夹具写入提交。
- **格式/导入夹具**：`debug/fixtures/{osu,sm,mc,qua}`、`debug/ciel-main-fixtures/*.osu`。
- **脚本测试**：`scripts/check-audit.mjs`、`check-i18n.mjs`、`check-core.mjs`、`check-formats.mjs`、`check-mapcheck.mjs`；Rust 单测在 `src-tauri/src/main.rs` 的 `mod tests`。
- **隔离桌面数据**：用 `CIEL_DATA_DIR`、`CIEL_CACHE_DIR`、`WEBVIEW2_USER_DATA_FOLDER` 指向 `debug/` 下临时目录，必要时加 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` 供 CDP 验证；启动后先通过 `ciel_library_info`/界面确认曲库根严格等于 `<repo>/debug/Songs`；若变成牧姐个人曲库或其它路径，先停下修隔离，禁止继续跑写回/保存测试。数据根隔离读取不继承个人 AppData 旧单文件配置。
- **临时脚本/截图**：统一放 `debug/`，文件名用 `e2e-*` / `inspect-*` / `peek-*`；完成后删除脚本、临时数据目录、结束测试进程与后台 job。不要提交临时截图，不要动 `debug/` 下历史未跟踪文件。

## 2. 标准工作流

1. **读最少上下文**：只读当前任务相关的 `AGENTS.md` 顶部、README、测试入口与目标模块；用 `grep`/`glob`/`read` 定点查，禁止全盘递归搜索、禁止反复通读超大文件。
2. **确认根因与验收**：用一句话写清用户可见现象、真实落点/触发条件、影响范围（桌面/Web、只读/可写）、验收断言；优先在现有测试或静态断言中加一条会先失败的回归。
3. **小步实现**：一个提交只做一个独立问题，包含对应测试；最小改动、不顺手重构；前端改动用 tsc/Vite 增量验证，**Rust 改动集中完成后再编译/测试**；需要写回用户数据或迁移时先备份，设计可回滚。
4. **分层验证（不逢小改就跑全套）**：
   - L1 改动面：`npx.cmd tsc --noEmit`；相关 `check-audit.mjs`；Rust 改动用 `cargo test --release`。
   - L2 完整门禁：仅在代码冻结后跑一次：audit、i18n、core、formats、mapcheck、`npx.cmd vite build`；Rust 改过再跑完整 Rust 测试。
   - L3 端到端：只验证本次用户可见行为，复用上面的夹具，记录真实数值/断言结果；不要对无关改动重复跑桌面 E2E 或重启用户应用。
   - 每条测试记录实际结果与数量；失败先定位，不靠重复跑碰运气。
5. **桌面 release**：先在代码冻结后确认需要重编才编（改过 Rust/Tauri/前端打包才需要）；编译前结束 `ciel.exe`；`npx.cmd tauri build --no-bundle` 只跑一次，记录 exe 路径、大小、时间。只为看 JS/文档或跑单个前端测试不重编 release。
6. **提交**：按路径 `git add`（禁止 `git add -A`），`git diff --check` 后提交；提交完成确认 `git status --short` 只剩已知未跟踪截图；更新 `AGENTS.md` 顶部当前提交与简短的根因/验证/产物记录。

## 3. 审核流程（搜索后的落地版）

参考公开实践：Google Engineering Practices（小 CL、自查、持续改进）、Addy Osmani 的 AI coding workflow（计划先行、小步迭代、测试内建、人复核）、腾讯云开发者社区《代码评审流程应该是怎样的？》（提交前自检→PR→静态/测试门禁→多维审查→反馈处理→合并后监控）。落到本项目：

### 3.1 提交前作者自审（每次必做）

- 通读自己的 `git diff`，确认改动只覆盖本问题、无调试代码/TODO/无关格式化/死代码。
- 逐项核对：功能正确性、边界与错误路径、数据/文件安全（路径校验、回滚/备份）、i18n 中英文同步、测试是否真的覆盖回归、README/AGENTS 是否需同步。
- 核对提交说明：祈使句短标题写清做了什么与为什么；小且自包含；测试与实现一起提交。
- 高风险项未自审完不提交：先看失败场景和回滚路径，再下结论。

### 3.2 风险分级复审

- **低风险**（纯文案/样式/独立 helper）：自审 + L1/L2 即可。
- **中风险**（交互、键盘作用域、播放/队列、选择逻辑）：加对应 E2E 或数据回归；确认现状与预期一致。
- **高风险**（持久化/数据目录/写回或删除用户文件/备份恢复/跨模块协议/Rust 命令与权限）：必须加一轮**独立复审**：用另一上下文/子代理或重新从需求与 diff 出发，核对“需求→改动→风险→测试”，重点查越界写入、符号链接/路径穿越、失败回滚、迁移是否覆盖已有数据、未验证限制；发现的问题逐条验证，不盲改。必要时先向牧姐说明预期与备份方案。

### 3.3 门禁与收尾

- 自动检查/测试未全绿（除已明确说明的既有问题）不提交；修好后再跑对应层，必要时只重跑失败项而非全量。
- 复审意见区分阻塞项与可选建议；阻塞项解决并复测后才结束。
- 最终回复只给：根因、改了什么、验证的真实结果/数字、提交号与 release 大小时间（若重编）、尚未验证项或备份位置；不写过程流水账。

## 4. 版本与发布

- 版本号唯一来源是 `package.json`。发版时用 `npm version --no-git-tag-version <新版本号>`：它会同步 `package-lock.json`、`src-tauri/Cargo.toml`/`Cargo.lock` 的 `ciel` 与 `crates/ciel-bpm/Cargo.toml`/`Cargo.lock` 的 `ciel-bpm`（`scripts/sync-version.mjs`），不自动提交或打标签。`npm run build` 会先 `--check` 校验一致性；`src-tauri/tauri.conf.json` 的 `version` 引用 `../package.json`，应用内版本显示在「关于」对话框中。
- 新增随应用版本走的 crate/清单时，把它加进 `scripts/sync-version.mjs` 的 `targets`，不要手改各处版本号。
- 发布走 tag：tag 必须正好是 `v<package.json 的 version>`（`.github/workflows/release.yml` 会校验），工作流构建 Windows 单文件 `Ciel.exe` 并以 prerelease 发布测试版。
- 安装界面：NSIS 向导用 MUI2 浅色页面 + 深色品牌侧栏。资产都在 `src-tauri/installer/`：`art/make_art.py` 生成 `art/header.bmp`、`art/sidebar.bmp`（改设计重跑脚本）；`hooks.nsh` 管配色与 MUI 页面文案绑定；`lang/{zh-CN,en}.nsh` 是页面文案；`src-tauri/tauri.installer.conf.json` 通过 `headerImage` / `sidebarImage` / `installerHooks` / `customLanguageFiles` 接入。改完用 `npm run bundle:installer` 重打安装包（先用 `npm run build:desktop` 出 `ciel.exe`），别直接改 `target/installer` 里的生成产物。

## 5. 参考资料

- Google Engineering Practices — The Standard of Code Review: https://google.github.io/eng-practices/review/reviewer/standard.html
- Google Engineering Practices — Small CLs: https://google.github.io/eng-practices/review/developer/small-cls.html
- Google Engineering Practices — Writing good CL descriptions: https://google.github.io/eng-practices/review/developer/cl-descriptions.html
- Addy Osmani — My LLM coding workflow going into 2026: https://addyosmani.com/blog/ai-coding-workflow/
- 腾讯云开发者社区 — 代码评审流程应该是怎样的？: https://cloud.tencent.com/developer/article/2566184
