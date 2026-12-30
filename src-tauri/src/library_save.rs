use super::{is_segment, LibraryAssetWrite, LibraryChartWrite, LibraryState};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::State;

#[cfg(test)]
pub(super) fn test_save(
    root: &Path,
    charts: &[LibraryChartWrite],
    assets: &[LibraryAssetWrite],
) -> Result<(), String> {
    let folder = charts
        .first()
        .map(|c| &c.folder)
        .unwrap_or_else(|| &assets[0].folder);
    let base = capture(root, folder.clone())?;
    publish(prepare(root, &base, charts, assets)?)
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Baseline {
    root: String,
    folder: String,
    versions: BTreeMap<String, String>,
}

fn directory(root: &Path, folder: &str) -> Result<PathBuf, String> {
    if !is_segment(folder) {
        return Err("invalid-params".into());
    }
    let root = root.canonicalize().map_err(|_| "not-found")?;
    let path = root.join(folder);
    let dir = path.canonicalize().map_err(|_| "not-found")?;
    if dir.parent() != Some(&root) || path.is_symlink() || !dir.is_dir() {
        return Err("forbidden".into());
    }
    Ok(dir)
}

// Hash chart bytes even when the timestamp is unchanged. Avoid decoding or
// reading every large video when opening a set.
fn version(path: &Path) -> Result<Option<String>, String> {
    let meta = match fs::symlink_metadata(path) {
        Ok(m) if m.is_file() => m,
        Ok(_) => return Err("forbidden".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("read-failed".into()),
    };
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    if path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("osu"))
    {
        fs::read(path).map_err(|_| "read-failed")?.hash(&mut hash);
    } else {
        meta.len().hash(&mut hash);
        meta.modified().map_err(|_| "read-failed")?.hash(&mut hash);
    }
    Ok(Some(format!("{:016x}", hash.finish())))
}

fn capture(root: &Path, folder: String) -> Result<Baseline, String> {
    let dir = directory(root, &folder)?;
    let mut versions = BTreeMap::new();
    for entry in fs::read_dir(dir).map_err(|_| "read-failed")? {
        let entry = entry.map_err(|_| "read-failed")?;
        if !entry.file_type().map_err(|_| "read-failed")?.is_file() {
            continue;
        }
        if let Some(v) = version(&entry.path())? {
            versions.insert(entry.file_name().to_string_lossy().into_owned(), v);
        }
    }
    Ok(Baseline {
        root: root.to_string_lossy().into_owned(),
        folder,
        versions,
    })
}

#[tauri::command]
pub(crate) async fn ciel_library_baseline(
    folder: String,
    state: State<'_, LibraryState>,
) -> Result<Baseline, String> {
    let root = state.root.read().map_err(|_| "state-unavailable")?;
    capture(&root, folder)
}

struct Pending {
    target: PathBuf,
    temp: PathBuf,
    backup: PathBuf,
    expected: Option<String>,
    content: u64,
}

impl Drop for Pending {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.temp);
        // Never remove the backup here. A failed rollback may need it.
    }
}

fn fingerprint(bytes: &[u8]) -> u64 {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut hash);
    hash.finish()
}

fn prepare(
    root: &Path,
    base: &Baseline,
    charts: &[LibraryChartWrite],
    assets: &[LibraryAssetWrite],
) -> Result<Vec<Pending>, String> {
    if root.to_string_lossy() != base.root {
        return Err("external-change".into());
    }
    let dir = directory(root, &base.folder)?;
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let mut staged = Vec::new();
    let mut names = HashSet::new();
    let mut stage = |folder: &str,
                     name: &str,
                     bytes: &[u8],
                     chart: bool,
                     exclusive: bool|
     -> Result<(), String> {
        if folder != base.folder
            || !is_segment(name)
            || name.to_ascii_lowercase().starts_with(".ciel-save-")
            || name.ends_with([' ', '.'])
            || name.to_ascii_lowercase().ends_with(".osu") != chart
            || name.len() <= 4 && chart
            || !names.insert(name.to_lowercase())
        {
            return Err("invalid-params".into());
        }
        let target = dir.join(name);
        let original = version(&target)?;
        if exclusive && original.is_some() {
            return Err("exists".to_string());
        }
        if original.as_ref() != base.versions.get(name) || chart && !exclusive && original.is_none()
        {
            return Err("external-change".into());
        }
        if original.is_some() && fs::read(&target).map_err(|_| "read-failed")? == bytes {
            return Ok(());
        }
        let stem = format!(".ciel-save-{nonce}-{}-{}", std::process::id(), staged.len());
        let temp = dir.join(format!("{stem}.tmp"));
        let backup = dir.join(format!("{stem}.bak"));
        if backup.try_exists().map_err(|_| "write-failed")? {
            return Err("rollback-failed".into());
        }
        let mut out = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|_| "write-failed")?;
        staged.push(Pending {
            target,
            temp,
            backup,
            expected: original,
            content: fingerprint(bytes),
        });
        out.write_all(bytes)
            .and_then(|_| out.sync_all())
            .map_err(|_| "write-failed".to_string())
    };
    for item in assets {
        let payload = item.data_url.split_once(',').ok_or("invalid-data")?.1;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.trim())
            .map_err(|_| "invalid-data")?;
        stage(&item.folder, &item.name, &bytes, false, false)?;
    }
    for item in charts {
        stage(
            &item.folder,
            &item.file,
            item.text.as_bytes(),
            true,
            item.exclusive,
        )?;
    }
    Ok(staged)
}

