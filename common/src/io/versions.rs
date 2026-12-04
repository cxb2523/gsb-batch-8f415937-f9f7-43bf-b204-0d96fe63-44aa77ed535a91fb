//! Earlier versions of notes, kept as whole `.rnpf` copies.
//!
//! Autosave rewrites a note seconds after every change, so a mistake (a
//! page deleted, a bad merge, a file damaged mid-write) would otherwise be
//! permanent within seconds. Before a save replaces a note, the file as it
//! was is copied to `<versions dir>/<note id>/<saved at, ms>.rnpf`, at most
//! once every `MIN_GAP_MS`. Keyed by the note's id, so renaming or moving
//! the note keeps its history; a deleted note's versions stay until they
//! age out.
//!
//! Old versions are thinned out (`keep`): all from the last hour, one per
//! hour for a day, one per day for `MAX_AGE_MS`, and never more than a
//! size budget per note, since every copy carries its attachments.

use std::{
    fs,
    io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

const MINUTE_MS: i64 = 60 * 1000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const DAY_MS: i64 = 24 * HOUR_MS;

/// A version is taken at most this often while a note is being edited.
pub const MIN_GAP_MS: i64 = 10 * MINUTE_MS;
/// Default age limit: versions older than this are deleted.
pub const MAX_AGE_MS: i64 = 30 * DAY_MS;

/// Converts a retention setting in days (`0` = no age limit) into milliseconds.
pub fn max_age_ms(days: u32) -> Option<i64> {
    (days > 0).then(|| i64::from(days) * DAY_MS)
}
/// The versions of one note may take this many times the size of the
/// newest one, or `MIN_BUDGET_BYTES`, whichever is more.
const BUDGET_FACTOR: u64 = 10;
const MIN_BUDGET_BYTES: u64 = 32 * 1024 * 1024;
/// The budget never thins a note below this many versions.
const MIN_KEPT: usize = 3;

const EXTENSION: &str = "rnpf";

/// One stored version.
#[derive(Debug, Clone, PartialEq)]
pub struct Version {
    /// When the note was saved like this (ms since the epoch). Also its name.
    pub saved_at: i64,
    /// When this version was taken (the copy's modification time).
    pub taken_at: i64,
    pub size: u64,
    pub path: PathBuf,
}

impl Version {
    /// The name the frontend uses for it.
    pub fn id(&self) -> String {
        self.saved_at.to_string()
    }
}

/// Note ids name directories, so only plain ones are accepted.
pub fn is_valid_note_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// The directory holding one note's versions, if its id is usable.
pub fn note_dir(root: &Path, note_id: &str) -> Option<PathBuf> {
    is_valid_note_id(note_id).then(|| root.join(note_id))
}

/// The versions in `dir`, newest first. A missing directory has none.
pub fn list(dir: &Path) -> io::Result<Vec<Version>> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some(EXTENSION) {
            continue;
        }
        let Some(saved_at) = path.file_stem().and_then(|s| s.to_str()).and_then(|s| s.parse::<i64>().ok()) else {
            continue;
        };
        let meta = entry.metadata().ok();
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let taken_at = meta.and_then(|m| m.modified().ok()).map(to_ms).unwrap_or(saved_at);
        out.push(Version { saved_at, taken_at, size, path });
    }
    out.sort_by_key(|v| std::cmp::Reverse(v.saved_at));
    Ok(out)
}

/// The version named `id` in `dir`, if there is one.
pub fn find(dir: &Path, id: &str) -> io::Result<Option<Version>> {
    let Ok(saved_at) = id.parse::<i64>() else {
        return Ok(None);
    };
    Ok(list(dir)?.into_iter().find(|v| v.saved_at == saved_at))
}

/// When `file` was last written, in ms since the epoch.
pub fn modified_ms(file: &Path) -> io::Result<i64> {
    Ok(to_ms(fs::metadata(file)?.modified()?))
}

