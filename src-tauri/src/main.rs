//! Ciel 桌面壳：最小 Tauri 2 后端。
//! 只做三件事：扫描本地曲库（与 Vite 开发 API 同形状的 SongSet）、读取 .osu 文本、
//! 通过自定义只读 `ciel://` 资源协议按 Range 提供曲库目录内的音频/图片。
//! 曲库根目录优先级：命令行参数（`--songs <目录>` 或位置参数）> 环境变量 CIEL_SONGS > 当前工作目录下 debug/Songs。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod relay;
use std::borrow::Cow;
use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, RANGE};
use tauri::http::{HeaderName, HeaderValue, Request, Response, StatusCode};
use tauri::{Manager, State, UriSchemeContext, Wry};

/// 与前端 `convertFileSrc(path, "ciel")` 对应的自定义协议名。
const ASSET_SCHEME: &str = "ciel";

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SongDiff {
    file: String,
    name: String,
    keys: u32,
    od: f64,
    hp: f64,
    bpm: Option<f64>,
    peak_bpm: Option<f64>,
    span_ms: Option<f64>,
    preview_time_ms: u64,
    audio: Option<String>,
    bg: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SongSet {
    folder: String,
    title: String,
    artist: String,
    creator: String,
    cover: Option<String>,
    audio: Option<String>,
    updated: f64,
    bpm: Option<f64>,
    diffs: Vec<SongDiff>,
}

#[derive(Serialize)]
struct LibraryInfo {
    root: String,
}

#[derive(Serialize)]
struct ChartDoc {
    folder: String,
    file: String,
    text: String,
}

/// 当前曲库根目录；`ciel_load_library(root)` 传入显式目录时一并更新，资源协议只读该目录以内。
struct LibraryState {
    root: RwLock<PathBuf>,
}

/* ------------------------------ 根目录解析 ------------------------------ */

fn absolutize(path: PathBuf) -> PathBuf {
    if path.is_absolute() {
        path
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(&path))
            .unwrap_or(path)
    }
}

/// 启动参数：`--songs <dir>`、`--songs=<dir>` 或第一个不以 `-` 开头的参数。
fn arg_root() -> Option<PathBuf> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--" {
            return args.next().filter(|v| !v.is_empty()).map(PathBuf::from);
        }
        if let Some(value) = arg.strip_prefix("--songs=") {
            if !value.is_empty() {
                return Some(PathBuf::from(value));
            }
            continue;
        }
        if arg == "--songs" {
            return args.next().filter(|v| !v.is_empty()).map(PathBuf::from);
        }
        if !arg.starts_with('-') {
            return Some(PathBuf::from(arg));
        }
    }
    None
}

fn default_root() -> PathBuf {
    if let Some(dir) = arg_root() {
        return absolutize(dir);
    }
    if let Ok(raw) = std::env::var("CIEL_SONGS") {
        let raw = raw.trim();
        if !raw.is_empty() {
            return absolutize(PathBuf::from(raw));
        }
    }
    absolutize(PathBuf::from("debug/Songs"))
}

/* ------------------------------ 资源地址 ------------------------------ */

/// 等价于 JS 的 encodeURIComponent（仅保留 A-Z a-z 0-9 - _ . ~）。
fn encode_uri_component(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len() * 3);
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// 与 Tauri IPC 的 convertFileSrc(absPath, "ciel") 生成相同的 URL（Windows/Android 走 http://ciel.localhost/，其它平台走 ciel://localhost/）。
fn asset_url(path: &Path) -> String {
    let encoded = encode_uri_component(&path.to_string_lossy());
    if cfg!(any(windows, target_os = "android")) {
        format!("http://{}.localhost/{}", ASSET_SCHEME, encoded)
    } else {
        format!("{}://localhost/{}", ASSET_SCHEME, encoded)
    }
}

/* ------------------------------ .osu 解析 ------------------------------ */

/// 取第一个 `Key: value` 行（键后可有空白，值去首尾空白），对应 Vite API 的 `^Key\s*:\s*(.*)$`。
fn field(text: &str, key: &str) -> String {
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix(key) {
            if let Some(value) = rest.trim_start().strip_prefix(':') {
                return value.trim().to_string();
            }
        }
    }
    String::new()
}

fn number_or(text: &str, key: &str, fallback: f64) -> f64 {
    let raw = field(text, key);
    match raw.trim().parse::<f64>() {
        Ok(v) if !v.is_finite() || v == 0.0 => fallback,
        Ok(v) => v,
        Err(_) => fallback,
    }
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

/// 第一个 [TimingPoints] 行；返回该行的逗号分列。
fn first_timing_point(text: &str) -> Option<Vec<&str>> {
    let mut lines = text.lines();
    while let Some(line) = lines.next() {
        if line.trim_end() == "[TimingPoints]" {
            return lines.next().map(|next| next.split(',').collect());
        }
    }
    None
}

/// 难度 BPM：与 Vite API 一致取第一条 timing 行，beatLength>0 且为红线（第 7 列不是 0）时换算 60000/beatLength。
fn diff_bpm(text: &str) -> Option<f64> {
    let cols = first_timing_point(text)?;
    let beat_length = cols.get(1)?.trim().parse::<f64>().ok()?;
    let uninherited = cols.get(6).map(|v| v.trim() != "0").unwrap_or(true);
    if beat_length > 0.0 && uninherited {
        Some(round2(60000.0 / beat_length))
    } else {
        None
    }
}

// Keep in sync with shared/chartSortMetrics.ts. No note list is allocated.
fn chart_sort_metrics(text: &str) -> (Option<f64>, Option<f64>) {
    let mut timing = false;
    let mut objects = false;
    let mut peak = 0.0_f64;
    let mut first = f64::INFINITY;
    let mut last = f64::NEG_INFINITY;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            timing = line.eq_ignore_ascii_case("[TimingPoints]");
            objects = line.eq_ignore_ascii_case("[HitObjects]");
            continue;
        }
        if line.is_empty() || line.starts_with("//") {
            continue;
        }
        let mut cols = line.split(',').map(str::trim);
        if timing {
            let Some(beat) = cols.nth(1).and_then(|s| s.parse::<f64>().ok()) else { continue };
            if beat > 0.0 && cols.nth(4) != Some("0") {
                peak = peak.max(60000.0 / beat);
            }
        } else if objects {
            let Some(start) = cols.nth(2).and_then(|s| s.parse::<f64>().ok()) else { continue };
            let Some(kind) = cols.next().and_then(|s| s.parse::<u32>().ok()) else { continue };
            if !start.is_finite() || kind & 129 == 0 {
                continue;
            }
            first = first.min(start);
            last = last.max(start);
            if kind & 128 != 0 {
                if let Some(tail) = cols.nth(1).and_then(|s| s.split(':').next())
                    .and_then(|s| s.parse::<f64>().ok()).filter(|t| t.is_finite()) {
                    last = last.max(tail);
                }
            }
        }
    }
    let bpm = round2(peak);
    let span = last - first;
    ((bpm.is_finite() && bpm > 0.0).then_some(bpm), span.is_finite().then_some(span))
}

/// 背景图声明：第一个形如 `0,0,"文件名"` 的行。
fn background_name(text: &str) -> Option<String> {
    for line in text.lines() {
        if let Some(rest) = line.trim_start().strip_prefix("0,0,\"") {
            if let Some(end) = rest.find('"') {
                return Some(rest[..end].to_string());
            }
        }
    }
    None
}

fn preview_time_ms(text: &str) -> u64 {
    let raw = field(text, "PreviewTime");
    match raw.trim().parse::<f64>() {
        Ok(v) if v.is_finite() && v > 0.0 => v as u64,
        _ => 0,
    }
}

fn ext_lower(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

/// 把一个曲目目录读成 SongSet；目录里没有 mania 难度时 diffs 为空（与 Vite API 一致，由前端过滤）。
fn scan_set(dir: &Path) -> Option<SongSet> {
    let folder = dir.file_name()?.to_string_lossy().into_owned();
    let mut names: Vec<String> = Vec::new();
    for entry in fs::read_dir(dir).ok()?.flatten() {
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    names.sort();
    let mut image: Option<String> = None;
    let mut audio: Option<String> = None;
    let mut osus: Vec<String> = Vec::new();
    for name in &names {
        let ext = ext_lower(name);
        match ext.as_str() {
            "osu" => osus.push(name.clone()),
            "jpg" | "jpeg" | "png" => {
                if image.is_none() {
                    image = Some(name.clone());
                }
            }
            "mp3" | "ogg" | "wav" | "flac" => {
                if audio.is_none() {
                    audio = Some(name.clone());
                }
            }
            _ => {}
        }
    }
    let mut title = folder.clone();
    let mut artist = String::new();
    let mut creator = String::new();
    let mut diffs: Vec<SongDiff> = Vec::new();
    for name in &osus {
        let bytes = match fs::read(dir.join(name)) {
            Ok(b) => b,
            Err(_) => continue,
        };
        let text = String::from_utf8_lossy(&bytes).into_owned();
        // Vite API：标题信息在判断 Mode 之前读取，取第一个 mania 难度的元数据。
        if diffs.is_empty() {
            let next_title = field(&text, "Title");
            if !next_title.is_empty() {
                title = next_title;
            }
            artist = field(&text, "Artist");
            creator = field(&text, "Creator");
        }
        let mode = field(&text, "Mode")
            .trim()
            .parse::<f64>()
            .unwrap_or(0.0);
        if mode != 3.0 {
            continue;
        }
        let audio_name = field(&text, "AudioFilename");
        let bg_name = background_name(&text);
        let audio_path = dir.join(audio_name.replace('\\', "/"));
        let audio_url = if audio_name.is_empty() || !audio_path.is_file() {
            None
        } else {
            Some(asset_url(&audio_path))
        };
        let bg_url = bg_name
            .map(|bg| dir.join(bg.replace('\\', "/")))
            .filter(|path| path.is_file())
            .map(|path| asset_url(&path));
        let circle = number_or(&text, "CircleSize", 4.0);
        let (peak_bpm, span_ms) = chart_sort_metrics(&text);
        diffs.push(SongDiff {
            peak_bpm,
            span_ms,
            file: name.clone(),
            name: field(&text, "Version"),
            keys: circle.round().max(1.0) as u32,
            od: number_or(&text, "OverallDifficulty", 0.0),
            hp: number_or(&text, "HPDrainRate", 0.0),
            bpm: diff_bpm(&text),
            preview_time_ms: preview_time_ms(&text),
            audio: audio_url,
            bg: bg_url,
        });
    }
    let bpm = diffs.iter().find_map(|d| d.bpm);
    let updated = fs::metadata(dir)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0);
    Some(SongSet {
        folder,
        title,
        artist,
        creator,
        cover: image.map(|name| asset_url(&dir.join(name))),
        audio: audio.map(|name| asset_url(&dir.join(name))),
        updated,
        bpm,
        diffs,
    })
}

/// 列出曲库根目录下的曲目集目录（按目录名排序，与原扫描顺序一致）。
fn song_dirs(root: &Path) -> Result<Vec<PathBuf>, String> {
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(root)
        .map_err(|e| format!("读取曲库目录失败：{}（{}）", root.display(), e))?;
    let mut dirs: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            dirs.push(entry.path());
        }
    }
    dirs.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    Ok(dirs)
}

fn scan_library(root: &Path) -> Result<Vec<SongSet>, String> {
    Ok(song_dirs(root)?.iter().filter_map(|dir| scan_set(dir)).collect())
}

/* ------------------------------ 增量扫描（后台线程 + 按批拉取） ------------------------------ */

/// 每批最多扫描多少套曲目。扫描在后台线程进行，前端拉一批渲染一批并在批间让出主线程，
/// 大曲库不再一次性读完/一次性渲染卡住界面。
const SCAN_BATCH_SIZE: usize = 16;

/// 后台线程发给拉取端的一批结果；done 为 true 的结束批不带曲目。
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanChunk {
    sets: Vec<SongSet>,
    scanned: usize,
    total: usize,
    done: bool,
}

/// ciel_scan_next 的返回；pending 表示后台还没扫出下一批。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanStep {
    sets: Vec<SongSet>,
    scanned: usize,
    total: usize,
    done: bool,
    pending: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanStart {
    scan_id: u64,
}

struct ScanJob {
    id: u64,
    cancel: Arc<AtomicBool>,
    rx: Receiver<ScanChunk>,
}