fn publish(staged: Vec<Pending>) -> Result<(), String> {
    for (index, file) in staged.iter().enumerate() {
        let result = (|| -> Result<(), String> {
            if version(&file.target)? != file.expected {
                return Err("external-change".into());
            }
            if file.expected.is_some() {
                // Hard-link backup where supported; on exFAT/FAT32/network volumes fall back to moving
                // the original aside so a failed write can still be rolled back.
                let moved = match fs::hard_link(&file.target, &file.backup) {
                    Ok(()) => false,
                    Err(_) => {
                        fs::rename(&file.target, &file.backup).map_err(|_| "backup-failed")?;
                        true
                    }
                };
                if !moved && !matches!(version(&file.target), Ok(v) if v == file.expected) {
                    let _ = fs::remove_file(&file.backup);
                    return Err("external-change".into());
                }
                if fs::rename(&file.temp, &file.target).is_err() {
                    if moved { let _ = fs::rename(&file.backup, &file.target); }
                    else { let _ = fs::remove_file(&file.backup); }
                    return Err("write-failed".into());
                }
            } else {
                // Link creation never replaces a file created after preflight; fall back to create_new
                // when the volume has no hard-link support.
                if fs::hard_link(&file.temp, &file.target).is_err() {
                    let mut created = false;
                    let copied = (|| -> Result<(), std::io::Error> {
                        let mut src = fs::File::open(&file.temp)?;
                        let mut dst = fs::OpenOptions::new().write(true).create_new(true).open(&file.target)?;
                        created = true;
                        std::io::copy(&mut src, &mut dst)?;
                        dst.sync_all()?;
                        Ok(())
                    })();
                    if copied.is_err() {
                        if created { let _ = fs::remove_file(&file.target); }
                        return Err("write-failed".into());
                    }
                    let _ = fs::remove_file(&file.temp);
                }
            }
            Ok(())
        })();
        if let Err(reason) = result {
            let mut failed = false;
            for done in staged[..index].iter().rev() {
                if !matches!(version(&done.target), Ok(Some(_)))
                    || !matches!(fs::read(&done.target), Ok(bytes) if fingerprint(&bytes) == done.content)
                {
                    failed = true;
                    continue;
                }
                let restored = if done.expected.is_some() {
                    fs::rename(&done.backup, &done.target)
                } else {
                    fs::remove_file(&done.target)
                };
                failed |= restored.is_err();
            }
            return Err(if failed {
                "rollback-failed".into()
            } else {
                reason
            });
        }
    }
    for file in &staged {
        if file.expected.is_some() {
            let _ = fs::remove_file(&file.backup);
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn ciel_save_library_project(
    base: Baseline,
    charts: Vec<LibraryChartWrite>,
    assets: Vec<LibraryAssetWrite>,
    state: State<'_, LibraryState>,
) -> Result<(), String> {
    let root = state.root.write().map_err(|_| "state-unavailable")?;
    publish(prepare(&root, &base, &charts, &assets)?)
}

#[cfg(test)]
pub(super) fn test_conflict_and_retry(root: &Path, dir: &Path) {
    let folder = "pack set";
    let bg = dir.join("bg.jpg");
    let chart = dir.join("a.osu");
    fs::write(&bg, "before").unwrap();
    let base = capture(root, folder.into()).unwrap();
    let assets: Vec<LibraryAssetWrite> = serde_json::from_str(
        r#"[{"folder":"pack set","name":"bg.jpg","dataUrl":"data:image/jpeg;base64,aGVsbG8="}]"#,
    )
    .unwrap();
    let charts = [LibraryChartWrite {
        folder: folder.into(),
        file: "a.osu".into(),
        text: "updated".into(),
        exclusive: false,
    }];
    let stage = || prepare(root, &base, &charts, &assets);
    fs::write(&chart, "other").unwrap();
    assert_eq!(stage().err().unwrap(), "external-change");
    assert_eq!(fs::read(&bg).unwrap(), b"before");
    fs::write(&chart, "old-a").unwrap();
    let broken = stage().unwrap();
    fs::remove_file(&broken[1].temp).unwrap();
    assert_eq!(publish(broken).unwrap_err(), "write-failed");
    assert_eq!(fs::read(&bg).unwrap(), b"before");
    assert_eq!(fs::read(&chart).unwrap(), b"old-a");
    assert!(!fs::read_dir(dir).unwrap().any(|e| e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".ciel-save-")));
    publish(stage().unwrap()).unwrap();
    assert_eq!(fs::read(&chart).unwrap(), b"updated");
    assert_eq!(fs::read(&bg).unwrap(), b"hello");
    fs::write(chart, "old-a").unwrap();
    fs::remove_file(bg).unwrap();
}
