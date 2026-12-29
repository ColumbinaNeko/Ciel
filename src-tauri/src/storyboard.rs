use super::{is_segment, LibraryState};
use std::{fs, path::Path};
use tauri::State;

fn read_storyboard(root: &Path, folder: &str) -> Result<Option<String>, String> {
    if !is_segment(folder) {
        return Err("invalid-folder".into());
    }
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let dir = root
        .join(folder)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if dir.parent() != Some(root.as_path()) {
        return Err("invalid-folder".into());
    }
    let mut scripts = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.file_type().map_err(|e| e.to_string())?.is_file()
            && entry
                .file_name()
                .to_string_lossy()
                .to_ascii_lowercase()
                .ends_with(".osb")
        {
            scripts.push(entry.path());
        }
    }
    scripts.sort();
    let Some(file) = scripts.first() else {
        return Ok(None);
    };
    if fs::metadata(file).map_err(|e| e.to_string())?.len() > 32 * 1024 * 1024 {
        return Err("storyboard-too-large".into());
    }
    fs::read_to_string(file)
        .map(Some)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn ciel_load_storyboard(
    folder: String,
    state: State<'_, LibraryState>,
) -> Result<Option<String>, String> {
    let root = state.root.read().map_err(|_| "state-unavailable")?;
    read_storyboard(&root, &folder)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_fixture_and_rejects_traversal() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../debug/Songs");
        assert!(read_storyboard(&root, "../").is_err());
        let text = read_storyboard(&root, "2539298 Various Artists - How To Play Jumpstream")
            .unwrap()
            .unwrap();
        assert!(text.contains("[Events]"));
        assert_eq!(
            read_storyboard(&root, "2490429 King Gnu - AIZO (TV Size)").unwrap(),
            None
        );
    }
}