/// 同一时刻只保留一个扫描任务；新扫描/取消会置 cancel 标记并丢弃旧的接收端。
struct ScanState {
    next_id: AtomicU64,
    active: Mutex<Option<ScanJob>>,
}

impl ScanState {
    fn new() -> Self {
        Self { next_id: AtomicU64::new(1), active: Mutex::new(None) }
    }
}

/* ------------------------------ 曲库扫描缓存 ------------------------------ */

/// 缓存结构版本：SongSet 字段或缓存规则变化时加一，旧缓存自动作废重扫。
const SCAN_CACHE_VERSION: u32 = 2;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanCacheEntry {
    name: String,
    /// 目录内所有文件（名字 + 大小 + 修改时间）的指纹；一致就复用 set，不再读 .osu 重解析。
    sig: String,
    set: SongSet,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanCache {
    version: u32,
    root: String,
    entries: Vec<ScanCacheEntry>,
}

/// 每个曲库根目录一个缓存文件（按根路径哈希命名）；可用 CIEL_CACHE_DIR 覆盖缓存目录（测试隔离用）。
fn scan_cache_path(app: &tauri::AppHandle, root: &Path) -> PathBuf {
    let dir = match std::env::var("CIEL_CACHE_DIR") {
        Ok(raw) if !raw.trim().is_empty() => PathBuf::from(raw.trim()),
        _ => match store_root(app) {
            Ok(root) => root.join("cache"),
            Err(_) => app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir().join("ciel-cache")).join("cache"),
        },
    };
    let mut hasher = DefaultHasher::new();
    root.to_string_lossy().hash(&mut hasher);
    dir.join("library-index").join(format!("library-{:016x}.json", hasher.finish()))
}

fn read_scan_cache(path: &Path, root: &Path) -> Option<ScanCache> {
    let raw = fs::read_to_string(path).ok()?;
    let cache: ScanCache = serde_json::from_str(&raw).ok()?;
    if cache.version != SCAN_CACHE_VERSION || cache.root != root.to_string_lossy() {
        return None;
    }
    Some(cache)
}

fn write_scan_cache(path: &Path, cache: &ScanCache) {
    let Some(parent) = path.parent() else { return; };
    let _ = fs::create_dir_all(parent);
    if let Ok(json) = serde_json::to_vec(cache) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

/// 目录指纹：所有普通文件的名字 + 大小 + 修改时间（纳秒），排序后求哈希。
/// 任一文件改了内容或增删文件都会变；未变的目录直接复用缓存里的 SongSet。
fn dir_signature(dir: &Path) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    for entry in fs::read_dir(dir).ok()?.flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue; };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        parts.push(format!("{}\t{}\t{}", entry.file_name().to_string_lossy(), meta.len(), mtime));
    }
    parts.sort();
    let mut hasher = DefaultHasher::new();
    parts.join("\n").hash(&mut hasher);
    Some(format!("{:016x}", hasher.finish()))
}

/// 后台线程：
/// - 非 refresh 且该根目录有可用缓存：只把缓存按批发给前端，不碰磁盘（启动秒开）；
/// - 否则（首次 / 手动重新扫描）：逐个目录算指纹，没变的复用缓存里的 SongSet，变的才 scan_set 重读；
///   全部扫完把新缓存写回。通道容量为 1，发送会阻塞到前端取走上一批，形成背压。
fn spawn_scan(root: PathBuf, cache_path: PathBuf, refresh: bool, cancel: Arc<AtomicBool>, tx: SyncSender<ScanChunk>) {
    std::thread::spawn(move || {
        let cache = read_scan_cache(&cache_path, &root);
        if !refresh {
            if let Some(cache) = &cache {
                let total = cache.entries.len();
                let mut scanned = 0usize;
                let mut batch: Vec<SongSet> = Vec::new();
                for entry in &cache.entries {
                    if cancel.load(Ordering::Relaxed) {
                        return;
                    }
                    batch.push(entry.set.clone());
                    scanned += 1;
                    if batch.len() >= SCAN_BATCH_SIZE {
                        if tx.send(ScanChunk { sets: std::mem::take(&mut batch), scanned, total, done: false }).is_err() {
                            return;
                        }
                    }
                }
                if !batch.is_empty() && tx.send(ScanChunk { sets: batch, scanned, total, done: false }).is_err() {
                    return;
                }
                let _ = tx.send(ScanChunk { sets: Vec::new(), scanned, total, done: true });
                return;
            }
        }
        let dirs = song_dirs(&root).unwrap_or_default();
        let total = dirs.len();
        let mut old: HashMap<String, (String, SongSet)> = match &cache {
            Some(c) => c.entries.iter().map(|e| (e.name.clone(), (e.sig.clone(), e.set.clone()))).collect(),
            None => HashMap::new(),
        };
        let mut entries: Vec<ScanCacheEntry> = Vec::with_capacity(total);
        let mut scanned = 0usize;
        let mut batch: Vec<SongSet> = Vec::new();
        for dir in dirs {
            if cancel.load(Ordering::Relaxed) {
                return;
            }
            let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let sig = dir_signature(&dir);
            let reused = match (&sig, old.remove(&name)) {
                (Some(sig), Some((old_sig, old_set))) if &old_sig == sig => Some((old_sig, old_set)),
                _ => None,
            };
            scanned += 1;
            let (entry_sig, set) = match reused {
                Some(pair) => pair,
                None => match scan_set(&dir) {
                    Some(set) => (sig.unwrap_or_default(), set),
                    None => continue,
                },
            };
            entries.push(ScanCacheEntry { name, sig: entry_sig, set: set.clone() });
            batch.push(set);
            if batch.len() >= SCAN_BATCH_SIZE {
                if tx.send(ScanChunk { sets: std::mem::take(&mut batch), scanned, total, done: false }).is_err() {
                    return;
                }
            }
        }
        if !batch.is_empty() && tx.send(ScanChunk { sets: batch, scanned, total, done: false }).is_err() {
            return;
        }
        let fresh = ScanCache { version: SCAN_CACHE_VERSION, root: root.to_string_lossy().into_owned(), entries };
        write_scan_cache(&cache_path, &fresh);
        let _ = tx.send(ScanChunk { sets: Vec::new(), scanned, total, done: true });
    });
}

/* ------------------------------ Tauri 命令 ------------------------------ */

/// B6/B8/B9：阻塞 IO 已移出主线程；耗时明显时在 stderr 记录一条（>=50ms 才记，避免刷屏）。
fn log_blocking_elapsed(label: &str, started: std::time::Instant) {
    let elapsed = started.elapsed();
    if elapsed.as_millis() >= 50 {
        eprintln!("[ciel] {label} blocked background thread for {} ms", elapsed.as_millis());
    }
}

/// 读取曲库。`root` 省略时使用启动时解析的默认目录；显式传入时校验目录存在并更新当前曲库。
#[tauri::command]
async fn ciel_load_library(root: Option<String>, state: State<'_, LibraryState>) -> Result<Vec<SongSet>, String> {
    let chosen = match root {
        Some(raw) if !raw.trim().is_empty() => {
            let dir = absolutize(PathBuf::from(raw.trim()));
            if !dir.is_dir() {
                return Err(format!("曲库目录不存在：{}", dir.display()));
            }
            let mut guard = state.root.write().map_err(|_| "state-unavailable".to_string())?;
            *guard = dir.clone();
            dir
        }
        _ => state
            .root
            .read()
            .map(|guard| guard.clone())
            .map_err(|_| "state-unavailable".to_string())?,
    };
    // B6：曲库扫描读盘放到阻塞线程池，命令本身立即让出主线程。
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let result = scan_library(&chosen);
        log_blocking_elapsed("ciel_load_library", started);
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

/// 开始增量扫描：立即返回 scanId，真正扫描由后台线程按批完成。
#[tauri::command]
fn ciel_scan_start(root: Option<String>, refresh: bool, app: tauri::AppHandle, state: State<'_, ScanState>, lib: State<'_, LibraryState>) -> Result<ScanStart, String> {
    let chosen = match root {
        Some(raw) if !raw.trim().is_empty() => {
            let dir = absolutize(PathBuf::from(raw.trim()));
            if !dir.is_dir() {
                return Err(format!("曲库目录不存在：{}", dir.display()));
            }
            let mut guard = lib.root.write().map_err(|_| "state-unavailable".to_string())?;
            *guard = dir.clone();
            dir
        }
        _ => lib.root.read().map_err(|_| "state-unavailable".to_string())?.clone(),
    };
    let id = state.next_id.fetch_add(1, Ordering::Relaxed);
    let cancel = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::sync_channel::<ScanChunk>(1);
    {
        let mut active = state.active.lock().map_err(|_| "state-unavailable".to_string())?;
        if let Some(old) = active.take() {
            old.cancel.store(true, Ordering::Relaxed);
        }
        *active = Some(ScanJob { id, cancel: cancel.clone(), rx });
    }
    let cache_path = scan_cache_path(&app, &chosen);
    spawn_scan(chosen, cache_path, refresh, cancel, tx);
    Ok(ScanStart { scan_id: id })
}

/// 拉取下一批；后台还没来得及扫出来时立即返回 pending（不阻塞主线程），由前端稍后再取。
#[tauri::command]
fn ciel_scan_next(scan_id: u64, state: State<'_, ScanState>) -> Result<ScanStep, String> {
    let mut active = state.active.lock().map_err(|_| "state-unavailable".to_string())?;
    let job = match active.as_ref() {
        Some(job) if job.id == scan_id => job,
        _ => return Err("scan-stale".to_string()),
    };
    match job.rx.try_recv() {
        Ok(chunk) => {
            let step = ScanStep {
                sets: chunk.sets,
                scanned: chunk.scanned,
                total: chunk.total,
                done: chunk.done,
                pending: false,
            };
            if chunk.done {
                *active = None;
            }
            Ok(step)
        }
        Err(TryRecvError::Empty) => Ok(ScanStep { sets: Vec::new(), scanned: 0, total: 0, done: false, pending: true }),
        Err(TryRecvError::Disconnected) => {
            *active = None;
            Err("scan-worker-failed".to_string())
        }
    }
}

/// 取消扫描（换目录 / 重新扫描 / 卸载时调用）：只取消匹配的 scanId。
#[tauri::command]
fn ciel_scan_cancel(scan_id: u64, state: State<'_, ScanState>) -> Result<(), String> {
    let mut active = state.active.lock().map_err(|_| "state-unavailable".to_string())?;
    if active.as_ref().map(|job| job.id == scan_id).unwrap_or(false) {
        if let Some(job) = active.take() {
            job.cancel.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

/// 规范化数据根：编译版默认系统应用数据目录（`%APPDATA%\app.ciel.desktop\ciel_data`）；
/// 旧版曾默认放在 exe 旁，首次读取时自动把那里的数据复制过来；`CIEL_DATA_DIR` 可覆盖并锁定（测试隔离用）。
const STORE_FILES: [&str; 12] = [
    "meta.json",
    "settings/app.json",
    "library/collections.json",
    "library/projects.json",
    "library/charts.json",
    "library/activity.json",
    "editor/preferences.json",
    "editor/bookmarks.json",
    "editor/versions.json",
    "editor/rate-diffs.json",
    "editor/recovery.json",
    "extra/entries.json",
];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StoreLocation {
    root: String,
    default_root: String,
    custom: bool,
    locked: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StoreLoad {
    files: BTreeMap<String, String>,
    legacy: Option<String>,
    /// 本次读取到的 manifest generation（空串表示无 manifest/平铺旧布局），保存时作为乐观并发 token 回传。
    generation: String,
    /// 升级前备份失败时仍返回已读数据并带上错误，让前端进入只读模式而不是中止启动（G2）。
    backup_error: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StorePointer {
    version: u32,
    base_dir: String,
}

fn store_env_root() -> Option<PathBuf> {
    let raw = std::env::var("CIEL_DATA_DIR").ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() { None } else { Some(PathBuf::from(trimmed)) }
}

fn default_store_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("ciel_data"))
}

/// 旧版便携布局的位置（exe 同目录的 ciel_data），仅用于一次性迁移兼容。
fn portable_store_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    Some(exe.parent()?.join("ciel_data"))
}

fn store_pointer_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("storage-location.json"))
}

fn read_store_pointer(path: &Path) -> Result<Option<PathBuf>, String> {
    // Only a missing pointer means "use defaults". Never initialise a second store on an I/O error.
    let invalid = || format!("store-pointer:{}", path.display());
    let raw = match fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && !path.is_symlink() => return Ok(None),
        Err(_) => return Err(invalid()),
    };
    let pointer: StorePointer = serde_json::from_str(&raw).map_err(|_| invalid())?;
    let base = PathBuf::from(pointer.base_dir.trim());
    if pointer.version != 1 || !base.is_absolute() { return Err(invalid()); }
    let root = base.join("ciel_data");
    fs::read_dir(&root).map_err(|_| format!("store-unavailable:{}", root.display()))?;
    Ok(Some(root))
}

