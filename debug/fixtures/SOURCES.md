# Ciel 谱面格式测试样例来源

抓取日期：2026-12-22（Asia/Shanghai）。

本目录仅用于 Ciel 解析/转换器的本地测试对拍，不属于产品源码或发行资产。只收录纯文本谱面，不含音频、图片、视频或其他大文件；所有文件均为上游原始文件（未编辑），总计 10 个、411,190 字节（不含本说明）。`debug/Songs/` 是另行入库的隔离测试曲库，含媒体资源。

下载时上游 `master` 提交（下面的链接均已固定到对应提交，以便复现）：

- `ppy/osu` @ `2684b57ed98aa6b1439caf72923d07753188566e`
- `Quaver/Quaver.Resources` @ `eeb80060bbd7f28cc4ece490fb5935f1690d25ca`
- `Quaver/Quaver.API` @ `da97eba4b4ab566a4234b6c81aa2d39613dc1d6d`

## 文件清单与来源 URL

### osu!mania `.osu`（`osu/`）

| 本地文件 | 格式与内容性质 | 字节 | SHA-256 |
|---|---|---:|---|
| [osu/4869637.osu](https://raw.githubusercontent.com/ppy/osu/2684b57ed98aa6b1439caf72923d07753188566e/osu.Game.Rulesets.Mania.Tests/Resources/Testing/Beatmaps/4869637.osu) | osu v10，`Mode: 3`，`CircleSize: 4`（4K）；无 `[Metadata]` | 40,419 | `b2bd22e8d241e89b5f6f4b77da73249445ec117e28b3d4d98ae192b8f1d29e3c` |
| [osu/diffcalc-test.osu](https://raw.githubusercontent.com/ppy/osu/2684b57ed98aa6b1439caf72923d07753188566e/osu.Game.Rulesets.Mania.Tests/Resources/Testing/Beatmaps/diffcalc-test.osu) | osu v14，`Mode: 3`，4K；合成的难度/长条测试谱，无 `[Metadata]` | 4,275 | `3348b119b076d68f1de2fb9e5c932365e7d9ea0730839aea2a622ca45d84bf7c` |
| [osu/10K.osu](https://raw.githubusercontent.com/ppy/osu/2684b57ed98aa6b1439caf72923d07753188566e/osu.Game.Rulesets.Mania.Tests/Resources/Testing/Beatmaps/10K.osu) | osu v14，`Mode: 3`，`CircleSize: 10`（10K）；合成的键数测试谱，Title `keycount test` | 818 | `52a5b000c49be42b742d9b6c5e748d21495f4545cae70cad6dd2639651aab8bf` |

上游目录：`ppy/osu` → `osu.Game.Rulesets.Mania.Tests/Resources/Testing/Beatmaps/`。

- `4869637.osu`：位于 Mania 测试资源中的转换兼容性输入，**不是普通纯 mania 歌曲谱面**。文件含 782 个 type 1、629 个 type 2（slider）、3 个 type 5、1 个 type 6、4 个 type 12（spinner），没有 type 128 的 mania 长条；同目录的 `4869637-expected-conversion.json` 给出 1,419 个转换后对象、其中 634 个带时长（长条）。文件没有元数据段。
- `diffcalc-test.osu`：上游难度计算回归用的合成谱面，含 137 个 HitObject，其中 14 个为 type 128 长条；`//` 注释与无 `[Metadata]` 都按原样保留。
- `10K.osu`：上游 keycount 测试族（1K–18K）之一，仅 10 个单点、120 BPM、无长条，用于覆盖 10 列分布。

许可/仓库说明：`ppy/osu` 仓库根部的 `LICENCE`（英式拼写）为 MIT（Copyright (c) 2025 ppy Pty Ltd），见 <https://github.com/ppy/osu/blob/2684b57ed98aa6b1439caf72923d07753188566e/LICENCE>。三个文件是随该开源仓库公开的测试夹具；其中 `diffcalc-test.osu`、`10K.osu` 是合成测试数据，不是真实歌曲；`4869637.osu` 无谱师/曲名元数据。曲名、曲目与商标权利仍归各自权利人，此处仅作本地测试，不下载或分发对应音频。

### StepMania `.sm`（`sm/`）

| 本地文件 | 格式与内容性质 | 字节 | SHA-256 |
|---|---|---:|---|
| [sm/chaoz-airflow.sm](https://raw.githubusercontent.com/Quaver/Quaver.API/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/Quaver.API.Tests/Stepmania/Resources/chaoz-airflow.sm) | StepMania `.sm`；`dance-single` / `Hard` / meter 15，4 列，单一 `#NOTES` 块；真实歌曲谱面 | 12,780 | `f3b45a1225b9658237b42695a207a1ab0f6ecc0fc2ec1b04039b2ecf81d53b92` |

上游路径：`Quaver/Quaver.API` → `Quaver.API.Tests/Stepmania/Resources/chaoz-airflow.sm`（该仓库 `TestCaseStepManiaConverter.cs` 引用的测试输入）。

- 头部标签：`#TITLE:Chaoz Airflow;`、`#ARTIST:ParagonX9;`、`#CREDIT:;`、`#OFFSET:-1.40322;`、`#BPMS:0=175;`、`#STOPS:;`。
- 实际网格：185 个以逗号分隔的小节、2,404 行（每行宽 4）；字符计数 `0`=6,004、`1`=3,550、`2`=31、`3`=31，即 3,550 个单点 + 31 个 Hold 头尾对（31 条 LN），没有其他字符。

许可/仓库说明：`Quaver/Quaver.API` 根部的 `LICENSE` 为 Mozilla Public License 2.0（MPL-2.0），见 <https://github.com/Quaver/Quaver.API/blob/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/LICENSE>。该仓库 `README.md` 同时说明源码（MPL-2.0）与游戏资源（game assets）适用不同许可，并指向 `Quaver.Resources`。`Quaver.API.Tests/Stepmania/Resources/` 目录内未见针对该谱面内容的单独许可声明；它作为上游公开测试夹具使用，本目录仅作本地对拍。曲目 `Chaoz Airflow` / ParagonX9 的相关权利归原作者，不随附音频；对外分发前请确认谱面内容的再分发条款。

### Quaver `.qua`（`qua/`）

| 本地文件 | 格式与内容性质 | 字节 | SHA-256 |
|---|---|---:|---|
| [qua/2043.qua](https://raw.githubusercontent.com/Quaver/Quaver.Resources/eeb80060bbd7f28cc4ece490fb5935f1690d25ca/Quaver.Resources/Maps/PrincessOfWinter/2043.qua) | Quaver 旧式 YAML 文本（无 `---`）；`Mode: Keys4`，真实地图 | 55,999 | `98fe1f8145a210e7c9936d5a6a2eb19abf9b503058790deb0384bf7f64c9b698` |
| [qua/2070.qua](https://raw.githubusercontent.com/Quaver/Quaver.Resources/eeb80060bbd7f28cc4ece490fb5935f1690d25ca/Quaver.Resources/Maps/PrincessOfWinter/2070.qua) | Quaver 旧式 YAML 文本（无 `---`）；`Mode: Keys4`，真实地图 | 22,286 | `c0b018985f3701b7a4a4af7a3a074ea429d53f366799ddb3f5f479f14228ae7b` |
| [qua/symphony.qua](https://raw.githubusercontent.com/Quaver/Quaver.API/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/Quaver.API.Tests/Quaver/Resources/symphony.qua) | 较新 Quaver 文本序列化（首行 `---`，YAML 风格，非 JSON）；`Mode: Keys4`，真实地图 | 185,651 | `2de8157e13b874ff5f86591794218ad215ac065767e623ee239b6939615233b3` |

上游路径与文件内容摘要（以下为独立读文件得到的参考信息，不是 Ciel 解析结果）：

- `Quaver/Quaver.Resources` → `Quaver.Resources/Maps/PrincessOfWinter/2043.qua`：Title `Princess of Winter`，Artist `HyuN`，Creator `PianoLuigi`，DifficultyName `Expert`；`HitObjects` 1,820 个，其中带 `EndTime` 且晚于 `StartTime` 的长条 132 条；1 个 timing point，首个 BPM 196.999985；首尾对象起始时间 609–138,273 ms。
- 同目录 `2070.qua`：同曲同作者，DifficultyName `Normal`；730 个对象、30 条长条；1 个 timing point（196.999985 BPM）；起始时间范围相同。
- `Quaver/Quaver.API` → `Quaver.API.Tests/Quaver/Resources/symphony.qua`：Title `Symphony of the Night`，Artist `DragonForce`，Creator `ArXXX`，DifficultyName `Melody of the Darkness  - Extreme`；3,725 个 `HitObjects`、其中 393 条长条；8 个 timing point，首个 BPM 177；对象起始时间 410–315,280 ms。该文件被上游 `TestCaseQua.cs` 作为 Quaver 解析回归样例引用。

许可/仓库说明：

- `2043.qua` 与 `2070.qua` 来自 `Quaver/Quaver.Resources`。该仓库 `README.md` 与根部 `LICENSE.md` 明确将仓库内容许可为 **CC-BY-NC 4.0**（非商业），见 <https://github.com/Quaver/Quaver.Resources/blob/eeb80060bbd7f28cc4ece490fb5935f1690d25ca/LICENSE.md>。请仅用于非商业测试/研究并保留文件内已有的曲名、艺人、谱师署名；商业使用或随产品对外发布前须另获许可或移除。未下载该仓库的音频、图片、`.qp` 资源。
- `symphony.qua` 来自 `Quaver/Quaver.API` 的公开测试夹具；许可说明同 `sm/chaoz-airflow.sm`（仓库代码 MPL-2.0，测试目录未单独声明内容许可）。

### Malody `.mc`（`mc/`）

| 本地文件 | 格式与内容性质 | 字节 | SHA-256 |
|---|---|---:|---|
| [mc/1574436578.mc](https://raw.githubusercontent.com/Quaver/Quaver.API/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/Quaver.API.Tests/Malody/Resources/1574436578.mc) | JSON；`meta.mode: 0`（Key），`mode_ext.column: 4`（4K）；真实 Key 谱面 | 34,092 | `1dc0743575b2f3c4461ecf704e12b86af1d15d07586e8c38d99bb2446f55f9d4` |
| [mc/1626341674.mc](https://raw.githubusercontent.com/Quaver/Quaver.API/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/Quaver.API.Tests/Malody/Resources/1626341674.mc) | JSON；Key / 4K；含 Scroll 效果的真实谱面 | 28,376 | `b8f42308d5866af341aec95f84ecc65a100767257bda9d5f6db8f02dd2cea7c6` |
| [mc/1651047750.mc](https://raw.githubusercontent.com/Quaver/Quaver.API/da97eba4b4ab566a4234b6c81aa2d39613dc1d6d/Quaver.API.Tests/Malody/Resources/1651047750.mc) | JSON；Key / 4K；真实谱面 | 26,494 | `eb23d9695e008e49e43be8761f7ac85f3e0f3ddf54f73ee5ec87a83a9e7b35df` |

上游路径：`Quaver/Quaver.API` → `Quaver.API.Tests/Malody/Resources/`（该仓库 `TestCaseMalodyConverter.cs` 引用的三个上游测试样例）。均为现行 Malody JSON 结构：`meta`、`time`、`effect`、`note`、`extra`；`beat` 是 `[measure, numerator, denominator]`，长条用 `endbeat`，`column` 为标量，BPM 在 `time[0].bpm`。每文件首个 `type: 1` 条目是对应主音频的样本/偏移信息，Quaver 官方转换器将其跳过，不算可玩音符。

| 文件 | Title / Artist / Creator | meta.version | 首 BPM | 主音频 offset | `note` 条目 | 可玩音符 | 其中长条（带 `endbeat`） |
|---|---|---|---:|---:|---:|---:|---:|
| `1574436578.mc` | `Yuki no Youni` / `AKINO with bless4` / `Slavyan` | `4K Special Lv.21` | 184 | -308 ms | 1,060 | 1,059 | 108 |
| `1626341674.mc` | `Time Leaper` / `Hinkik` / `Pop_Slime` | `4K Hard Lv.18` | 175 | -102 ms | 763 | 762 | 203 |
| `1651047750.mc` | `Colorful Dreams! Colorful Smiles!` / `Nijigasaki High School Idol Club` / `Pop_Slime` | `4K Hard Lv.18` | 185 | -202 ms | 792 | 791 | 118 |

许可/仓库说明：三个文件属于 `Quaver/Quaver.API` 的公开测试夹具，许可/仓库边界同上面的 `sm/chaoz-airflow.sm` 与 `symphony.qua`：仓库代码为 MPL-2.0，README 明确资源适用单独许可，测试目录内未见对谱面内容的单独开放许可声明。它们公开可读并用于上游格式转换测试，本目录仅作本地非商业对拍，不能再分发为商业资产；各曲目与谱面的权利归原作者及其授权方。未下载文件所引用的音频、背景图或其他资源。

## 使用与许可边界总结

- **仓库许可相对清楚**：`osu/` 下三个文件随 `ppy/osu` 仓库（MIT）公开；`qua/2043.qua` 与 `qua/2070.qua` 来自明确声明 **CC-BY-NC 4.0** 的 `Quaver/Quaver.Resources`。后者为非商业许可，不是可无条件用于商业产品的公有领域素材。
- **许可需注意边界**：`qua/symphony.qua`、`sm/chaoz-airflow.sm`、`mc/` 下三个文件均取自 `Quaver/Quaver.API.Tests` 的公开测试资源。`Quaver.API` 根许可证 MPL-2.0 针对仓库代码，README 指出游戏资源另有许可；测试目录本身没有单独列出这些谱面内容的许可文本。因此只能确认它们公开可用作上游测试样例，不能宣称是无限制自由素材。若 Ciel 要把这些文件带出本机/随产品发布，建议向上游确认或替换为许可更明确的样例。
- 无论文件来自哪里，曲名、音乐、谱面创作与商标归各自权利人；本目录只是格式兼容性测试夹具，不是音频分发。`debug/fixtures` 位于 `debug/`，不进入产品源码；不要把这些文件提交进发行包或上传到无关服务。

## 下载后的说明文件

本目录除上述 10 个谱面外只增加本 `SOURCES.md`。解析器冒烟用的临时脚本、结果 JSON 与参考统计脚本都放在系统临时目录，不进入仓库；`scripts/check-formats.mjs` 未被修改。
