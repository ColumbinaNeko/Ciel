//! Core port of the Timing Analyzer 0.32.4 BPM / offset algorithm.
//!
//! The maths deliberately mirrors the original `timing.py`: same 18 biquad
//! sections, log(1 + energy) multi-band onset envelope, FFT autocorrelation
//! peak chain with per-beat through-origin least squares, and folded-phase
//! offset. Intermediate values are f64 like SciPy's output.

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

use crate::decode::{resample_linear, SAMPLE_RATE};

const FILTERS_TXT: &str = include_str!("../filters.txt");

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AnalysisResult {
    pub bpm: f64,
    pub offset_ms: f64,
}

/// Parse the 18 `b c d e g` rows into SciPy-compatible sos sections [b0,b1,b2,a1,a2].
fn load_sos() -> Vec<[f64; 5]> {
    FILTERS_TXT
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|line| {
            let v: Vec<f64> = line.split_whitespace().filter_map(|s| s.parse().ok()).collect();
            assert_eq!(v.len(), 5, "filters.txt: expected 5 columns");
            let (b, c, d, e, g) = (v[0], v[1], v[2], v[3], v[4]);
            [g, g * b, g * c, d, e]
        })
        .collect()
}

/// SciPy `sosfilt(sos, x)`: Direct Form II transposed, sections run in order over the whole signal.
fn sosfilt_inplace(sos: &[[f64; 5]], y: &mut [f64]) {
    for sec in sos {
        let [b0, b1, b2, a1, a2] = *sec;
        let mut z1 = 0.0f64;
        let mut z2 = 0.0f64;
        for v in y.iter_mut() {
            let input = *v;
            let output = b0 * input + z1;
            z1 = b1 * input - a1 * output + z2;
            z2 = b2 * input - a2 * output;
            *v = output;
        }
    }
}

fn sosfilt(sos: &[[f64; 5]], x: &[f64]) -> Vec<f64> {
    let mut y = x.to_vec();
    sosfilt_inplace(sos, &mut y);
    y
}

