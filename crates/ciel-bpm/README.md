# ciel-bpm

Ciel 编辑器「时序 → 查找 BPM → 从音频检测」用的 BPM / offset 检测库（纯 Rust，无 Python / SciPy / FFmpeg）。

**用途**：给当前编辑的歌曲音频估一个 `BPM + offset` 建议值。点「检测 BPM」只出结果（BPM 与偏移 ≈ ms），点「应用检测结果」才会写进红线；检测不会自动改谱。

- 只估**整首单一 BPM**：适合节拍稳定的歌；变速曲、多 BPM、自由节奏请用敲击节拍或手动改，检测结果只当参考
- 变速难度（Rate）下由前端换算：BPM × rate、offset ÷ rate
- 算法是 Timing Analyzer 0.32.4 的独立 Rust 实现（来自 `bpmtool2/old_algorithm_rs`）：18 节 biquad → 多频带 log 能量 onset 包络 → 自相关峰链逐拍拟合出 BPM → 折叠相位出 offset（含 6.2 / 22.5ms 校准）
- 解码：Symphonia（mp3 / wav / flac / ogg / aac-m4a）；44.1k MP3 会补 47 采样以对齐 FFmpeg 基准；非 44.1k 用线性重采样（offset 可能有零点几 ms 偏差）
- `cargo test --release` 有 6 条测试（合成点击、指定 BPM、静音报错、Symphonia 读 WAV、本机旧样本对照；样本不在时会跳过）

```rust
let r = ciel_bpm::analyze_file("song.mp3", None)?; // AnalysisResult { bpm, offset_ms }
```
