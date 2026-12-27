//! BPM/offset detection for Ciel's editor ("检测 BPM"): an independent Rust
//! implementation of the Timing Analyzer 0.32.4 algorithm.
//!
//! Use `analyze_file()` (or `analyze_samples`) to get the single steady BPM and
//! offset of an audio file. Notes: one BPM for the whole file; suitable for
//! steady-tempo songs, not for multi-BPM/变速 songs without manual checking.

pub mod algo;
pub mod decode;

pub use algo::{
    analyze_file, analyze_onset_envelope, analyze_samples, estimate_bpm, estimate_offset,
    onset_envelope, AnalysisResult,
};
pub use decode::{decode_file, resample_linear, SAMPLE_RATE};
