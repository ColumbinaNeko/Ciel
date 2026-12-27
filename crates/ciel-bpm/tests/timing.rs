use std::fs;
use std::path::PathBuf;

use ciel_bpm::{analyze_file, analyze_samples, estimate_offset};

const SR: u32 = 44100;

/// Same burst shape used by the Python tests: a short decaying sine per beat.
fn click_track(bpm: f64, offset_ms: f64, seconds: f64) -> Vec<f32> {
    let mut data = vec![0.0f32; (SR as f64 * seconds) as usize];
    let beat = 60.0 / bpm * SR as f64;
    let burst: Vec<f32> = (0..500)
        .map(|i| ((i as f64 * 0.9).sin() * (-(i as f64) / 90.0).exp()) as f32)
        .collect();
    let mut t = offset_ms / 1000.0 * SR as f64;
    while t < data.len() as f64 - 600.0 {
        let s = t.round() as usize;
        for (i, v) in burst.iter().enumerate() {
            data[s + i] += *v;
        }
        t += beat;
    }
    data
}

fn write_wav(path: &PathBuf, samples: &[f32]) {
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((36 + samples.len() * 2) as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&SR.to_le_bytes());
    out.extend_from_slice(&(SR * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&((samples.len() * 2) as u32).to_le_bytes());
    for v in samples {
        let s = (v.clamp(-1.0, 1.0) * 32767.0) as i16;
        out.extend_from_slice(&s.to_le_bytes());
    }
    fs::write(path, out).unwrap();
}

#[test]
fn click_120_bpm() {
    let r = analyze_samples(&click_track(120.0, 500.0, 12.0), SR, None).unwrap();
    assert!((r.bpm - 120.0).abs() < 0.01, "bpm {}", r.bpm);
    assert!((r.offset_ms - 473.14).abs() < 2.0, "offset {}", r.offset_ms);
}

#[test]
fn fractional_bpm() {
    let r = analyze_samples(&click_track(97.5, 300.0, 12.0), SR, None).unwrap();
    assert!((r.bpm - 97.5).abs() < 0.01, "bpm {}", r.bpm);
    assert!((r.offset_ms - 273.12).abs() < 2.0, "offset {}", r.offset_ms);
}

#[test]
fn given_bpm_only_computes_offset() {
    let x = click_track(150.0, 800.0, 12.0);
    let r = analyze_samples(&x, SR, Some(150.0)).unwrap();
    assert_eq!(r.bpm, 150.0);
    let auto = analyze_samples(&x, SR, None).unwrap();
    assert!((r.offset_ms - auto.offset_ms).abs() < 1e-6);
}

#[test]
fn silence_and_short_audio_are_rejected() {
    assert!(analyze_samples(&vec![0.0f32; SR as usize * 2], SR, None).is_err());
    assert!(analyze_samples(&vec![0.0f32; SR as usize / 2], SR, None).is_err());
    assert!(estimate_offset(&vec![0.0; 1000], 0.0).is_err());
    assert!(estimate_offset(&vec![0.0; 1000], 1001.0).is_err());
}

#[test]
fn wav_round_trip_through_symphonia() {
    let dir = std::env::temp_dir().join(format!("ta-old-rs-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let wav = dir.join("click120.wav");
    write_wav(&wav, &click_track(120.0, 500.0, 12.0));
    let r = analyze_file(&wav, None).unwrap();
    let _ = fs::remove_dir_all(&dir);
    assert!((r.bpm - 120.0).abs() < 0.01, "bpm {}", r.bpm);
    assert!((r.offset_ms - 473.14).abs() < 4.0, "offset {}", r.offset_ms);
}

fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../_tools/run")
}

#[test]
fn legacy_fixtures_match_timing_analyzer_reference() {
    let dir = fixture_dir();
    if !dir.join("o3_150_test.wav").exists() {
        eprintln!("skipping: local TA fixtures not present");
        return;
    }
    let cases: [(&str, &str, &str); 6] = [
        ("o3_150_test.wav", "150.000", "125"),
        ("t_150bpm_off800.wav", "150.000", "375"),
        ("t_180bpm_off1200.wav", "180.000", "175"),
        ("t_87bpm_off250.wav", "87.000", "225"),
        ("t_drift.wav", "160.000", "100"),
        ("test_120bpm_off500.wav", "120.000", "475"),
    ];
    for (name, bpm, offset) in cases {
        let r = analyze_file(dir.join(name), None).unwrap();
        assert_eq!(format!("{:.3}", r.bpm), bpm, "{name} bpm");
        assert_eq!(format!("{:.0}", r.offset_ms), offset, "{name} offset");
    }
    let mp3 = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../BPM&OFFSETAnalyzer/audio.mp3");
    if mp3.exists() {
        let r = analyze_file(&mp3, None).unwrap();
        assert_eq!(format!("{:.3}", r.bpm), "107.499");
        assert_eq!(format!("{:.0}", r.offset_ms), "374");
    }
}