/// -> (root, default_root, custom, locked)
fn resolve_store_root(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf, bool, bool), String> {
    let default_root = default_store_root(app)?;
    if let Some(root) = store_env_root() {
        return Ok((root, default_root, false, true));
    }
    if let Some(root) = read_store_pointer(&store_pointer_path(app)?)? {
        let custom = root != default_root;
        return Ok((root, default_root, custom, false));
    }
    // 旧版默认把数据放在 exe 旁；升级后默认根改到系统应用数据目录，首次读取时把旧数据复制过去。
    if let Some(portable) = portable_store_root() {
        if portable != default_root {
            migrate_portable_store_if_needed(&portable, &default_root)
                .map_err(|_| format!("store-migration:{}", portable.display()))?;
        }
    }
    Ok((default_root.clone(), default_root, false, false))
}

fn store_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    resolve_store_root(app).map(|(root, _, _, _)| root)
}

fn store_location_of(root: &Path, default_root: &Path, custom: bool, locked: bool) -> StoreLocation {
    StoreLocation {
        root: root.to_string_lossy().to_string(),
        default_root: default_root.to_string_lossy().to_string(),
        custom,
        locked,
    }
}

fn is_store_file(rel: &str) -> bool {
    STORE_FILES.contains(&rel)
}

const STORE_GENERATIONS_DIR: &str = "generations";
const STORE_MANIFEST_FILE: &str = "manifest.json";
const STORE_MANIFEST_VERSION: u32 = 1;
const STORE_KEEP_GENERATIONS: usize = 3;

#[derive(Serialize, Deserialize)]
struct StoreManifest {
    version: u32,
    generation: String,
    #[serde(default, rename = "appVersion")]
    app_version: Option<String>,
}

fn read_store_files_from_dir(root: &Path) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    for rel in STORE_FILES {
        if let Ok(text) = fs::read_to_string(root.join(rel)) {
            files.insert(rel.to_string(), text);
        }
    }
    files
}

fn safe_generation_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
}

fn read_generation_files(root: &Path, generation: &str) -> Option<BTreeMap<String, String>> {
    if !safe_generation_name(generation) { return None; }
    let files = read_store_files_from_dir(&root.join(STORE_GENERATIONS_DIR).join(generation));
    if validate_store_files(&files).is_ok() { Some(files) } else { None }
}

fn generation_dirs_newest_first(root: &Path) -> Vec<String> {
    let mut names = Vec::new();
    if let Ok(entries) = fs::read_dir(root.join(STORE_GENERATIONS_DIR)) {
        for entry in entries.flatten() {
            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                names.push(entry.file_name().to_string_lossy().to_string());
            }
        }
    }
    names.sort_by(|a, b| b.cmp(a));
    names
}

/// 读当前已提交的代：manifest 指向的 generation 优先；manifest 损坏/缺失时退回最新的完整代，再退回旧版平铺布局。
fn read_store_files(root: &Path) -> BTreeMap<String, String> {
    if let Ok(raw) = fs::read_to_string(root.join(STORE_MANIFEST_FILE)) {
        if let Ok(manifest) = serde_json::from_str::<StoreManifest>(&raw) {
            if manifest.version == STORE_MANIFEST_VERSION {
                if let Some(files) = read_generation_files(root, &manifest.generation) {
                    return files;
                }
            }
        }
    }
    for generation in generation_dirs_newest_first(root) {
        if let Some(files) = read_generation_files(root, &generation) {
            return files;
        }
    }
    read_store_files_from_dir(root)
}

fn write_atomic_text(path: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if let Ok(existing) = fs::read_to_string(path) {
        if existing == text { return Ok(()); }
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text.as_bytes()).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn validate_store_files(files: &BTreeMap<String, String>) -> Result<(), String> {
    for rel in files.keys() {
        if !is_store_file(rel) { return Err(format!("invalid-store-file:{rel}")); }
    }
    for rel in STORE_FILES {
        if !files.contains_key(rel) { return Err(format!("missing-store-file:{rel}")); }
    }
    let mut charts = serde_json::Value::Null;
    let mut projects = serde_json::Value::Null;
    for (rel, raw) in files {
        let value: serde_json::Value = serde_json::from_str(raw).map_err(|_| format!("invalid-json:{rel}"))?;
        if !value.is_object() { return Err(format!("invalid-object:{rel}")); }
        match rel.as_str() {
            "library/charts.json" => charts = value,
            "library/projects.json" => projects = value,
            _ => {}
        }
    }
    if let Some(docs) = charts.get("documents") {
        if !docs.as_object().is_some_and(|m| m.values().all(|v| v.is_string())) {
            return Err("invalid-charts".into());
        }
    }
    if let Some(sets) = projects.get("sets") {
        for set in sets.as_array().ok_or("invalid-projects")? {
            let folder = set["folder"].as_str().ok_or("invalid-folder")?;
            for diff in set["diffs"].as_array().ok_or("invalid-diffs")? {
                let file = diff["file"].as_str().ok_or("invalid-file")?;
                if !charts["documents"][format!("{folder}::{file}")].is_string() {
                    return Err("missing-chart".into());
                }
            }
        }
    }
    Ok(())
}

fn next_generation_id(root: &Path) -> String {
    let base = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let mut attempt = 0u32;
    loop {
        let id = format!("g-{:039}-{:03}", base, attempt);
        if !root.join(STORE_GENERATIONS_DIR).join(&id).exists() { return id; }
        attempt += 1;
    }
}

fn prune_store_generations(root: &Path, current: &str) {
    let generations = root.join(STORE_GENERATIONS_DIR);
    let mut kept_others = 0usize;
    for id in generation_dirs_newest_first(root) {
        if id == current || read_generation_files(root, &id).is_none() { continue; }
        if kept_others < STORE_KEEP_GENERATIONS.saturating_sub(1) { kept_others += 1; continue; }
        let _ = fs::remove_dir_all(generations.join(id));
    }
}

/// 整份布局提交：先把 12 个文件完整写进新代目录并逐字节校验，再原子替换 manifest 指针；
/// 中途失败只留下未发布的代（启动时不会读到它），旧的已提交代保持不动。
fn commit_store_files(root: &Path, files: &BTreeMap<String, String>) -> Result<String, String> {
    validate_store_files(files)?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let generations = root.join(STORE_GENERATIONS_DIR);
    fs::create_dir_all(&generations).map_err(|e| e.to_string())?;
    let id = next_generation_id(root);
    let stage = generations.join(&id);
    fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let staged = (|| -> Result<(), String> {
        for rel in STORE_FILES {
            let content = files.get(rel).ok_or_else(|| format!("missing-store-file:{rel}"))?;
            write_atomic_text(&stage.join(rel), content)?;
        }
        for rel in STORE_FILES {
            let expected = files.get(rel).ok_or_else(|| format!("missing-store-file:{rel}"))?;
            let actual = fs::read_to_string(stage.join(rel)).map_err(|e| e.to_string())?;
            if &actual != expected { return Err(format!("store-verify-failed:{rel}")); }
        }
        Ok(())
    })();
    if let Err(error) = staged {
        let _ = fs::remove_dir_all(&stage);
        return Err(error);
    }
    let manifest = StoreManifest {
        version: STORE_MANIFEST_VERSION, generation: id.clone(),
        app_version: Some(env!("CARGO_PKG_VERSION").to_owned()),
    };
    let text = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    if let Err(error) = write_atomic_text(&root.join(STORE_MANIFEST_FILE), &text) {
        let _ = fs::remove_dir_all(&stage);
        return Err(error);
    }
    prune_store_generations(root, &id);
    Ok(id)
}

fn write_store_pointer(app: &tauri::AppHandle, base_dir: Option<&str>) -> Result<(), String> {
    let path = store_pointer_path(app)?;
    match base_dir {
        None => {
            if path.exists() { fs::remove_file(&path).map_err(|e| e.to_string())?; }
            Ok(())
        }
        Some(base) => {
            let pointer = StorePointer { version: 1, base_dir: base.to_string() };
            let text = serde_json::to_string_pretty(&pointer).map_err(|e| e.to_string())?;
            write_atomic_text(&path, &text)
        }
    }
}

/// 递归复制目录内容（跳过半写的 .tmp）；用于迁移数据根并保留 cache。
fn copy_dir_contents(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        let name = entry.file_name();
        if name.to_string_lossy().ends_with(".tmp") { continue; }
        // 升级备份不随数据迁移/便携搬迁复制（G5）：新数据根里不保留旧 upgrade-backups。
        if name.to_string_lossy() == "upgrade-backups" { continue; }
        let target = dst.join(&name);
        if file_type.is_dir() {
            copy_dir_contents(&entry.path(), &target)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn target_root_for_relocate(base_dir: Option<&str>, default_root: &Path) -> Result<PathBuf, String> {
    match base_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(base) => {
            let path = PathBuf::from(base);
            if !path.is_absolute() { return Err("invalid-base-dir".into()); }
            Ok(path.join("ciel_data"))
        }
        None => Ok(default_root.to_path_buf()),
    }
}

fn ensure_relocatable_target(current: &Path, target: &Path) -> Result<(), String> {
    if current == target { return Ok(()); }
    if target.starts_with(current) { return Err("target-inside-source".into()); }
    if target.exists() {
        let mut entries = fs::read_dir(target).map_err(|e| e.to_string())?;
        if entries.next().is_some() { return Err("target-exists".into()); }
    }
    Ok(())
}

fn has_store_data(root: &Path) -> bool {
    root.join(STORE_MANIFEST_FILE).exists()
        || !generation_dirs_newest_first(root).is_empty()
        || !read_store_files(root).is_empty()
}

/// Sibling staging path for an atomic directory publication (same volume/parent as `target`).
fn staging_sibling(target: &Path, tag: &str) -> PathBuf {
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let name = target.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "ciel_data".into());
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    parent.join(format!(".{name}-{tag}-{}-{nonce}", std::process::id()))
}

/// Copy into a fresh sibling directory, then rename it onto the (empty or absent) target.
/// A failed copy leaves neither a half-filled target nor a misleading "target exists" on retry.
fn publish_copied_dir(src: Option<&Path>, target: &Path, tag: &str) -> Result<(), String> {
    let parent = target.parent().ok_or_else(|| "invalid-target".to_string())?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let stage = staging_sibling(target, tag);
    let copied = match src {
        Some(path) => copy_dir_contents(path, &stage),
        None => fs::create_dir_all(&stage).map_err(|e| e.to_string()),
    };
    if let Err(error) = copied {
        let _ = fs::remove_dir_all(&stage);
        return Err(error);
    }
    if target.exists() && fs::remove_dir(target).is_err() {
        let _ = fs::remove_dir_all(&stage);
        return Err("target-exists".into());
    }
    if let Err(error) = fs::rename(&stage, target) {
        let _ = fs::remove_dir_all(&stage);
        return Err(error.to_string());
    }
    Ok(())
}

/// 旧版便携数据根 -> 新默认数据根的一次性复制。目标已有数据、源为空或源=目标时不做事。
fn migrate_portable_store_if_needed(portable: &Path, target: &Path) -> Result<bool, String> {
    if portable == target || !has_store_data(portable) || has_store_data(target) {
        return Ok(false);
    }
    publish_copied_dir(Some(portable), target, "portable")?;
    Ok(true)
}

/// 旧版单文件只从当前数据根本身及其父目录找：默认根落在 AppData 时父目录就是旧位置；
/// 隔离/自定义数据根绝不回退读用户个人 AppData，避免测试把个人曲库设置带进来。
fn legacy_store_paths(root: &Path) -> Vec<PathBuf> {
    let mut out = vec![root.join("ciel-data.json")];
    if let Some(parent) = root.parent() {
        let old = parent.join("ciel-data.json");
        if !out.contains(&old) { out.push(old); }
    }
    out
}

#[tauri::command]
fn ciel_store_location(app: tauri::AppHandle) -> Result<StoreLocation, String> {
    let (root, default_root, custom, locked) = resolve_store_root(&app)?;
    Ok(store_location_of(&root, &default_root, custom, locked))
}

// Check the format before generation recovery can mistake a newer layout for corruption.
fn compatible_manifest(root: &Path) -> Result<Option<StoreManifest>, String> {
    let path = root.join(STORE_MANIFEST_FILE);
    let raw = match fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(format!("store-unavailable:{}", path.display())),
    };
    let unsupported = || format!("store-format:{}", path.display());
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&raw) else { return Ok(None) };
    if value.get("version").is_some() && value["version"].as_u64() != Some(STORE_MANIFEST_VERSION.into()) {
        return Err(unsupported());
    }
    let Ok(manifest) = serde_json::from_value::<StoreManifest>(value) else { return Ok(None) };
    if !safe_generation_name(&manifest.generation) { return Ok(None); }
    let meta = root.join(STORE_GENERATIONS_DIR).join(&manifest.generation).join("meta.json");
    if let Ok(raw) = fs::read_to_string(meta) {
        if let Ok(data) = serde_json::from_str::<serde_json::Value>(&raw) {
            if data.get("schemaVersion").is_some() && data["schemaVersion"].as_u64() != Some(1) {
                return Err(unsupported());
            }
        }
    }
    Ok(Some(manifest))
}