/// A version's time for people, in local time ("2026-12-01 14:30").
pub fn label(id: &str) -> String {
    id.parse::<i64>()
        .ok()
        .and_then(chrono::DateTime::from_timestamp_millis)
        .map(|t| t.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_else(|| id.to_string())
}

pub fn now_ms() -> i64 {
    to_ms(SystemTime::now())
}

fn to_ms(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Keeps `file` (a note about to be replaced) as a version in `dir`, unless
/// the newest version was taken less than `MIN_GAP_MS` ago or holds a save
/// less than that older; `force` keeps it anyway (before a restore). Then
/// thins the versions out. Returns whether a version was added.
///
/// Both gaps matter: opening a note last edited a week ago and writing
/// keeps the week-old note at the first save, and without the second the
/// next save, seconds later, would keep another one.
pub fn record(dir: &Path, file: &Path, force: bool, now: i64) -> io::Result<bool> {
    record_with_max_age(dir, file, force, now, Some(MAX_AGE_MS))
}

/// Like [`record`], with a custom age cutoff (`None` keeps daily snapshots
/// until the per-note size budget kicks in).
pub fn record_with_max_age(
    dir: &Path,
    file: &Path,
    force: bool,
    now: i64,
    max_age_ms: Option<i64>,
) -> io::Result<bool> {
    let saved_at = modified_ms(file)?;
    let existing = list(dir)?;
    let due = match existing.first() {
        Some(n) if n.saved_at == saved_at => false,
        Some(n) => force || (saved_at - n.saved_at >= MIN_GAP_MS && now - n.taken_at >= MIN_GAP_MS),
        None => true,
    };
    if due {
        fs::create_dir_all(dir)?;
        let target = dir.join(format!("{saved_at}.{EXTENSION}"));
        // Copied under a temporary name first, so a crash never leaves a
        // half-written version behind.
        let tmp = dir.join(format!("{saved_at}.{EXTENSION}.tmp"));
        fs::copy(file, &tmp)?;
        // Copying may keep the note's own modification time; the copy's
        // says when the version was taken.
        fs::File::options().write(true).open(&tmp)?.set_modified(SystemTime::UNIX_EPOCH + std::time::Duration::from_millis(now.max(0) as u64))?;
        fs::rename(&tmp, &target)?;
    }
    prune_with_max_age(dir, now, max_age_ms)?;
    Ok(due)
}

/// Deletes the versions `keep` lets go, and the directory once it is empty.
pub fn prune(dir: &Path, now: i64) -> io::Result<()> {
    prune_with_max_age(dir, now, Some(MAX_AGE_MS))
}

/// Like [`prune`], with a custom age cutoff (`None` = no age limit).
pub fn prune_with_max_age(dir: &Path, now: i64, max_age_ms: Option<i64>) -> io::Result<()> {
    let versions = list(dir)?;
    let kept = keep_with_max_age(&versions, now, max_age_ms);
    for (v, k) in versions.iter().zip(kept) {
        if !k {
            fs::remove_file(&v.path)?;
        }
    }
    // Left over from an interrupted copy.
    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            if e.path().extension().and_then(|x| x.to_str()) == Some("tmp") {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    if fs::read_dir(dir).map(|mut d| d.next().is_none()).unwrap_or(false) {
        let _ = fs::remove_dir(dir);
    }
    Ok(())
}

/// Prunes every note's versions under `root` (at startup: notes that were
/// deleted or no longer change are never saved again to prune them).
pub fn prune_all(root: &Path, now: i64) -> io::Result<()> {
    prune_all_with_max_age(root, now, Some(MAX_AGE_MS))
}

/// Like [`prune_all`], with a custom age cutoff (`None` = no age limit).
pub fn prune_all_with_max_age(root: &Path, now: i64, max_age_ms: Option<i64>) -> io::Result<()> {
    let entries = match fs::read_dir(root) {
        Ok(e) => e,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    for e in entries.flatten() {
        if e.path().is_dir() {
            prune_with_max_age(&e.path(), now, max_age_ms)?;
        }
    }
    Ok(())
}

/// Which of `versions` (newest first) to keep: every one from the last
/// hour, the newest of each hour for a day, the newest of each day up to
/// `MAX_AGE_MS`; then, while they take more than the budget, the oldest
/// go (keeping at least `MIN_KEPT`).
pub fn keep(versions: &[Version], now: i64) -> Vec<bool> {
    keep_with_max_age(versions, now, Some(MAX_AGE_MS))
}

/// Like [`keep`], with a custom age cutoff (`None` = no age limit).
pub fn keep_with_max_age(versions: &[Version], now: i64, max_age_ms: Option<i64>) -> Vec<bool> {
    let mut kept = vec![false; versions.len()];
    let mut last_bucket: Option<(i64, i64)> = None;
    for (i, v) in versions.iter().enumerate() {
        let age = now - v.saved_at;
        let span = if age < HOUR_MS {
            kept[i] = true;
            continue;
        } else if age < DAY_MS {
            HOUR_MS
        } else if max_age_ms.is_none_or(|limit| age < limit) {
            DAY_MS
        } else {
            continue;
        };
        // Newest first, so the first one seen in a bucket is its newest.
        let bucket = (span, v.saved_at.div_euclid(span));
        if last_bucket != Some(bucket) {
            kept[i] = true;
            last_bucket = Some(bucket);
        }
    }

    let budget = versions
        .first()
        .map(|v| (v.size * BUDGET_FACTOR).max(MIN_BUDGET_BYTES))
        .unwrap_or(MIN_BUDGET_BYTES);
    let mut total: u64 = versions.iter().zip(&kept).filter(|(_, k)| **k).map(|(v, _)| v.size).sum();
    let mut count = kept.iter().filter(|k| **k).count();
    for i in (0..versions.len()).rev() {
        if total <= budget || count <= MIN_KEPT {
            break;
        }
        if kept[i] {
            kept[i] = false;
            total -= versions[i].size;
            count -= 1;
        }
    }
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(saved_at: i64, size: u64) -> Version {
        Version {
            saved_at,
            taken_at: saved_at,
            size,
            path: PathBuf::from(format!("{saved_at}.rnpf")),
        }
    }

    /// Versions every 10 minutes for 40 days before `now`, newest first.
    fn every_ten_minutes(now: i64, size: u64) -> Vec<Version> {
        (0..40 * 24 * 6).map(|i| v(now - i * MIN_GAP_MS, size)).collect()
    }

    #[test]
    fn thins_out_by_age() {
        let now = 1_000 * DAY_MS;
        let versions = every_ten_minutes(now, 1);
        let kept: Vec<i64> = versions
            .iter()
            .zip(keep(&versions, now))
            .filter(|(_, k)| *k)
            .map(|(v, _)| now - v.saved_at)
            .collect();

        let last_hour = kept.iter().filter(|a| **a < HOUR_MS).count();
        let last_day = kept.iter().filter(|a| **a >= HOUR_MS && **a < DAY_MS).count();
        let older = kept.iter().filter(|a| **a >= DAY_MS).count();
        assert_eq!(last_hour, 6);
        // One per clock hour between 1 h and 24 h ago.
        assert!((23..=24).contains(&last_day), "{last_day}");
        // One per calendar day between 1 and 30 days ago.
        assert!((29..=30).contains(&older), "{older}");
        assert!(kept.iter().all(|a| *a < MAX_AGE_MS));
    }

    #[test]
    fn keeps_the_newest_of_each_bucket() {
        let now = 10 * DAY_MS;
        // Two in the same hour, two hours ago.
        let a = v(now - 2 * HOUR_MS + 5 * MINUTE_MS, 1);
        let b = v(now - 2 * HOUR_MS + 2 * MINUTE_MS, 1);
        let start = now - 2 * HOUR_MS;
        assert_eq!(a.saved_at.div_euclid(HOUR_MS), start.div_euclid(HOUR_MS));
        assert_eq!(keep(&[a, b], now), vec![true, false]);
    }

    #[test]
    fn stays_within_the_budget_but_keeps_a_few() {
        let now = 100 * DAY_MS;
        let mb = 1024 * 1024;
        // A big note: 10 × 20 MB = 200 MB budget; daily versions of 20 MB.
        let versions: Vec<Version> = (0..25).map(|i| v(now - i * DAY_MS - HOUR_MS, 20 * mb)).collect();
        let kept = keep(&versions, now);
        assert_eq!(kept.iter().filter(|k| **k).count(), 10);
        // The newest ones stay.
        assert!(kept[..10].iter().all(|k| *k));

        // A note that shrank (its PDF removed): the old huge versions exceed
        // the small budget, but the newest three stay.
        let shrunk: Vec<Version> = (0..5)
            .map(|i| v(now - i * MINUTE_MS, if i == 0 { mb } else { 500 * mb }))
            .collect();
        let kept = keep(&shrunk, now);
        assert_eq!(kept, vec![true, true, true, false, false]);
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            let p = std::env::temp_dir().join(format!("rnpf-versions-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&p).unwrap();
            Self(p)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn records_at_most_one_version_per_gap() {
        let tmp = TempDir::new();
        let note = tmp.0.join("note.rnpf");
        let dir = tmp.0.join("versions").join("abc");
        fs::write(&note, b"one").unwrap();
        let now = now_ms();

        assert!(record(&dir, &note, false, now).unwrap());
        // Same file again: nothing new.
        assert!(!record(&dir, &note, false, now).unwrap());
        fs::write(&note, b"two").unwrap();
        // Saved again within the gap: not kept, unless forced.
        assert!(!record(&dir, &note, false, now).unwrap());
        let listed = list(&dir).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(fs::read(&listed[0].path).unwrap(), b"one");

        // Forced: a second version, the file as it is now.
        let file = fs::File::options().write(true).open(&note).unwrap();
        file.set_modified(SystemTime::now() + std::time::Duration::from_secs(1)).unwrap();
        drop(file);
        assert!(record(&dir, &note, true, now).unwrap());
        let listed = list(&dir).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(fs::read(&listed[0].path).unwrap(), b"two");
        assert_eq!(find(&dir, &listed[1].id()).unwrap(), Some(listed[1].clone()));
    }

    #[test]
    fn an_old_note_then_edited_keeps_one_version_not_two() {
        let tmp = TempDir::new();
        let note = tmp.0.join("note.rnpf");
        let dir = tmp.0.join("versions").join("abc");
        // Last saved a week ago.
        fs::write(&note, b"old").unwrap();
        let week_ago = SystemTime::now() - std::time::Duration::from_secs(7 * 24 * 3600);
        fs::File::options().write(true).open(&note).unwrap().set_modified(week_ago).unwrap();
        let now = now_ms();

        // The first save of the session keeps the week-old note.
        assert!(record(&dir, &note, false, now).unwrap());
        // That save wrote the file just now; the next one, seconds later,
        // keeps nothing: the last version was taken a moment ago.
        fs::write(&note, b"new").unwrap();
        assert!(!record(&dir, &note, false, now + 2000).unwrap());
        // Ten minutes on, it does.
        fs::File::options().write(true).open(&note).unwrap().set_modified(SystemTime::now()).unwrap();
        assert!(record(&dir, &note, false, now + MIN_GAP_MS + 1000).unwrap());
        assert_eq!(list(&dir).unwrap().len(), 2);
    }

    #[test]
    fn prune_all_removes_expired_notes() {
        let tmp = TempDir::new();
        let dir = tmp.0.join("old-note");
        fs::create_dir_all(&dir).unwrap();
        let now = now_ms();
        fs::write(dir.join(format!("{}.rnpf", now - MAX_AGE_MS - DAY_MS)), b"x").unwrap();
        fs::write(dir.join("junk.txt"), b"x").unwrap();
        prune_all(&tmp.0, now).unwrap();
        assert!(list(&dir).unwrap().is_empty());
        // Unknown files are left alone, so the directory stays.
        assert!(dir.join("junk.txt").exists());
    }

    #[test]
    fn rejects_odd_note_ids() {
        assert!(note_dir(Path::new("v"), "4f6c-a_1").is_some());
        assert!(note_dir(Path::new("v"), "../x").is_none());
        assert!(note_dir(Path::new("v"), "").is_none());
    }

    #[test]
    fn honours_custom_retention_and_unlimited() {
        let now = 1_000 * DAY_MS;
        let versions: Vec<Version> = [2, 10, 40].into_iter().map(|d| v(now - d * DAY_MS, 1)).collect();
        assert_eq!(keep_with_max_age(&versions, now, max_age_ms(7)), vec![true, false, false]);
        assert_eq!(keep_with_max_age(&versions, now, max_age_ms(30)), vec![true, true, false]);
        assert_eq!(keep_with_max_age(&versions, now, max_age_ms(0)), vec![true, true, true]);
    }
}
