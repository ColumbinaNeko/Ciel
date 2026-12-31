//! Seekable sibling file: Video muxers patch headers after the last frame.
use std::{
    fs::{self, File, OpenOptions},
    io::{Seek, SeekFrom, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::ipc::{InvokeBody, Request};
static NEXT: AtomicU64 = AtomicU64::new(1);
static ACTIVE: Mutex<Option<Job>> = Mutex::new(None);

pub(crate) fn abort_active() {
    if let Ok(mut active) = ACTIVE.lock() {
        active.take();
    }
}

struct Job {
    id: u64,
    path: PathBuf,
    temp: PathBuf,
    file: Option<File>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.file.take();
        let _ = fs::remove_file(&self.temp);
    }
}
impl Job {
    fn new(path: PathBuf) -> Result<Self, String> {
        if !path.is_absolute()
            || !path
                .extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("mp4") || s.eq_ignore_ascii_case("webm"))
            || path.is_dir()
        {
            return Err("invalid-path".into());
        }
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let temp = path.with_file_name(format!(
            ".ciel-{}-{}-{}.part",
            std::process::id(),
            id,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        Ok(Self {
            id,
            path,
            temp,
            file: Some(file),
        })
    }
    fn write(&mut self, pos: u64, data: &[u8]) -> Result<(), String> {
        if data.is_empty() || data.len() > 4 * 1024 * 1024 || pos > (1 << 40) {
            return Err("invalid-chunk".into());
        }
        let f = self.file.as_mut().ok_or("closed")?;
        f.seek(SeekFrom::Start(pos))
            .and_then(|_| f.write_all(data))
            .map_err(|e| e.to_string())
    }
    fn commit(mut self, len: u64) -> Result<(), String> {
        let f = self.file.take().ok_or("closed")?;
        if len == 0 || f.metadata().map_err(|e| e.to_string())?.len() != len {
            return Err("size-mismatch".into());
        }
        f.sync_all().map_err(|e| e.to_string())?;
        drop(f);
        fs::rename(&self.temp, &self.path).map_err(|e| e.to_string())
    }
}
#[tauri::command]
pub(crate) async fn ciel_video_file_begin(path: String) -> Result<u64, String> {
    let mut active = ACTIVE.lock().map_err(|_| "lock")?;
    if active.is_some() {
        return Err("export-busy".into());
    }
    let job = Job::new(path.into())?;
    let id = job.id;
    *active = Some(job);
    Ok(id)
}
#[tauri::command]
pub(crate) async fn ciel_video_file_chunk(request: Request<'_>) -> Result<(), String> {
    let number = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok()?.parse::<u64>().ok())
            .ok_or("invalid-header")
    };
    let id = number("x-ciel-job")?;
    let pos = number("x-ciel-position")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected-binary".into());
    };
    ACTIVE
        .lock()
        .map_err(|_| "lock")?
        .as_mut()
        .filter(|j| j.id == id)
        .ok_or("unknown-job")?
        .write(pos, data)
}
#[tauri::command]
pub(crate) async fn ciel_video_file_finish(id: u64, bytes: Option<u64>) -> Result<(), String> {
    let mut active = ACTIVE.lock().map_err(|_| "lock")?;
    if active.as_ref().map(|j| j.id) != Some(id) {
        return Err("unknown-job".into());
    }
    let job = active.take().ok_or("unknown-job")?;
    if let Some(n) = bytes {
        job.commit(n)?
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn patch_cancel_and_replace() {
        let p = std::env::temp_dir().join(format!("ciel-{}-video-test.mp4", std::process::id()));
        File::create_new(&p).unwrap().write_all(b"old").unwrap();
        for mode in 0..3 {
            let mut job = Job::new(p.clone()).unwrap();
            let tmp = job.temp.clone();
            job.write(0, b"---data").unwrap();
            job.write(0, b"hdr").unwrap();
            assert_eq!(fs::read(&p).unwrap(), b"old");
            match mode {
                0 => drop(job),
                1 => assert!(job.commit(8).is_err()),
                _ => job.commit(7).unwrap(),
            }
            assert!(!tmp.exists());
        }
        assert_eq!(fs::read(&p).unwrap(), b"hdrdata");
        fs::remove_file(p).unwrap();
    }
    #[test]
    fn webm_cancel_cleans_temp() {
        let p = std::env::temp_dir().join(format!("ciel-{}-video-test.WebM", std::process::id()));
        let job = Job::new(p).unwrap();
        let tmp = job.temp.clone();
        drop(job);
        assert!(!tmp.exists());
    }
    #[test]
    fn reject_invalid_targets() {
        assert!(Job::new("relative.mp4".into()).is_err());
        assert!(Job::new(std::env::temp_dir().join("invalid.txt")).is_err());
    }
}
