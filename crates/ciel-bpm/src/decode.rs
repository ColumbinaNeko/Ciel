//! Pure-Rust audio decoding (Symphonia) into mono 44.1 kHz f32 samples.

use std::fs::File;
use std::path::Path;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub const SAMPLE_RATE: u32 = 44100;

/// Decode any Symphonia-supported file (mp3 / wav / flac / ogg / aac-m4a ...).
///
/// Channels are summed (mono: channel 0; stereo: c0 + c1 like the legacy FFmpeg
/// `pan=mono|c0=c0+c1`), then linearly resampled to 44.1 kHz when needed.
pub fn decode_file(path: impl AsRef<Path>) -> Result<Vec<f32>, String> {
    let path = path.as_ref();
    let file = File::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let format_opts = FormatOptions { enable_gapless: true, ..Default::default() };
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &format_opts, &MetadataOptions::default())
        .map_err(|e| format!("cannot probe {}: {e}", path.display()))?;
    let mut format = probed.format;

    let (track_id, codec_params) = {
        let track = format
            .default_track()
            .ok_or_else(|| format!("no audio track in {}", path.display()))?;
        (track.id, track.codec_params.clone())
    };
    // FFmpeg (the decoder used for the TA-verified reference numbers) starts MP3
    // output 47 samples later than Symphonia at 44.1 kHz. Pad the start by the
    // same amount so offsets match the reference for MP3 files.
    let is_mp3 = codec_params.codec == symphonia::core::codecs::CODEC_TYPE_MP3;
    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| format!("unsupported codec: {e}"))?;

    let mut mono: Vec<f32> = Vec::new();
    let mut sample_rate: Option<u32> = None;
    let mut channels: usize = 0;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymphoniaError::ResetRequired) => break,
            Err(e) => return Err(format!("read error: {e}")),
        };
        if packet.track_id() != track_id {
            continue;
        }
        // With gapless enabled, packet.trim_start / trim_end tell how many decoded
        // frames belong to encoder delay / padding (MP3). FFmpeg strips those too.
        let trim_start = packet.trim_start as usize;
        let trim_end = packet.trim_end as usize;
        match decoder.decode(&packet) {
            Ok(buffer) => {
                let spec = *buffer.spec();
                let cap = buffer.capacity() as u64;
                let mut sbuf = SampleBuffer::<f32>::new(cap, spec);
                sbuf.copy_interleaved_ref(buffer);
                let samples = sbuf.samples();
                if sample_rate.is_none() {
                    sample_rate = Some(spec.rate);
                    channels = spec.channels.count();
                }
                let frames = if channels > 0 { samples.len() / channels } else { 0 };
                let start = trim_start.min(frames);
                let end = frames.saturating_sub(trim_end).max(start);
                let usable = if channels > 0 { &samples[start * channels..end * channels] } else { &[] };
                if channels <= 1 {
                    mono.extend_from_slice(usable);
                } else {
                    for frame in usable.chunks_exact(channels) {
                        mono.push(frame[0] + frame[1]);
                    }
                }
            }
            Err(SymphoniaError::DecodeError(_)) => continue, // skip a bad packet
            Err(SymphoniaError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(format!("decode error: {e}")),
        }
    }

    if mono.is_empty() {
        return Err(format!("no audio decoded from {}", path.display()));
    }
    let sr = sample_rate.unwrap_or(SAMPLE_RATE).max(1);
    let mono = if is_mp3 && sr == SAMPLE_RATE {
        let mut padded = vec![0.0f32; 47];
        padded.extend_from_slice(&mono);
        padded
    } else {
        mono
    };
    Ok(if sr == SAMPLE_RATE { mono } else { resample_linear(&mono, sr, SAMPLE_RATE) })
}

/// Linear resampler used only when the decoded rate is not 44.1 kHz.
pub fn resample_linear(samples: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if from_rate == to_rate || samples.is_empty() {
        return samples.to_vec();
    }
    let out_len = ((samples.len() as f64) * to_rate as f64 / from_rate as f64).round() as usize;
    let mut out = Vec::with_capacity(out_len);
    let step = from_rate as f64 / to_rate as f64;
    for i in 0..out_len {
        let t = i as f64 * step;
        let i0 = t.floor() as usize;
        let frac = (t - i0 as f64) as f32;
        let a = samples.get(i0).copied().unwrap_or(0.0);
        let b = samples.get(i0 + 1).copied().unwrap_or(a);
        out.push(a + (b - a) * frac);
    }
    out
}