/// Per-millisecond onset envelope (same steps as `timing.onset`).
pub fn onset_envelope(samples: &[f32], sample_rate: u32) -> Result<Vec<f64>, String> {
    if sample_rate == 0 {
        return Err("sample_rate must be positive".into());
    }
    let x: Vec<f32> = if sample_rate == SAMPLE_RATE {
        samples.to_vec()
    } else {
        resample_linear(samples, sample_rate, SAMPLE_RATE)
    };
    if x.len() < SAMPLE_RATE as usize || !x.iter().any(|v| *v != 0.0) {
        return Err("Need at least one second of non-silent audio".into());
    }
    let x64: Vec<f64> = x.iter().map(|&v| v as f64).collect();
    let sos = load_sos();
    // The five frequency bands are independent; compute them in parallel threads,
    // then add them in the same order as the reference (identical f64 result).
    const BANDS: [(usize, usize); 5] = [(0, 2), (2, 6), (6, 10), (10, 14), (14, 16)];
    let parts: Vec<Vec<f64>> = std::thread::scope(|scope| {
        let handles: Vec<_> = BANDS
            .iter()
            .map(|&(start, end)| {
                let sos = &sos;
                let x64 = &x64;
                scope.spawn(move || {
                    let mut band = sosfilt(&sos[start..end], x64);
                    for v in band.iter_mut() {
                        *v = *v * *v;
                    }
                    sosfilt_inplace(&sos[16..17], &mut band);
                    for v in band.iter_mut() {
                        *v = v.ln_1p();
                    }
                    band
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().expect("band thread panicked")).collect()
    });
    let mut env = vec![0.0f64; x64.len()];
    for part in parts {
        for i in 0..env.len() {
            env[i] += part[i];
        }
    }
    let mut pre = sosfilt(&sos[0..2], &env);
    pre.push(0.0);
    let m = ((env.len() as f64) / 44.1).ceil() as usize;
    let mut y = Vec::with_capacity(m);
    for i in 0..m {
        let idx = ((i as f64) * 44.1 + 0.5).floor() as usize;
        y.push(if idx < pre.len() { pre[idx] } else { 0.0 });
    }
    let fwd = sosfilt(&sos[17..18], &y);
    let mut y_rev = y.clone();
    y_rev.reverse();
    let mut rev = sosfilt(&sos[17..18], &y_rev);
    rev.reverse();
    let m = y.len();
    let mut out = vec![0.0f64; m];
    for i in 0..m {
        let a = if i + 1 < m { rev[i + 1] } else { 0.0 };
        let b = if i > 0 { fwd[i - 1] } else { 0.0 };
        out[i] = a - b;
    }
    Ok(out)
}

fn vertex(y: &[f64], k: usize) -> f64 {
    let (a, b, c) = (y[k - 1], y[k], y[k + 1]);
    let denom = 2.0 * b - a - c;
    if denom != 0.0 {
        k as f64 + 0.5 * (c - a) / denom
    } else {
        k as f64
    }
}

/// Linear autocorrelation for lags 0..n (FFT, zero-padded to a power of two).
pub fn autocorrelation(x: &[f64]) -> Vec<f64> {
    let n = x.len();
    if n == 0 {
        return Vec::new();
    }
    let needed = 2 * n - 1;
    let mut size = 1usize;
    while size < needed {
        size <<= 1;
    }
    let mut buf = vec![Complex::new(0.0f64, 0.0f64); size];
    for (i, &v) in x.iter().enumerate() {
        buf[i] = Complex::new(v, 0.0);
    }
    let mut planner = FftPlanner::<f64>::new();
    let fft = planner.plan_fft_forward(size);
    fft.process(&mut buf);
    for v in buf.iter_mut() {
        let (re, im) = (v.re, v.im);
        v.re = re * re + im * im;
        v.im = 0.0;
    }
    let ifft = planner.plan_fft_inverse(size);
    ifft.process(&mut buf);
    let scale = 1.0 / size as f64;
    buf.iter().take(n).map(|c| c.re * scale).collect()
}

/// Estimate BPM from the onset envelope (same logic as `timing.tempo`).
pub fn estimate_bpm(onset: &[f64]) -> Result<f64, String> {
    if onset.len() < 16 {
        return Err("No periodic peak".into());
    }
    // Python slices the full correlation to n//2 lags before peak picking.
    let ac_all = autocorrelation(onset);
    let ac = &ac_all[..ac_all.len() / 2];
    let stop = ac.len().min(2000);
    if stop < 5 {
        return Err("No periodic peak".into());
    }
    let mut peaks: Vec<usize> = Vec::new();
    for i in 1..stop - 1 {
        if ac[i] >= 0.0 && ac[i - 1] < ac[i] && ac[i] > ac[i + 1] {
            peaks.push(i);
        }
    }
    peaks.retain(|&p| p >= 2 && p < stop - 2);
    peaks.retain(|&p| ac[p - 2] < ac[p - 1] && ac[p + 2] < ac[p + 1]);

    let mut best = 0.0f64;
    let mut choices: Vec<f64> = Vec::new();
    let mut selected = 0usize;
    for &start in &peaks {
        if start >= 1000 {
            break;
        }
        let mut lag = start as f64;
        let mut target = lag;
        let (mut total, mut xy, mut xx) = (0.0f64, 0.0f64, 0.0f64);
        let mut count: usize = 0;
        while target < stop as f64 - 10.0 {
            let center = (target + 0.5).floor();
            let pos = peaks.partition_point(|&p| (p as f64) < center - 10.0);
            if pos == peaks.len() || (peaks[pos] as f64) > center + 10.0 {
                break;
            }
            let j = peaks[pos];
            count += 1;
            total += ac[j];
            let t = vertex(&ac, j);
            xy += count as f64 * t;
            xx += (count * count) as f64;
            lag = xy / xx;
            target = t + lag;
        }
        if count > 0 {
            let mean = total / count as f64;
            if mean > 0.7 * ac[start] {
                if mean > 1.2 * best {
                    selected = choices.len();
                }
                if mean > best {
                    best = mean;
                }
                choices.push(lag);
            }
        }
    }
    if choices.is_empty() {
        return Err("No periodic peak".into());
    }
    let mut lag = choices[selected];
    if lag < 60000.0 / 210.0 {
        if let Some(t) = choices[selected + 1..]
            .iter()
            .copied()
            .find(|t| (t - 2.0 * lag).abs() <= 20.0)
        {
            lag = t;
        }
    }

    // Fit t_i = i * lag through zero until the next peak is missing.
    let mut target = lag;
    let (mut xy, mut xx) = (0.0f64, 0.0f64);
    let mut count: usize = 0;
    loop {
        let kf = (target + 0.5).floor();
        if kf < 11.0 || (kf as usize) >= ac.len() - 10 {
            break;
        }
        let k = kf as usize;
        let mut j = k - 10;
        let mut bestv = ac[j];
        for idx in (k - 10 + 1)..=(k + 10) {
            if ac[idx] > bestv {
                bestv = ac[idx];
                j = idx;
            }
        }
        if (j as isize - k as isize).abs() > 8 || ac[j] <= 0.0 {
            break;
        }
        let t = vertex(&ac, j);
        count += 1;
        xy += count as f64 * t;
        xx += (count * count) as f64;
        lag = xy / xx;
        target = t + lag;
    }
    if count < 4 {
        return Err("Too few matching beats".into());
    }
    Ok(60000.0 / lag)
}

/// Offset (ms) for a known BPM: folded-phase peak, vertex interpolation, TA calibration.
pub fn estimate_offset(onset: &[f64], bpm: f64) -> Result<f64, String> {
    if !(1.0..=1000.0).contains(&bpm) {
        return Err("Invalid BPM".into());
    }
    let period = 60000.0 / bpm;
    let n = period.ceil() as usize;
    let mut folded = vec![0.0f64; n + 40];
    let iters = (onset.len() as f64 / period).ceil() as usize;
    for i in 0..iters {
        let j = ((i as f64) * period + 0.5).floor() as usize;
        if j >= onset.len() {
            break;
        }
        let take = folded.len().min(onset.len() - j);
        for k in 0..take {
            folded[k] += onset[j + k];
        }
    }
    let mut best = 35usize;
    let mut bestv = f64::NEG_INFINITY;
    for k in 35..35 + n {
        if folded[k] > bestv {
            bestv = folded[k];
            best = k;
        }
    }
    Ok(vertex(&folded, best) - 6.2 - 22.5)
}

/// Given an onset envelope, estimate BPM (unless given) and offset.
pub fn analyze_onset_envelope(onset: &[f64], bpm: Option<f64>) -> Result<AnalysisResult, String> {
    let value = match bpm {
        Some(v) => v,
        None => estimate_bpm(onset)?,
    };
    let offset_ms = estimate_offset(onset, value)?;
    Ok(AnalysisResult { bpm: value, offset_ms })
}

/// Analyze mono float samples at `sample_rate` Hz.
pub fn analyze_samples(samples: &[f32], sample_rate: u32, bpm: Option<f64>) -> Result<AnalysisResult, String> {
    let env = onset_envelope(samples, sample_rate)?;
    analyze_onset_envelope(&env, bpm)
}

/// Decode an audio file and analyze it.
pub fn analyze_file(path: impl AsRef<std::path::Path>, bpm: Option<f64>) -> Result<AnalysisResult, String> {
    let samples = crate::decode::decode_file(path)?;
    analyze_samples(&samples, SAMPLE_RATE, bpm)
}