/// 升级备份保留的代数上限（G5）：只保留最近几份完整备份，避免多代升级无限膨胀。
const UPGRADE_BACKUP_KEEP: usize = 3;

/// 把已写完并带 .complete 的 stage 发布为 target；rename 失败时复查 target 的 .complete
/// （双开首次升级时另一个实例可能已抢先发布同一个 before-<ver>，G4）。
fn publish_backup_dir(stage: &Path, target: &Path) -> bool {
    match fs::rename(stage, target) {
        Ok(()) => true,
        Err(_) => target.join(".complete").is_file(),
    }
}

/// 清理过旧的 before-* 完整备份，最多保留 keep 份（按修改时间新→旧）；没有 .complete 的不参与保留计数。
fn prune_upgrade_backups(dir: &Path, keep: usize) {
    let Ok(read) = fs::read_dir(dir) else { return; };
    let mut backups: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    for entry in read.flatten() {
        let path = entry.path();
        if !path.is_dir() || !entry.file_name().to_string_lossy().starts_with("before-") { continue; }
        if !path.join(".complete").is_file() { continue; }
        let mtime = entry.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
        backups.push((mtime, path));
    }
    backups.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (_, path) in backups.into_iter().skip(keep) { let _ = fs::remove_dir_all(path); }
}

// A verified flat layout can be restored without the generation pointer or any cache.
fn backup_before_upgrade(root: &Path, files: &BTreeMap<String, String>, legacy: Option<&str>) -> Result<(), String> {
    if files.is_empty() && legacy.is_none() { return Ok(()); }
    let dir = root.join("upgrade-backups");
    let target = dir.join(concat!("before-", env!("CARGO_PKG_VERSION")));
    let failure = || format!("store-backup:{}", target.display());
    fs::create_dir_all(&dir).map_err(|_| failure())?;
    if dir.is_symlink() || target.is_symlink() { return Err(failure()); }
    if target.exists() {
        if !target.join(".complete").is_file() { return Err(failure()); }
        prune_upgrade_backups(&dir, UPGRADE_BACKUP_KEEP);
        return Ok(());
    }
    let stage = dir.join(next_generation_id(&dir));
    fs::create_dir(&stage).map_err(|_| failure())?;
    let write = |name: &str, text: &str| -> Result<(), String> {
        let path = stage.join(name);
        write_atomic_text(&path, text).map_err(|_| failure())?;
        if fs::read_to_string(path).map_err(|_| failure())? != text { return Err(failure()); }
        Ok(())
    };
    let result = (|| {
        for (name, text) in files {
            if !is_store_file(name) { return Err(failure()); }
            write(name, text)?;
        }
        if files.is_empty() {
            if let Some(text) = legacy { write("ciel-data.json", text)?; }
        }
        write(".complete", env!("CARGO_PKG_VERSION"))?;
        if publish_backup_dir(&stage, &target) { Ok(()) } else { Err(failure()) }
    })();
    if result.is_err() || stage.exists() { let _ = fs::remove_dir_all(&stage); }
    if result.is_ok() { prune_upgrade_backups(&dir, UPGRADE_BACKUP_KEEP); }
    result
}

/// 串行化所有会读/写/迁移同一数据根的 store 操作（load/save/relocate）。
/// relocate 会复制数据根、切换指针再删除旧根；若 200ms 防抖触发的 save 在迁移窗口里
/// 解析到旧根并提交，旧根随后被删就会丢数据。三条命令都只在 spawn_blocking 线程里
/// 持有该进程级锁，不占 Tauri 主线程；ciel_store_location 保持无锁只读指针，避免长迁移冻 UI。
static STORE_LOCK: Mutex<()> = Mutex::new(());

fn with_store_lock<T>(operation: impl FnOnce() -> T) -> T {
    // 单次操作 panic 不应毒化后续所有保存/读取；取回 poisoned 内部值继续串行。
    let _guard = STORE_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    operation()
}

/// 读规范化数据根里的固定布局文件；另回报旧版单文件 ciel-data.json（首次升级迁移用）。
/// 磁盘读取与升级前备份都在阻塞线程池执行（G3），不占主线程；备份失败不中止启动，
/// 而是带上 backup_error 返回已读数据，让前端进入只读模式并可导出备份（G2）。
#[tauri::command]
async fn ciel_store_load(app: tauri::AppHandle) -> Result<StoreLoad, String> {
    tauri::async_runtime::spawn_blocking(move || with_store_lock(|| load_store(&app)))
        .await
        .map_err(|error| error.to_string())?
}

/// 升级前备份失败的原因（供 load_store 报告给前端进入只读模式）。版本一致时不需要备份，返回 None。
fn upgrade_backup_error(root: &Path, files: &BTreeMap<String, String>, legacy: Option<&str>, current_version: Option<&str>) -> Option<String> {
    if current_version == Some(env!("CARGO_PKG_VERSION")) { return None; }
    backup_before_upgrade(root, files, legacy).err()
}

fn load_store(app: &tauri::AppHandle) -> Result<StoreLoad, String> {
    let (root, _, _, _) = resolve_store_root(app)?;
    let manifest = compatible_manifest(&root)?;
    let generation = manifest.as_ref().map(|m| m.generation.clone()).unwrap_or_default();
    let files = read_store_files(&root);
    if files.is_empty() && (root.join(STORE_MANIFEST_FILE).exists() || !generation_dirs_newest_first(&root).is_empty()) {
        return Err("No readable Ciel storage generation".into());
    }
    let mut legacy = None;
    for candidate in legacy_store_paths(&root) {
        if let Ok(text) = fs::read_to_string(&candidate) {
            legacy = Some(text);
            break;
        }
    }
    let backup_error = upgrade_backup_error(&root, &files, legacy.as_deref(), manifest.and_then(|m| m.app_version).as_deref());
    Ok(StoreLoad { files, legacy, generation, backup_error })
}

/// 事务式提交完整规范化布局：新代写全并校验 → 原子切换 manifest；写一半失败不会影响已提交数据。
/// expected_generation 是加载时拿到的 token：磁盘 manifest 已被其它实例更新则拒绝覆盖（store-external-change）。
#[tauri::command]
async fn ciel_store_save(app: tauri::AppHandle, files: BTreeMap<String, String>, expected_generation: Option<String>) -> Result<String, String> {
    // B8：全量校验、写代与逐字节回读都在阻塞线程池执行，不占 Tauri 主线程。
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let result = with_store_lock(|| {
            let (root, _, _, _) = resolve_store_root(&app)?;
            store_save_at(&root, &files, expected_generation.as_deref())
        });
        log_blocking_elapsed("ciel_store_save", started);
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

/// 在已持有 STORE_LOCK 的前提下把整份 store 提交到 root；expected_generation 防止覆盖其它实例。
fn store_save_at(root: &Path, files: &BTreeMap<String, String>, expected_generation: Option<&str>) -> Result<String, String> {
    let manifest = compatible_manifest(root)?;
    let current = manifest.as_ref().map(|m| m.generation.clone()).unwrap_or_default();
    if let Some(expected) = expected_generation {
        if expected != current { return Err("store-external-change".into()); }
    }
    commit_store_files(root, files)
}

/// 把数据根迁到 `<baseDir>/ciel_data`（或恢复默认）；旧目录在复制且写指针成功后删除。
#[tauri::command]
async fn ciel_store_relocate(app: tauri::AppHandle, base_dir: Option<String>) -> Result<StoreLocation, String> {
    // B9：递归复制/删除整个数据根在阻塞线程池执行；全程持 STORE_LOCK，迁移期间 load/save 排队等待。
    tauri::async_runtime::spawn_blocking(move || {
    let started = std::time::Instant::now();
    let result = with_store_lock(|| {
    let (current, default_root, _, locked) = resolve_store_root(&app)?;
    if locked { return Err("locked-by-env".into()); }
    relocate_store_at(&current, &default_root, base_dir.as_deref(), |pointer_base| write_store_pointer(&app, pointer_base))
    });
    log_blocking_elapsed("ciel_store_relocate", started);
    result
    })
    .await
    .map_err(|error| error.to_string())?
}

/// 在已持有 STORE_LOCK 的前提下迁移数据根：复制成功并写入新指针后才删除旧目录。
fn relocate_store_at(
    current: &Path,
    default_root: &Path,
    base_dir: Option<&str>,
    write_pointer: impl FnOnce(Option<&str>) -> Result<(), String>,
) -> Result<StoreLocation, String> {
    let target = target_root_for_relocate(base_dir, default_root)?;
    ensure_relocatable_target(current, &target)?;
    if current != target {
        publish_copied_dir(if current.exists() { Some(current) } else { None }, &target, "relocate")?;
        let pointer_base = if target == default_root {
            None
        } else {
            base_dir.map(str::trim).filter(|s| !s.is_empty())
        };
        if let Err(error) = write_pointer(pointer_base) {
            let _ = fs::remove_dir_all(&target);
            return Err(error);
        }
        if current.exists() { let _ = fs::remove_dir_all(current); }
    } else if target == default_root {
        write_pointer(None)?;
    } else if let Some(base) = base_dir.map(str::trim).filter(|s| !s.is_empty()) {
        write_pointer(Some(base))?;
    }
    Ok(store_location_of(&target, default_root, target != default_root, false))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct BpmGuess {
    bpm: f64,
    offset_ms: f64,
}

/// 把 ciel:// / http://ciel.localhost/ 资源 URL 解回曲库内的真实文件路径（拒绝 data/blob URL 与越界路径）。
fn asset_url_to_library_file(url: &str) -> Result<PathBuf, String> {
    let raw = url
        .strip_prefix("http://ciel.localhost/")
        .or_else(|| url.strip_prefix("ciel://localhost/"))
        .ok_or_else(|| "unsupported-audio-url".to_string())?;
    let decoded = percent_decode(raw.trim_start_matches('/'));
    if decoded.is_empty() {
        return Err("invalid-path".to_string());
    }
    let real = fs::canonicalize(PathBuf::from(&decoded)).map_err(|_| "audio-not-found".to_string())?;
    if !real.is_file() {
        return Err("audio-not-found".to_string());
    }
    Ok(real)
}

/// 编辑器「检测 BPM」：对当前歌曲的音频估一个**整首单一**的 BPM 与 offset 建议值。
/// 传了 `bpm` 时按这个已知 BPM 只算 offset（不重新估 BPM）。
/// 只返回结果，不写谱；调用方（前端）负责按 Rate 缩放并让用户确认应用。
#[tauri::command]
async fn ciel_detect_bpm(
    audio_url: String,
    bpm: Option<f64>,
    state: State<'_, LibraryState>,
) -> Result<BpmGuess, String> {
    let root = state
        .root
        .read()
        .map_err(|_| "state-unavailable".to_string())?
        .clone();
    // B9：读音频与 BPM 分析（解码/计算）在阻塞线程池执行。
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let result = (|| {
            let real = asset_url_to_library_file(&audio_url)?;
            let root_real = fs::canonicalize(&root).map_err(|_| "library-not-found".to_string())?;
            if !real.starts_with(&root_real) {
                return Err("forbidden".to_string());
            }
            let result = ciel_bpm::analyze_file(&real, bpm).map_err(|e| format!("detect-failed: {e}"))?;
            Ok(BpmGuess { bpm: result.bpm, offset_ms: result.offset_ms })
        })();
        log_blocking_elapsed("ciel_detect_bpm", started);
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

/// 当前曲库根目录（界面面包屑展示用）。
#[tauri::command]
fn ciel_library_info(state: State<'_, LibraryState>) -> Result<LibraryInfo, String> {
    let root = state
        .root
        .read()
        .map_err(|_| "state-unavailable".to_string())?;
    Ok(LibraryInfo {
        root: root.to_string_lossy().into_owned(),
    })
}

/// 单个路径段：非空、非 . / ..、不含分隔符/空字符/冒号，且路径解析后只有一个 Normal 段。
fn is_segment(value: &str) -> bool {
    if value.is_empty() || value == "." || value == ".." {
        return false;
    }
    if value.contains('/') || value.contains('\\') || value.contains('\0') || value.contains(':') {
        return false;
    }
    let mut parts = Path::new(value).components();
    matches!((parts.next(), parts.next()), (Some(Component::Normal(_)), None))
}

#[derive(Deserialize)]
struct LibraryChartWrite {
    folder: String,
    file: String,
    text: String,
    /// 新文件（如新建 Rate）时置 true：目标已存在则拒绝覆盖并整批失败（"exists"）。
    #[serde(default)]
    exclusive: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LibraryAssetWrite {
    folder: String,
    name: String,
    data_url: String,
}

mod library_save;
mod storyboard;
mod video_save;

/// 读取曲目目录下单个 .osu 的文本；拒绝路径穿越与经符号链接逃出曲库。
#[tauri::command]
async fn ciel_load_chart(folder: String, file: String, state: State<'_, LibraryState>) -> Result<ChartDoc, String> {
    let root = state
        .root
        .read()
        .map(|guard| guard.clone())
        .map_err(|_| "state-unavailable".to_string())?;
    // B6：canonicalize/读文件的路径校验与读盘放在阻塞线程池执行。
    tauri::async_runtime::spawn_blocking(move || {
    let started = std::time::Instant::now();
    let result = (|| {
    let is_osu = file.len() > 4 && file.to_ascii_lowercase().ends_with(".osu");
    if !is_segment(&folder) || !is_segment(&file) || !is_osu {
        return Err("invalid-params".to_string());
    }
    let root_real = fs::canonicalize(&root).map_err(|_| "not-found".to_string())?;
    let set_dir = root.join(&folder);
    if !set_dir.is_dir() {
        return Err("not-found".to_string());
    }
    let real_dir = fs::canonicalize(&set_dir).map_err(|_| "not-found".to_string())?;
    let real_target = fs::canonicalize(set_dir.join(&file)).map_err(|_| "not-found".to_string())?;
    if real_dir.parent() != Some(root_real.as_path())
        || real_target.parent() != Some(real_dir.as_path())
        || !real_target.starts_with(&root_real)
    {
        return Err("forbidden".to_string());
    }
    if !real_target.is_file() {
        return Err("not-found".to_string());
    }
    let bytes = fs::read(&real_target).map_err(|_| "read-failed".to_string())?;
    Ok(ChartDoc {
        folder,
        file,
        text: String::from_utf8_lossy(&bytes).into_owned(),
    })
    })();
    log_blocking_elapsed("ciel_load_chart", started);
    result
    })
    .await
    .map_err(|error| error.to_string())?
}

/* ------------------------------ ciel 资源协议 ------------------------------ */

fn mime_for(path: &Path) -> &'static str {
    match ext_lower(&path.to_string_lossy()).as_str() {
        "mp3" => "audio/mpeg",
        "ogg" | "oga" => "audio/ogg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "m4a" | "aac" => "audio/mp4",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "avi" => "video/x-msvideo",
        "json" => "application/json",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// 解析单段 Range 请求头（`bytes=start-end` / `bytes=start-` / `bytes=-suffix`）；不可满足或格式错误返回 None。
fn parse_range(header: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (from, to) = first.split_once('-')?;
    let from = from.trim();
    let to = to.trim();
    if from.is_empty() {
        let suffix: u64 = to.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        return Some((start, total - 1));
    }
    let start: u64 = from.parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if to.is_empty() {
        total - 1
    } else {
        let end: u64 = to.parse().ok()?;
        if end < start {
            return None;
        }
        end.min(total - 1)
    };
    Some((start, end))
}

fn reply(status: u16, headers: &[(&str, String)], body: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    let mut res = Response::new(Cow::Owned(body));
    *res.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    {
        let map = res.headers_mut();
        map.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        for (name, value) in headers {
            if let (Ok(name), Ok(value)) = (
                HeaderName::from_bytes(name.as_bytes()),
                HeaderValue::from_str(value),
            ) {
                map.insert(name, value);
            }
        }
    }
    res
}

fn plain_error(status: u16, message: &str) -> Response<Cow<'static, [u8]>> {
    reply(
        status,
        &[("content-type", "text/plain; charset=utf-8".to_string())],
        message.as_bytes().to_vec(),
    )
}

fn read_range(path: &Path, start: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut file = fs::File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut buf = vec![0u8; len as usize];
    file.read_exact(&mut buf)?;
    Ok(buf)
}

/// `ciel://`（Windows 下为 http://ciel.localhost/）只读资源协议：路径为 encodeURIComponent 后的绝对文件路径，
/// 必须位于当前曲库根目录内。支持单段 Range 以便 <audio>/<video> 拖动进度；响应带 CORS 头供波形 fetch 使用。
fn handle_asset(ctx: UriSchemeContext<'_, Wry>, request: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let method = request.method().as_str().to_string();
    if method == "OPTIONS" {
        return reply(
            204,
            &[
                (
                    "access-control-allow-methods",
                    "GET, HEAD, OPTIONS".to_string(),
                ),
                ("access-control-allow-headers", "Range".to_string()),
                ("access-control-max-age", "600".to_string()),
            ],
            Vec::new(),
        );
    }
    if method != "GET" && method != "HEAD" {
        return reply(
            405,
            &[
                ("allow", "GET, HEAD, OPTIONS".to_string()),
                ("content-type", "text/plain; charset=utf-8".to_string()),
            ],
            b"method-not-allowed".to_vec(),
        );
    }
    let encoded = request.uri().path().trim_start_matches('/').to_string();
    let decoded = percent_decode(&encoded);
    if decoded.is_empty() {
        return plain_error(400, "invalid-path");
    }
    let state = ctx.app_handle().state::<LibraryState>();
    let root = match state.root.read() {
        Ok(guard) => guard.clone(),
        Err(_) => return plain_error(500, "state-unavailable"),
    };
    let root_real = match fs::canonicalize(&root) {
        Ok(path) => path,
        Err(_) => return plain_error(404, "not-found"),
    };
    // 先做字面检查再规范化：拒绝含 .. 的路径与指向曲库以外的符号链接。
    let candidate = PathBuf::from(&decoded);
    let real = match fs::canonicalize(&candidate) {
        Ok(path) => path,
        Err(_) => return plain_error(404, "not-found"),
    };
    if !real.starts_with(&root_real) {
        return plain_error(403, "forbidden");
    }
    let meta = match fs::metadata(&real) {
        Ok(meta) if meta.is_file() => meta,
        _ => return plain_error(404, "not-found"),
    };
    let total = meta.len();
    let mime = mime_for(&real);
    let is_head = method == "HEAD";
    let range_header = request
        .headers()
        .get(RANGE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.to_string());
    let mut status: u16 = 200;
    let mut start: u64 = 0;
    let mut end: u64 = total.saturating_sub(1);
    if let Some(header) = range_header {
        match parse_range(&header, total) {
            Some((from, to)) => {
                status = 206;
                start = from;
                end = to;
            }
            None => {
                return reply(
                    416,
                    &[
                        ("content-range", format!("bytes */{}", total)),
                        ("content-type", "text/plain; charset=utf-8".to_string()),
                    ],
                    Vec::new(),
                );
            }
        }
    }
    let body_len = if total == 0 { 0 } else { end - start + 1 };
    let mut headers: Vec<(&str, String)> = vec![
        ("content-type", mime.to_string()),
        ("accept-ranges", "bytes".to_string()),
        ("cache-control", "no-store".to_string()),
        ("content-length", body_len.to_string()),
    ];
    if status == 206 {
        headers.push(("content-range", format!("bytes {}-{}/{}", start, end, total)));
    }
    let body = if is_head || body_len == 0 {
        Vec::new()
    } else {
        match read_range(&real, start, body_len) {
            Ok(bytes) => bytes,
            Err(_) => return plain_error(500, "read-failed"),
        }
    };
    reply(status, &headers, body)
}

// Let WebView2 compose the splash while DWM keeps the native surface off screen.
#[cfg(windows)]
fn cloak_startup(window: &tauri::WebviewWindow<Wry>, cloak: bool) -> bool {
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK};
    let Ok(hwnd) = window.hwnd() else { return false };
    let value = i32::from(cloak);
    // SAFETY: hwnd belongs to this live window. DWMWA_CLOAK reads a Win32 BOOL
    // synchronously, so the four-byte value remains valid throughout the call.
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_CLOAK,
            std::ptr::addr_of!(value).cast(),
            std::mem::size_of_val(&value) as u32,
        )
        .is_ok()
    }
}

#[cfg(not(windows))]
fn cloak_startup(_: &tauri::WebviewWindow<Wry>, _: bool) -> bool { false }

struct StartupWindow {
    pending: AtomicBool,
    cloaked: AtomicBool,
    main_ready: AtomicBool,
    splash_ready: AtomicBool,
}

fn reveal_startup_window(window: &tauri::WebviewWindow<Wry>) -> Result<(), String> {
    let startup = window.state::<StartupWindow>();
    if !startup.pending.swap(false, Ordering::AcqRel) {
        return Ok(());
    }
    let splash = window.get_webview_window("splash");
    if let Some(panel) = &splash {
        // Keep the small window over the prepared library only during the handoff.
        let _ = panel.set_always_on_top(true);
    }
    let result = if startup.cloaked.load(Ordering::Acquire) && !cloak_startup(window, false) {
        Err("Could not reveal startup surface".to_string())
    } else {
        window.show().map_err(|error| error.to_string())
    };
    if let Err(error) = result {
        if let Some(panel) = splash {
            let _ = panel.set_always_on_top(false);
        }
        startup.pending.store(true, Ordering::Release);
        return Err(error);
    }
    let _ = window.eval("document.documentElement.classList.add('ciel-revealed')");
    if let Some(panel) = splash {
        let _ = panel.eval("document.documentElement.classList.add('leaving')");
        // Native cleanup must not depend on animationend in a throttled WebView.
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(360));
            if let Err(error) = panel.destroy() {
                let _ = panel.hide();
                eprintln!("[ciel] splash cleanup: {error}");
            }
        });
    }
    Ok(())
}

#[tauri::command]
fn ciel_startup_ready(window: tauri::WebviewWindow<Wry>) -> Result<(), String> {
    let state = window.state::<StartupWindow>();
    match window.label() {
        "main" => state.main_ready.store(true, Ordering::SeqCst),
        "splash" => state.splash_ready.store(true, Ordering::SeqCst),
        _ => return Err("Unexpected startup window".into()),
    }
    if state.main_ready.load(Ordering::SeqCst) && state.splash_ready.load(Ordering::SeqCst) {
        if let Some(main) = window.get_webview_window("main") {
            reveal_startup_window(&main)?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn ciel_open_chart_text(app: tauri::AppHandle, text: String) -> Result<(), String> {
    // B6：快照写盘与启动查看器在阻塞线程池执行，避免大谱面文本冻结主线程。
    tauri::async_runtime::spawn_blocking(move || {
    let started = std::time::Instant::now();
    let result = (|| {
    use std::io::Write;
    // Only expose a text snapshot. Never dispatch a caller-provided path or .osu association.
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("chart-text");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("Ciel-{:x}.osu.txt", md5::compute(text.as_bytes())));
    match fs::File::create_new(&path) {
        Ok(mut file) => {
            if let Err(err) = file.write_all(text.as_bytes()) {
                drop(file);
                let _ = fs::remove_file(&path);
                return Err(err.to_string());
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            if path.is_symlink() || fs::read(&path).map_err(|e| e.to_string())? != text.as_bytes() {
                return Err("Text snapshot changed".into());
            }
        }
        Err(e) => return Err(e.to_string()),
    }
    std::process::Command::new("explorer.exe").arg(path).spawn().map_err(|e| e.to_string())?;
    Ok(())
    })();
    log_blocking_elapsed("ciel_open_chart_text", started);
    result
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn ciel_open_repository(releases: Option<bool>) -> Result<(), String> {
    let package: serde_json::Value = serde_json::from_str(include_str!("../../package.json"))
        .map_err(|err| err.to_string())?;
    let url = package["repository"]["url"]
        .as_str()
        .filter(|url| url.starts_with("https://github.com/"))
        .ok_or("Invalid repository URL")?;
    let opener = if cfg!(windows) {
        "explorer.exe"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    let suffix = if releases.unwrap_or(false) { "/releases" } else { "" };
    let mut child = std::process::Command::new(opener)
        .arg(format!("{}{suffix}", url.trim_end_matches(".git")))
        .spawn()
        .map_err(|err| err.to_string())?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

fn main() {
    let initial_root = default_root();
    tauri::Builder::default()
        .manage(StartupWindow {
            pending: AtomicBool::new(true),
            cloaked: AtomicBool::new(false),
            main_ready: AtomicBool::new(false),
            splash_ready: AtomicBool::new(false),
        })
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("missing main window")?;
            let handle = app.handle().clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    video_save::abort_active();
                    if let Some(panel) = handle.get_webview_window("splash") {
                        let _ = panel.destroy();
                    }
                }
            });
            if cloak_startup(&window, true) {
                app.state::<StartupWindow>().cloaked.store(true, Ordering::Release);
                window.show()?;
            }
            std::thread::spawn(move || {
                // Also reveal error UI when the renderer fails before its first frame.
                std::thread::sleep(std::time::Duration::from_secs(5));
                if let Err(error) = reveal_startup_window(&window) {
                    eprintln!("[ciel] startup fallback: {error}");
                }
            });
            Ok(())
        })
        .plugin(tauri_plugin_frame::FramePluginBuilder::new().auto_titlebar(true).build())
        .plugin(tauri_plugin_dialog::init())
        .manage(LibraryState {
            root: RwLock::new(initial_root),
        })
        .manage(ScanState::new())
        .register_uri_scheme_protocol(ASSET_SCHEME, handle_asset)
        .invoke_handler(tauri::generate_handler![
            ciel_open_repository,
            ciel_open_chart_text,
            relay::ciel_relay,
            ciel_startup_ready,
            ciel_load_library,
            ciel_library_info,
            ciel_load_chart,
            storyboard::ciel_load_storyboard,
            library_save::ciel_library_baseline,
            library_save::ciel_save_library_project,
            ciel_scan_start,
            ciel_scan_next,
            ciel_scan_cancel,
            ciel_store_load,
            ciel_store_save,
            ciel_store_location,
            ciel_store_relocate,
            ciel_detect_bpm,
            video_save::ciel_video_file_begin,
            video_save::ciel_video_file_chunk,
            video_save::ciel_video_file_finish
        ])
        .run(tauri::generate_context!())
        .expect("error while running Ciel");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    const SAMPLE: &str = concat!(
        "osu file format v14\r\n\r\n[General]\r\nAudioFilename: audio.mp3\r\nPreviewTime: 1500\r\nMode: 3\r\n\r\n",
        "[Metadata]\r\nTitle:Example Song\r\nTitleUnicode: 不应匹配\r\nArtist:Test Artist\r\nCreator:Mapper\r\n\r\n",
        "[Difficulty]\r\nCircleSize:4\r\nOverallDifficulty:8.5\r\nHPDrainRate:6\r\n\r\n",
        "[Events]\r\n0,0,\"bg image.png\",0,0\r\n\r\n",
        "[TimingPoints]\r\n0,352.941176470588,4,2,1,100,1,0\r\n1000,-100,4,2,1,100,0,0\r\n",
        "[Notes]\r\n0,0,0,100,0,0,0\r\n",
    );

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ciel-{}-{}-{}", tag, std::process::id(), nanos));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn store_pointer_distinguishes_first_launch_from_unavailable_data() {
        let base = temp_dir("custom-location");
        let path = base.join("storage-location.json");
        assert_eq!(read_store_pointer(&path).unwrap(), None);
        for invalid in ["{", r#"{"version":1,"baseDir":"relative"}"#] {
            fs::write(&path, invalid).unwrap();
            assert!(read_store_pointer(&path).unwrap_err().starts_with("store-pointer:"));
        }
        let mut pointer = StorePointer { version: 2, base_dir: base.display().to_string() };
        fs::write(&path, serde_json::to_vec(&pointer).unwrap()).unwrap();
        assert!(read_store_pointer(&path).unwrap_err().starts_with("store-pointer:"));
        pointer.version = 1;
        fs::write(&path, serde_json::to_vec(&pointer).unwrap()).unwrap();
        let root = base.join("ciel_data");
        assert!(read_store_pointer(&path).unwrap_err().starts_with("store-unavailable:"));
        assert!(!root.exists());
        fs::create_dir(&root).unwrap();
        assert_eq!(read_store_pointer(&path).unwrap(), Some(root));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn chart_sort_uses_red_points_and_last_release() {
        let text = "[TimingPoints]\n0,500,4,1,0,100,1,0\n10,20,4,1,0,100,0,0\n20,250,4,1,0,100,1,0\n[HitObjects]\n64,192,3000,1,0\n192,192,1000,128,0,9000:0:0:0:0:";
        assert_eq!(chart_sort_metrics(text), (Some(240.0), Some(8000.0)));
        assert_eq!(chart_sort_metrics("[HitObjects]\n"), (None, None));
    }

    #[test]
    fn reads_fields_and_timing_from_crlf_osu() {
        assert_eq!(field(SAMPLE, "Title"), "Example Song");
        assert_eq!(field(SAMPLE, "TitleUnicode"), "不应匹配");
        assert_eq!(field(SAMPLE, "AudioFilename"), "audio.mp3");
        assert_eq!(field(SAMPLE, "Version"), "");
        assert_eq!(preview_time_ms(SAMPLE), 1500);
        assert_eq!(background_name(SAMPLE).as_deref(), Some("bg image.png"));
        assert_eq!(diff_bpm(SAMPLE), Some(170.0));
        assert_eq!(diff_bpm("[TimingPoints]\n0,-100,4,2,1,100,0,0\n"), None);
        assert_eq!(diff_bpm("[TimingPoints]\n0,500,4,2,1,100,1,0\n"), Some(120.0));
        assert_eq!(preview_time_ms("PreviewTime: -1\n"), 0);
    }

    #[test]
    fn scans_set_with_same_shape_as_vite_api() {
        let root = temp_dir("scan");
        let set_dir = root.join("Song One");
        fs::create_dir_all(&set_dir).unwrap();
        // 非 mania 谱面不进入 diffs，也不影响 mania 谱面的元数据。
        fs::write(set_dir.join("a std.osu"), "osu file format v14\n[General]\nMode: 0\n[Metadata]\nTitle:Other\n").unwrap();
        fs::write(set_dir.join("b chart.osu"), SAMPLE).unwrap();
        fs::write(set_dir.join("audio.mp3"), b"fake").unwrap();
        fs::write(set_dir.join("bg image.png"), b"fake").unwrap();

        let set = scan_set(&set_dir).expect("set");
        assert_eq!(set.folder, "Song One");
        assert_eq!(set.title, "Example Song");
        assert_eq!(set.artist, "Test Artist");
        assert_eq!(set.creator, "Mapper");
        assert_eq!(set.diffs.len(), 1);
        let diff = &set.diffs[0];
        assert_eq!(diff.file, "b chart.osu");
        assert_eq!((diff.keys, diff.od, diff.hp), (4, 8.5, 6.0));
        assert_eq!(diff.bpm, Some(170.0));
        assert_eq!(diff.preview_time_ms, 1500);

        let audio = diff.audio.clone().expect("diff audio url");
        assert!(audio.starts_with("http://ciel.localhost/") || audio.starts_with("ciel://localhost/"));
        assert!(percent_decode(audio.split('/').last().unwrap()).ends_with("audio.mp3"));
        let bg = diff.bg.clone().expect("diff bg url");
        assert!(bg.contains("bg%20image.png"), "bg url must encode spaces: {}", bg);
        assert_eq!(set.audio.as_deref(), Some(audio.as_str()));
        assert!(set.cover.as_deref().unwrap_or("").contains("bg%20image.png"));
        assert!(set.updated > 0.0);

        let json = serde_json::to_value(&set).unwrap();
        for key in ["folder", "title", "artist", "creator", "cover", "audio", "updated", "bpm", "diffs"] {
            assert!(json.get(key).is_some(), "missing key {}", key);
        }
        for key in ["file", "name", "keys", "od", "hp", "bpm", "previewTimeMs", "audio", "bg"] {
            assert!(json["diffs"][0].get(key).is_some(), "missing diff key {}", key);
        }
        assert_eq!(scan_library(&root).unwrap().len(), 1);
        assert!(scan_library(&root.join("missing")).unwrap().is_empty());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn asset_url_matches_encode_uri_component_roundtrip() {
        let sample = "C:\\Songs\\曲目 #1\\a.mp3";
        let url = asset_url(Path::new(sample));
        let encoded = encode_uri_component(sample);
        assert_eq!(encoded, "C%3A%5CSongs%5C%E6%9B%B2%E7%9B%AE%20%231%5Ca.mp3");
        assert_eq!(url, format!("http://ciel.localhost/{}", encoded));
        assert_eq!(percent_decode(&encoded), sample);
        let _ = cfg!(any(windows, target_os = "android"));
    }

    #[test]
    fn parse_range_supports_single_ranges_and_rejects_bad_ones() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=100-", 1000), Some((100, 999)));
        assert_eq!(parse_range("bytes=-50", 1000), Some((950, 999)));
        assert_eq!(parse_range("bytes=-5000", 1000), Some((0, 999)));
        assert_eq!(parse_range("bytes=0-5000", 1000), Some((0, 999)));
        assert_eq!(parse_range("bytes=0-0", 1000), Some((0, 0)));
        assert_eq!(parse_range("bytes=5-2", 1000), None);
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=0-1", 0), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
    }

    #[test]
    fn chart_params_must_be_single_segments() {
        assert!(is_segment("b chart.osu"));
        assert!(is_segment("曲目 1"));
        for bad in ["", ".", "..", "../a", "a/b", "a\\b", "C:evil", "a:b", "a\0b"] {
            assert!(!is_segment(bad), "should reject {:?}", bad);
        }
    }

    fn drain_scan(rx: &Receiver<ScanChunk>) -> Vec<SongSet> {
        let mut out = Vec::new();
        loop {
            let chunk = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("scan worker stalled");
            out.extend(chunk.sets);
            if chunk.done {
                return out;
            }
        }
    }

    #[test]
    fn scan_streams_in_small_batches_and_ends_done() {
        let root = temp_dir("stream");
        let count = SCAN_BATCH_SIZE * 2 + 3;
        for i in 0..count {
            let dir = root.join(format!("set-{:03}", i));
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("a.osu"), SAMPLE).unwrap();
        }
        let (tx, rx) = mpsc::sync_channel(1);
        let cancel = Arc::new(AtomicBool::new(false));
        spawn_scan(root.clone(), root.join("scan-cache.json"), false, cancel, tx);
        let mut chunks = Vec::new();
        let mut done = false;
        while !done {
            let chunk = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("scan worker stalled");
            done = chunk.done;
            chunks.push(chunk);
        }
        assert!(chunks.len() >= 3, "expected multiple batches, got {}", chunks.len());
        assert!(chunks.iter().all(|c| c.sets.len() <= SCAN_BATCH_SIZE), "a batch exceeded SCAN_BATCH_SIZE");
        assert_eq!(chunks.iter().map(|c| c.sets.len()).sum::<usize>(), count);
        let last = chunks.last().unwrap();
        assert!(last.sets.is_empty());
        assert_eq!((last.scanned, last.total), (count, count));
        let mut prev = 0;
        for c in &chunks {
            assert!(c.scanned >= prev, "progress went backwards");
            prev = c.scanned;
        }
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn cancelled_scan_stops_without_emitting_batches() {
        let root = temp_dir("cancel");
        for i in 0..8 {
            let dir = root.join(format!("c{}", i));
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("a.osu"), SAMPLE).unwrap();
        }
        let (tx, rx) = mpsc::sync_channel(1);
        spawn_scan(root.clone(), root.join("cancel-cache.json"), false, Arc::new(AtomicBool::new(true)), tx);
        match rx.recv_timeout(std::time::Duration::from_secs(10)) {
            Ok(_) => panic!("cancelled scan should not emit batches"),
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => panic!("cancelled scan kept running"),
        }
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn scan_cache_reuses_unchanged_dirs_and_refreshes_changed_ones() {
        let root = temp_dir("cache");
        for name in ["a", "b", "c"] {
            let dir = root.join(name);
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("a.osu"), SAMPLE.replace("Example Song", &format!("Song-{}", name))).unwrap();
        }
        let cache_dir = temp_dir("cachefile");
        let cache_path = cache_dir.join("library-test.json");
        // 第一次：无缓存 → 全量扫描并写缓存
        let (tx, rx) = mpsc::sync_channel(1);
        spawn_scan(root.clone(), cache_path.clone(), false, Arc::new(AtomicBool::new(false)), tx);
        let first = drain_scan(&rx);
        assert_eq!(first.len(), 3);
        assert!(cache_path.is_file(), "first scan must write the cache file");
        // 篡改 a 的缓存 set（sig 保持），再改 b 的磁盘文件
        let mut cache: ScanCache = serde_json::from_str(&fs::read_to_string(&cache_path).unwrap()).unwrap();
        for e in cache.entries.iter_mut() {
            if e.name == "a" {
                e.set.title = "FROM-CACHE".to_string();
            }
        }
        fs::write(&cache_path, serde_json::to_string(&cache).unwrap()).unwrap();
        let b_dir = root.join("b");
        fs::write(b_dir.join("a.osu"), SAMPLE.replace("Example Song", "Song-b-changed")).unwrap();
        // 重新扫描：a 指纹没变 → 复用缓存值（证明没重读文件）；b 文件变了 → 重新解析
        let (tx, rx) = mpsc::sync_channel(1);
        spawn_scan(root.clone(), cache_path.clone(), true, Arc::new(AtomicBool::new(false)), tx);
        let second: HashMap<String, SongSet> = drain_scan(&rx).into_iter().map(|s| (s.folder.clone(), s)).collect();
        assert_eq!(second.get("a").unwrap().title, "FROM-CACHE", "unchanged dir should reuse the cached set");
        assert_eq!(second.get("b").unwrap().title, "Song-b-changed", "changed dir should be re-parsed");
        assert_eq!(second.get("c").unwrap().title, "Song-c", "other unchanged dir reuses its cached set");
        // 非 refresh 且有缓存：不再读磁盘，直接返回缓存（即使 b 的文件又被改了）
        fs::write(b_dir.join("a.osu"), SAMPLE.replace("Example Song", "Song-b-onscreen")).unwrap();
        let (tx, rx) = mpsc::sync_channel(1);
        spawn_scan(root.clone(), cache_path.clone(), false, Arc::new(AtomicBool::new(false)), tx);
        let third: HashMap<String, SongSet> = drain_scan(&rx).into_iter().map(|s| (s.folder.clone(), s)).collect();
        assert_eq!(third.get("b").unwrap().title, "Song-b-changed", "cached launch should not touch disk");
        assert_eq!(third.get("a").unwrap().title, "FROM-CACHE");
        fs::remove_dir_all(&root).ok();
        fs::remove_dir_all(&cache_dir).ok();
    }

    #[test]
    fn store_layout_files_are_normalized_and_whitelisted() {
        let root = temp_dir("store-layout");
        let mut files = BTreeMap::new();
        for rel in STORE_FILES {
            files.insert(rel.to_string(), format!("{{\"file\":\"{}\"}}", rel));
        }
        commit_store_files(&root, &files).unwrap();
        assert_eq!(read_store_files(&root), files);
        assert!(root.join(STORE_MANIFEST_FILE).is_file());
        assert!(root.join(STORE_GENERATIONS_DIR).is_dir());
        let mut bad = files.clone();
        bad.insert("../escape.json".to_string(), "{}".to_string());
        assert!(commit_store_files(&root, &bad).is_err(), "path outside layout must be rejected");
        let mut missing = files.clone();
        missing.remove("meta.json");
        assert!(commit_store_files(&root, &missing).is_err(), "incomplete layout must be rejected");
        assert_eq!(read_store_files(&root), files, "rejected saves must leave the committed generation intact");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn upgrade_backup_preserves_first_snapshot_and_rejects_incomplete_destination() {
        let root = temp_dir("upgrade");
        let target = root.join("upgrade-backups").join(concat!("before-", env!("CARGO_PKG_VERSION")));
        let mut files = BTreeMap::new();
        backup_before_upgrade(&root, &files, None).unwrap();
        assert!(!target.exists());
        for key in STORE_FILES { files.insert(key.to_string(), "{}".into()); }
        commit_store_files(&root, &files).unwrap();
        let manifest = compatible_manifest(&root).unwrap().unwrap();
        assert_eq!(manifest.app_version.as_deref(), Some(env!("CARGO_PKG_VERSION")));
        backup_before_upgrade(&root, &files, None).unwrap();
        assert_eq!(read_store_files(&target), files);
        let original = files.clone();
        files.insert("settings/app.json".into(), r#"{"changed":true}"#.into());
        backup_before_upgrade(&root, &files, None).unwrap();
        assert_eq!(read_store_files(&target), original);
        fs::remove_file(target.join(".complete")).unwrap();
        assert!(backup_before_upgrade(&root, &files, None).is_err());
        assert_eq!(read_store_files(&root), original);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn backup_publish_race_accepts_complete_target() {
        let dir = temp_dir("backup-race");
        fs::create_dir_all(&dir).unwrap();
        let target = dir.join("before-race");
        fs::create_dir_all(&target).unwrap();
        fs::write(target.join(".complete"), env!("CARGO_PKG_VERSION")).unwrap();
        let stage = dir.join("stage-a");
        fs::create_dir_all(&stage).unwrap();
        fs::write(stage.join("meta.json"), "{}").unwrap();
        assert!(publish_backup_dir(&stage, &target), "a losing rename against a complete backup is treated as success");
        fs::remove_dir_all(&stage).ok();
        fs::remove_file(target.join(".complete")).unwrap();
        // Keep the incomplete target non-empty: Windows rename can replace an empty directory, but not a filled one.
        fs::write(target.join("meta.json"), "{}").unwrap();
        let stage_b = dir.join("stage-b");
        fs::create_dir_all(&stage_b).unwrap();
        assert!(!publish_backup_dir(&stage_b, &target), "an incomplete target is still an error");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn upgrade_backups_are_pruned_and_not_copied_by_relocation() {
        let dir = temp_dir("backup-keep");
        fs::create_dir_all(&dir).unwrap();
        for i in 0..5 {
            let b = dir.join(format!("before-{i}"));
            fs::create_dir_all(&b).unwrap();
            fs::write(b.join(".complete"), "ok").unwrap();
        }
        prune_upgrade_backups(&dir, 3);
        let remaining = fs::read_dir(&dir).unwrap().filter(|e| e.as_ref().unwrap().path().is_dir()).count();
        assert_eq!(remaining, 3, "only three complete backups are retained");
        let src = temp_dir("reloc-src");
        let dst = temp_dir("reloc-dst");
        fs::create_dir_all(src.join("upgrade-backups/before-old")).unwrap();
        fs::write(src.join("upgrade-backups/before-old/.complete"), "ok").unwrap();
        fs::write(src.join("meta.json"), "{}").unwrap();
        copy_dir_contents(&src, &dst).unwrap();
        assert!(dst.join("meta.json").is_file());
        assert!(!dst.join("upgrade-backups").exists(), "relocation copy skips upgrade-backups");
        fs::remove_dir_all(&dir).ok(); fs::remove_dir_all(&src).ok(); fs::remove_dir_all(&dst).ok();
    }

    #[test]
    fn upgrade_backup_failure_is_reported_for_read_only_boot_without_aborting() {
        let root = temp_dir("backup-fatal");
        fs::create_dir_all(&root).unwrap();
        // A plain file where the backup directory should go makes create_dir_all fail.
        fs::write(root.join("upgrade-backups"), "not a directory").unwrap();
        let mut files = BTreeMap::new();
        for key in STORE_FILES { files.insert(key.to_string(), "{}".into()); }
        let error = upgrade_backup_error(&root, &files, None, Some("0.0.0-old"));
        assert!(error.as_deref().map(|e| e.starts_with("store-backup:")).unwrap_or(false), "backup failure is surfaced as a store-backup reason");
        assert!(upgrade_backup_error(&root, &files, None, Some(env!("CARGO_PKG_VERSION"))).is_none(), "same-version loads do not attempt an upgrade backup");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn future_store_formats_stop_before_generation_fallback() {
        let root = temp_dir("future-format");
        let path = root.join(STORE_MANIFEST_FILE);
        fs::write(&path, r#"{"version":2}"#).unwrap();
        assert!(compatible_manifest(&root).is_err());
        fs::write(&path, r#"{"version":1,"generation":"g-123"}"#).unwrap();
        assert!(compatible_manifest(&root).unwrap().unwrap().app_version.is_none());
        let generation = root.join(STORE_GENERATIONS_DIR).join("g-123");
        fs::create_dir_all(&generation).unwrap();
        fs::write(generation.join("meta.json"), r#"{"schemaVersion":2}"#).unwrap();
        assert!(compatible_manifest(&root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn store_commits_new_generation_only_after_all_files_are_written() {
        let root = temp_dir("store-tx");
        let make_files = |tag: &str| {
            let mut files = BTreeMap::new();
            for rel in STORE_FILES {
                files.insert(rel.to_string(), format!("{{\"tag\":\"{}\",\"file\":\"{}\"}}", tag, rel));
            }
            files
        };
        let gen1 = make_files("one");
        commit_store_files(&root, &gen1).unwrap();
        let manifest1 = fs::read_to_string(root.join(STORE_MANIFEST_FILE)).unwrap();
        assert_eq!(read_store_files(&root), gen1);
        // 新代写入成功并切换 manifest 后，整份读取必须来自同一代。
        let gen2 = make_files("two");
        commit_store_files(&root, &gen2).unwrap();
        let manifest2 = fs::read_to_string(root.join(STORE_MANIFEST_FILE)).unwrap();
        assert_ne!(manifest1, manifest2);
        let chart_path = root.join(STORE_GENERATIONS_DIR).join(generation_dirs_newest_first(&root).first().unwrap()).join("library/charts.json");
        fs::write(&chart_path, "{bad").unwrap();
        assert_eq!(read_store_files(&root), gen1);
        fs::write(&chart_path, &gen2["library/charts.json"]).unwrap();
        assert_eq!(read_store_files(&root), gen2);
        // 未发布的不完整代目录不能污染当前代。
        let orphan = root.join(STORE_GENERATIONS_DIR).join("g-zzzz-orphan");
        fs::create_dir_all(&orphan).unwrap();
        fs::write(orphan.join("meta.json"), "{\"tag\":\"orphan\"}").unwrap();
        assert_eq!(read_store_files(&root), gen2, "incomplete unpublished generation must be ignored");
        // manifest 损坏时仍能退回最新完整代（不丢已提交数据）。
        fs::write(root.join(STORE_MANIFEST_FILE), "{ not json").unwrap();
        assert_eq!(read_store_files(&root), gen2, "corrupt manifest must fall back to newest complete generation");
        // manifest 丢失同样可恢复出完整最新代。
        fs::remove_file(root.join(STORE_MANIFEST_FILE)).unwrap();
        assert_eq!(read_store_files(&root), gen2, "missing manifest must fall back to newest complete generation");
        // 旧版平铺目录仍可作为最后的兼容回退。
        let flat = temp_dir("store-flat-fallback");
        for (rel, content) in &gen1 { fs::create_dir_all(flat.join(rel).parent().unwrap()).unwrap(); fs::write(flat.join(rel), content).unwrap(); }
        assert_eq!(read_store_files(&flat), gen1);
        fs::remove_dir_all(&flat).ok();
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn store_relocation_copies_existing_tree_and_rejects_non_empty_targets() {
        let root = temp_dir("store-relocate");
        let src = root.join("old").join("ciel_data");
        let target = root.join("new").join("ciel_data");
        fs::create_dir_all(src.join("settings")).unwrap();
        fs::write(src.join("settings").join("app.json"), "{\"language\":\"zh-CN\"}").unwrap();
        fs::create_dir_all(src.join("cache").join("library-index")).unwrap();
        fs::write(src.join("cache").join("library-index").join("x.json"), "{}").unwrap();
        assert!(ensure_relocatable_target(&src, &target).is_ok());
        copy_dir_contents(&src, &target).unwrap();
        assert_eq!(fs::read_to_string(target.join("settings").join("app.json")).unwrap(), "{\"language\":\"zh-CN\"}");
        assert!(target.join("cache").join("library-index").join("x.json").is_file(), "cache subfolder travels with the data root");
        assert!(ensure_relocatable_target(&src, &target).is_err(), "non-empty target must be rejected");
        let nested = src.join("sub").join("ciel_data");
        assert!(ensure_relocatable_target(&src, &nested).is_err(), "target inside source must be rejected");
        let empty = root.join("empty").join("ciel_data");
        fs::create_dir_all(&empty).unwrap();
        assert!(ensure_relocatable_target(&src, &empty).is_ok(), "empty target folder is accepted");
        let default_root = root.join("default").join("ciel_data");
        assert_eq!(target_root_for_relocate(Some("relative/path"), &default_root).unwrap_err(), "invalid-base-dir");
        assert_eq!(target_root_for_relocate(None, &default_root).unwrap(), default_root);
        assert_eq!(target_root_for_relocate(Some(root.to_str().unwrap()), &default_root).unwrap(), root.join("ciel_data"));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn store_relocate_serializes_concurrent_save_against_old_root() {
        use std::sync::mpsc::channel;
        use std::time::Duration;

        let base = temp_dir("store-lock");
        let old_root = base.join("old").join("ciel_data");
        let default_root = base.join("appdata").join("ciel_data");
        let new_base = base.join("new");
        let new_root = new_base.join("ciel_data");
        let make_files = |tag: &str| -> BTreeMap<String, String> {
            let mut files = BTreeMap::new();
            for rel in STORE_FILES {
                files.insert(rel.to_string(), format!("{{\"tag\":\"{}\",\"file\":\"{}\"}}", tag, rel));
            }
            files
        };
        commit_store_files(&old_root, &make_files("old")).unwrap();
        let current_root = Arc::new(Mutex::new(old_root.clone()));
        let (relocate_window_tx, relocate_window_rx) = channel::<()>();
        let (release_relocate_tx, release_relocate_rx) = channel::<()>();
        let relocator = {
            let old_root = old_root.clone();
            let default_root = default_root.clone();
            let base_dir = new_base.to_string_lossy().to_string();
            let new_root = new_root.clone();
            let current_root = Arc::clone(&current_root);
            std::thread::spawn(move || {
                with_store_lock(|| {
                    relocate_store_at(&old_root, &default_root, Some(base_dir.as_str()), |_pointer_base| {
                        // 复制已完成、旧根仍存在：这正是并发 save 若不加锁会写进待删目录的窗口。
                        relocate_window_tx.send(()).unwrap();
                        release_relocate_rx.recv().unwrap();
                        *current_root.lock().unwrap() = new_root.clone();
                        Ok(())
                    }).map(|location| location.root)
                })
            })
        };
        relocate_window_rx.recv().unwrap();
        let (save_started_tx, save_started_rx) = channel::<()>();
        let (save_entered_tx, save_entered_rx) = channel::<()>();
        let (save_result_tx, save_result_rx) = channel::<Result<String, String>>();
        let saver = {
            let current_root = Arc::clone(&current_root);
            let files = make_files("new");
            std::thread::spawn(move || {
                save_started_tx.send(()).unwrap();
                let saved = with_store_lock(|| {
                    save_entered_tx.send(()).unwrap();
                    let root = current_root.lock().unwrap().clone();
                    store_save_at(&root, &files, None)
                });
                save_result_tx.send(saved).unwrap();
            })
        };
        save_started_rx.recv().unwrap();
        assert!(
            save_entered_rx.recv_timeout(Duration::from_millis(200)).is_err(),
            "a save must wait while relocate holds the store lock"
        );
        release_relocate_tx.send(()).unwrap();
        let moved_root = relocator.join().expect("relocator thread").expect("relocate");
        save_entered_rx.recv_timeout(Duration::from_secs(5)).expect("save acquires the lock after relocate");
        save_result_rx.recv_timeout(Duration::from_secs(5)).unwrap().unwrap();
        saver.join().unwrap();
        assert_eq!(moved_root, new_root);
        assert!(!old_root.exists(), "the old root is removed only after the pointer moved");
        assert_eq!(*current_root.lock().unwrap(), new_root);
        assert_eq!(read_store_files(&new_root), make_files("new"));
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn portable_store_migrates_only_when_target_is_empty() {
        let base = temp_dir("portable-store-migrate");
        let make_files = |tag: &str| {
            let mut files = BTreeMap::new();
            for rel in STORE_FILES {
                files.insert(rel.to_string(), format!("{{\"tag\":\"{}\",\"file\":\"{}\"}}", tag, rel));
            }
            files
        };
        let portable = base.join("release").join("ciel_data");
        let target = base.join("appdata").join("ciel_data");
        let files = make_files("portable");
        commit_store_files(&portable, &files).unwrap();
        fs::write(portable.join("cache-marker.txt"), "cache").unwrap();
        assert!(migrate_portable_store_if_needed(&portable, &target).unwrap());
        assert_eq!(read_store_files(&target), files);
        assert_eq!(fs::read_to_string(target.join("cache-marker.txt")).unwrap(), "cache");
        // 目标已有数据时绝不覆盖；源与目标相同时不动。
        let newer = make_files("newer");
        commit_store_files(&target, &newer).unwrap();
        assert!(!migrate_portable_store_if_needed(&portable, &target).unwrap());
        assert_eq!(read_store_files(&target), newer);
        assert!(!migrate_portable_store_if_needed(&portable, &portable).unwrap());
        // 源不存在或有空目录时不创建垃圾目标。
        let empty = base.join("empty").join("ciel_data");
        fs::create_dir_all(&empty).unwrap();
        assert!(!migrate_portable_store_if_needed(&empty, &target).unwrap());
        let nowhere = base.join("missing-target").join("ciel_data");
        assert!(!migrate_portable_store_if_needed(&base.join("missing").join("ciel_data"), &nowhere).unwrap());
        assert!(!nowhere.exists());
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn library_chart_write_overwrites_in_place_and_rejects_escape() {
        let root = temp_dir("library-chart-write");
        let write_library_chart_files = |root: &Path, files: &[LibraryChartWrite]| {
            library_save::test_save(root, files, &[])
        };
        let write_library_asset_files = |root: &Path, assets: &[LibraryAssetWrite]| {
            library_save::test_save(root, &[], assets)
        };
        let set_dir = root.join("pack set");
        fs::create_dir_all(&set_dir).unwrap();
        fs::write(set_dir.join("a.osu"), "old-a").unwrap();
        fs::write(set_dir.join("b.osu"), "old-b").unwrap();
        library_save::test_conflict_and_retry(&root, &set_dir);
        let writes = vec![
            LibraryChartWrite { folder: "pack set".into(), file: "a.osu".into(), text: "new-a".into(), exclusive: false },
            LibraryChartWrite { folder: "pack set".into(), file: "rate.osu".into(), text: "new-rate".into(), exclusive: true },
        ];
        write_library_chart_files(&root, &writes).unwrap();
        assert_eq!(fs::read_to_string(set_dir.join("a.osu")).unwrap(), "new-a");
        assert_eq!(fs::read_to_string(set_dir.join("rate.osu")).unwrap(), "new-rate");
        assert_eq!(fs::read_to_string(set_dir.join("b.osu")).unwrap(), "old-b", "untouched sibling stays as-is");
        assert!(!fs::read_dir(&set_dir).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().ends_with(".tmp")), "temp files cleaned");
        // exclusive（新 Rate）目标已存在：拒绝覆盖，整批不落盘，也不残留临时文件。
        let exclusive_conflict = vec![
            LibraryChartWrite { folder: "pack set".into(), file: "a.osu".into(), text: "blocked-a".into(), exclusive: false },
            LibraryChartWrite { folder: "pack set".into(), file: "rate.osu".into(), text: "blocked-rate".into(), exclusive: true },
            LibraryChartWrite { folder: "pack set".into(), file: "fresh.osu".into(), text: "fresh".into(), exclusive: true },
        ];
        assert_eq!(write_library_chart_files(&root, &exclusive_conflict).unwrap_err(), "exists");
        assert_eq!(fs::read_to_string(set_dir.join("a.osu")).unwrap(), "new-a", "batch rejection leaves existing files untouched");
        assert_eq!(fs::read_to_string(set_dir.join("rate.osu")).unwrap(), "new-rate", "exclusive conflict never overwrites the existing target");
        assert!(!set_dir.join("fresh.osu").exists(), "no file from a rejected batch is created");
        assert!(!fs::read_dir(&set_dir).unwrap().any(|e| e.unwrap().file_name().to_string_lossy().ends_with(".tmp")), "temp files cleaned after exclusive conflict");
        // exclusive 且目标不存在：正常创建新 Rate 文件。
        write_library_chart_files(&root, &[LibraryChartWrite { folder: "pack set".into(), file: "fresh.osu".into(), text: "fresh".into(), exclusive: true }]).unwrap();
        assert_eq!(fs::read_to_string(set_dir.join("fresh.osu")).unwrap(), "fresh");
        let bad = vec![LibraryChartWrite { folder: "../escape".into(), file: "a.osu".into(), text: "x".into(), exclusive: false }];
        assert_eq!(write_library_chart_files(&root, &bad).unwrap_err(), "invalid-params");
        let bad_file = vec![LibraryChartWrite { folder: "pack set".into(), file: "../a.osu".into(), text: "x".into(), exclusive: false }];
        assert_eq!(write_library_chart_files(&root, &bad_file).unwrap_err(), "invalid-params");
        let bad_root = vec![LibraryChartWrite { folder: ".".into(), file: "a.osu".into(), text: "x".into(), exclusive: false }];
        assert_eq!(write_library_chart_files(&root, &bad_root).unwrap_err(), "invalid-params");
        let missing = vec![LibraryChartWrite { folder: "missing".into(), file: "a.osu".into(), text: "x".into(), exclusive: false }];
        assert_eq!(write_library_chart_files(&root, &missing).unwrap_err(), "not-found");
        let assets = vec![LibraryAssetWrite { folder: "pack set".into(), name: "bg.jpg".into(), data_url: "data:image/jpeg;base64,aGVsbG8=".into() }];
        write_library_asset_files(&root, &assets).unwrap();
        assert_eq!(fs::read_to_string(set_dir.join("bg.jpg")).unwrap(), "hello");
        let bad = vec![LibraryAssetWrite { folder: "pack set".into(), name: "../bg.jpg".into(), data_url: "data:image/jpeg;base64,aGVsbG8=".into() }];
        assert_eq!(write_library_asset_files(&root, &bad).unwrap_err(), "invalid-params");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn legacy_single_file_never_escapes_current_store_parent() {
        let base = temp_dir("legacy-scope");
        let root = base.join("isolated").join("ciel_data");
        let paths = legacy_store_paths(&root);
        assert!(paths.contains(&root.join("ciel-data.json")));
        assert!(paths.contains(&base.join("isolated").join("ciel-data.json")));
        assert!(paths.iter().all(|p| p.starts_with(&base)), "no fallback to personal AppData for isolated roots");
        let default_root = base.join("default").join("ciel_data");
        let default_paths = legacy_store_paths(&default_root);
        assert!(default_paths.contains(&base.join("default").join("ciel-data.json")), "default root still migrates its parent legacy file");
        fs::remove_dir_all(&base).ok();
    }
}
