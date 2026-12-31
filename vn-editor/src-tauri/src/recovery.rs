//! Crash-recovery copies for unsaved editor edits.
//!
//! Recovery files live only in the editor's own data directory. They never
//! touch the project folder: Save remains the only writer of project files.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use vn_core::screens::Screens;
use vn_core::theme::Theme;
use vn_core::{AppError, FixTarget, Project};

use crate::project::CreditsText;

pub const RECOVERY_VERSION: u32 = 1;
/// Room for more than a thousand scenes of forty steps.
pub const MAX_RECOVERY_BYTES: usize = 16 * 1024 * 1024;
pub const STALE_AFTER_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const FNV64_OFFSET: u64 = 0xcbf29ce484222325;
const FNV64_PRIME: u64 = 0x100000001b3;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecoverySlices {
    pub project: Project,
    #[serde(default)]
    pub theme: Option<Theme>,
    #[serde(default)]
    pub screens: Option<Screens>,
    /// The credits file's text, only when it was edited.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credits: Option<CreditsText>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecoverySnapshot {
    pub recovery_version: u32,
    pub project_path: String,
    pub project_title: String,
    pub saved_at_ms: u64,
    pub base_hash: String,
    pub editor_instance_id: String,
    #[serde(default)]
    pub pid: Option<u32>,
    pub snapshot: RecoverySlices,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RecoveryWriteResult {
    pub saved_at_ms: u64,
    pub base_hash: String,
    pub editor_instance_id: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RecoveryReadResult {
    pub recovery: RecoverySnapshot,
    pub disk_changed: bool,
    pub other_instance_alive: bool,
    /// Written by this very editor: its page has restarted, nobody else edited.
    pub own: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other_instance_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other_pid: Option<u32>,
    /// A copy the artist set aside to open the saved version; its number.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aside: Option<u64>,
    /// When the newest of the older copies set aside was written.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub earlier_ms: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecoveryOwner {
    Current,
    OtherLive,
    OtherGone,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RecoveryError {
    TooLarge,
    Invalid(String),
    Io(String),
}

impl RecoveryError {
    pub fn to_app_error(&self) -> AppError {
        let raw = self.to_string();
        let code = match self {
            RecoveryError::TooLarge => "recovery.too_large",
            RecoveryError::Invalid(_) => "recovery.invalid",
            RecoveryError::Io(_) => "recovery.write_failed",
        };
        let error = AppError::new(code, &raw)
            .with_target(FixTarget::none("global"))
            .with_details(&raw);
        match self {
            RecoveryError::TooLarge => {
                error.with_param("mib", (MAX_RECOVERY_BYTES / (1024 * 1024)).to_string())
            }
            _ => error,
        }
    }
}

impl std::fmt::Display for RecoveryError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RecoveryError::TooLarge => write!(
                formatter,
                "The recovery copy is larger than {} MiB.",
                MAX_RECOVERY_BYTES / (1024 * 1024)
            ),
            RecoveryError::Invalid(message) | RecoveryError::Io(message) => {
                write!(formatter, "{message}")
            }
        }
    }
}

pub struct RecoveryWriteInput<'a> {
    pub data_dir: &'a Path,
    pub project_root: &'a Path,
    pub project: &'a Project,
    pub theme: Option<&'a Theme>,
    pub screens: Option<&'a Screens>,
    pub credits: Option<&'a CreditsText>,
    pub base_hash: &'a str,
    pub editor_instance_id: &'a str,
    pub pid: Option<u32>,
    pub saved_at_ms: u64,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash = FNV64_OFFSET;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(FNV64_PRIME);
    }
    hash
}

pub fn fnv1a64_hex(bytes: &[u8]) -> String {
    format!("{:016x}", fnv1a64(bytes))
}

fn recoveries_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("recoveries")
}

/// Recovery file path for a canonical project root. The file name is a stable
/// 64-bit FNV-1a hash of the root, so paths never leak separators into it.
pub fn recovery_path(data_dir: &Path, canonical_project_root: &Path) -> PathBuf {
    let hash = fnv1a64_hex(canonical_project_root.to_string_lossy().as_bytes());
    recoveries_dir(data_dir).join(format!("{hash}.json"))
}

const PARSE_STACK: usize = 16 * 1024 * 1024;
const ASIDE: &str = ".aside-";

/// The copies the artist has set aside (#j8aj5np9), the newest first: the
/// saved version was opened instead of them, with the promise to keep them.
/// New copies, saving and the startup cleanup leave them alone.
fn aside_paths(data_dir: &Path, canonical_project_root: &Path) -> Vec<(u64, PathBuf)> {
    let own = recovery_path(data_dir, canonical_project_root);
    let Some(stem) = own.file_stem().and_then(|stem| stem.to_str()) else {
        return Vec::new();
    };
    let prefix = format!("{stem}{ASIDE}");
    let mut found: Vec<(u64, PathBuf)> = std::fs::read_dir(recoveries_dir(data_dir))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let number = name.to_str()?.strip_prefix(&prefix)?;
            let number = number.strip_suffix(".json")?.parse().ok()?;
            Some((number, entry.path()))
        })
        .collect();
    found.sort_by_key(|(number, _)| std::cmp::Reverse(*number));
    found
}

fn aside_path(data_dir: &Path, canonical_project_root: &Path, number: u64) -> PathBuf {
    recovery_path(data_dir, canonical_project_root).with_extension(format!("aside-{number}.json"))
}

fn hash_text(hasher: &mut u64, label: &str, text: &str) {
    hash_bytes(hasher, label.as_bytes());
    hash_bytes(hasher, &(text.len() as u64).to_le_bytes());
    hash_bytes(hasher, text.as_bytes());
}

fn hash_bytes(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash ^= u64::from(*byte);
        *hash = hash.wrapping_mul(FNV64_PRIME);
    }
}

/// Hash of the canonical disk snapshot (`project` files + `theme.json` +
/// `screens.json`) with fixed framing and FNV-1a 64-bit.
pub fn snapshot_hash(
    project: &Project,
    theme: Option<&Theme>,
    screens: Option<&Screens>,
) -> Result<String, String> {
    let files = project
        .to_files()
        .map_err(|error| format!("cannot serialise the project: {error}"))?;
    let mut hash = FNV64_OFFSET;
    for (path, text) in files {
        hash_text(&mut hash, "project-file", &path);
        hash_text(&mut hash, "project-text", &text);
    }
    if let Some(theme) = theme {
        let text = theme
            .to_json()
            .map_err(|error| format!("cannot serialise theme.json: {error}"))?;
        hash_text(&mut hash, "theme.json", &text);
    }
    if let Some(screens) = screens {
        if !screens.is_empty() {
            let text = screens
                .to_json()
                .map_err(|error| format!("cannot serialise screens.json: {error}"))?;
            hash_text(&mut hash, "screens.json", &text);
        }
    }
    Ok(format!("fnv1a64:{hash:016x}"))
}

pub fn valid_hash(value: &str) -> bool {
    value
        .strip_prefix("fnv1a64:")
        .is_some_and(|hex| hex.len() == 16 && hex.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

pub fn valid_instance_id(value: &str) -> bool {
    (8..=128).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn format_instance_id(bytes: [u8; 16]) -> String {
    let mut bytes = bytes;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

static INSTANCE_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Opaque random-looking instance id, generated without a new dependency.
pub fn new_editor_instance_id() -> String {
    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut file) = std::fs::File::open("/dev/urandom") {
            let mut bytes = [0u8; 16];
            if file.read_exact(&mut bytes).is_ok() {
                return format_instance_id(bytes);
            }
        }
    }
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut bytes = [0u8; 16];
    let counter = INSTANCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = now_ms();
    for chunk in bytes.chunks_mut(8) {
        let mut hasher = RandomState::new().build_hasher();
        hasher.write_u64(nanos);
        hasher.write_u32(std::process::id());
        hasher.write_u64(counter);
        let value = hasher.finish();
        chunk.copy_from_slice(&value.to_le_bytes()[..chunk.len()]);
    }
    format_instance_id(bytes)
}

/// Pure owner-state table: same instance is current; a different instance is
/// live only when the probe says its pid is alive.
pub fn recovery_owner_state(
    current_instance_id: &str,
    stored_instance_id: &str,
    pid_alive: Option<bool>,
) -> RecoveryOwner {
    if current_instance_id == stored_instance_id {
        return RecoveryOwner::Current;
    }
    if pid_alive == Some(true) {
        RecoveryOwner::OtherLive
    } else {
        RecoveryOwner::OtherGone
    }
}

/// Best-effort pid liveness probe. Unknown errors are treated conservatively
/// as alive; only a definite "does not exist" answer returns false.
pub fn pid_is_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    #[cfg(target_os = "linux")]
    {
        Path::new("/proc").join(pid.to_string()).exists()
    }
    #[cfg(all(unix, not(target_os = "linux")))]
    {
        let output = std::process::Command::new("kill")
            .arg("-0")
            .arg(pid.to_string())
            .output();
        return match output {
            Ok(output) => {
                if output.status.success() {
                    true
                } else {
                    let stderr = String::from_utf8_lossy(&output.stderr).to_ascii_lowercase();
                    if stderr.contains("no such process") {
                        false
                    } else {
                        true
                    }
                }
            }
            Err(_) => true,
        };
    }
    #[cfg(windows)]
    {
        let output = std::process::Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .output();
        return match output {
            Ok(output) if output.status.success() => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                stdout.contains(&format!("\"{pid}\""))
            }
            Err(_) => true,
            _ => true,
        };
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pid;
        true
    }
}

fn validate_recovery(
    recovery: &RecoverySnapshot,
    canonical_project_root: &Path,
) -> Result<(), String> {
    if recovery.recovery_version != RECOVERY_VERSION {
        return Err(format!(
            "unsupported recovery version {}",
            recovery.recovery_version
        ));
    }
    if recovery.project_path != canonical_project_root.to_string_lossy() {
        return Err("recovery belongs to another project".into());
    }
    if !valid_hash(&recovery.base_hash) {
        return Err("invalid base hash".into());
    }
    if !valid_instance_id(&recovery.editor_instance_id) {
        return Err("invalid editor instance id".into());
    }
    if recovery.project_title != recovery.snapshot.project.meta.title {
        return Err("project title does not match the snapshot".into());
    }
    Ok(())
}

fn write_atomic_bytes(path: &Path, bytes: &[u8]) -> Result<(), RecoveryError> {
    let parent = path
        .parent()
        .ok_or_else(|| RecoveryError::Io("recovery path has no parent".into()))?;
    std::fs::create_dir_all(parent)
        .map_err(|error| RecoveryError::Io(format!("cannot create recoveries folder: {error}")))?;
    let tmp = path.with_extension(format!(
        "json.tmp-{}-{}",
        std::process::id(),
        INSTANCE_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let result = (|| -> Result<(), RecoveryError> {
        let mut file = std::fs::File::create(&tmp)
            .map_err(|error| RecoveryError::Io(format!("cannot write recovery copy: {error}")))?;
        file.write_all(bytes)
            .map_err(|error| RecoveryError::Io(format!("cannot write recovery copy: {error}")))?;
        file.sync_all()
            .map_err(|error| RecoveryError::Io(format!("cannot flush recovery copy: {error}")))?;
        drop(file);
        std::fs::rename(&tmp, path)
            .map_err(|error| RecoveryError::Io(format!("cannot replace recovery copy: {error}")))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

pub fn write_recovery(input: RecoveryWriteInput<'_>) -> Result<RecoveryWriteResult, RecoveryError> {
    if !valid_hash(input.base_hash) {
        return Err(RecoveryError::Invalid("invalid base hash".into()));
    }
    if !valid_instance_id(input.editor_instance_id) {
        return Err(RecoveryError::Invalid("invalid editor instance id".into()));
    }
    let recovery = RecoverySnapshot {
        recovery_version: RECOVERY_VERSION,
        project_path: input.project_root.to_string_lossy().to_string(),
        project_title: input.project.meta.title.clone(),
        saved_at_ms: input.saved_at_ms,
        base_hash: input.base_hash.to_string(),
        editor_instance_id: input.editor_instance_id.to_string(),
        pid: input.pid,
        snapshot: RecoverySlices {
            project: input.project.clone(),
            theme: input.theme.cloned(),
            screens: input.screens.cloned(),
            credits: input.credits.cloned(),
        },
    };
    let mut text = serde_json::to_string(&recovery)
        .map_err(|error| RecoveryError::Invalid(format!("cannot serialise recovery: {error}")))?;
    text.push('\n');
    if text.len() > MAX_RECOVERY_BYTES {
        return Err(RecoveryError::TooLarge);
    }
    let path = recovery_path(input.data_dir, input.project_root);
    write_atomic_bytes(&path, text.as_bytes())?;
    Ok(RecoveryWriteResult {
        saved_at_ms: input.saved_at_ms,
        base_hash: input.base_hash.to_string(),
        editor_instance_id: input.editor_instance_id.to_string(),
    })
}

/// Read and validate a recovery file. Missing, corrupt, oversized, legacy or
/// foreign copies return None and are cleaned up; this never touches project
/// files.
fn load_valid_recovery(
    path: &Path,
    canonical_project_root: &Path,
) -> Option<Box<RecoverySnapshot>> {
    match parse_recovery(path, canonical_project_root) {
        Ok(recovery) => Some(recovery),
        Err(Unreadable::NotThere) => None,
        Err(Unreadable::Broken) => {
            let _ = std::fs::remove_file(path);
            None
        }
    }
}

enum Unreadable {
    NotThere,
    Broken,
}

fn parse_recovery(
    path: &Path,
    canonical_project_root: &Path,
) -> Result<Box<RecoverySnapshot>, Unreadable> {
    let metadata = std::fs::metadata(path).map_err(|_| Unreadable::NotThere)?;
    if metadata.len() > MAX_RECOVERY_BYTES as u64 {
        return Err(Unreadable::Broken);
    }
    let text = std::fs::read_to_string(path).map_err(|_| Unreadable::NotThere)?;
    // Reading a project with its theme takes about 2 MB of stack in a debug
    // build: as much as the thread of a command has.
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .stack_size(PARSE_STACK)
            .spawn_scoped(scope, || {
                let recovery: Box<RecoverySnapshot> =
                    serde_json::from_str(&text).map_err(|_| Unreadable::Broken)?;
                validate_recovery(&recovery, canonical_project_root)
                    .map_err(|_| Unreadable::Broken)?;
                Ok(recovery)
            })
            // Not the copy's fault: it must not be removed as a broken one.
            .map_err(|_| Unreadable::NotThere)?
            .join()
            .unwrap_or(Err(Unreadable::NotThere))
    })
}

pub fn read_recovery(
    data_dir: &Path,
    canonical_project_root: &Path,
    disk_hash: &str,
    current_instance_id: &str,
) -> Option<RecoveryReadResult> {
    let path = recovery_path(data_dir, canonical_project_root);
    // One that cannot be read is passed over, never removed.
    let mut asides = aside_paths(data_dir, canonical_project_root)
        .into_iter()
        .filter_map(|(number, path)| {
            Some((number, parse_recovery(&path, canonical_project_root).ok()?))
        });
    let Some(recovery) = load_valid_recovery(&path, canonical_project_root) else {
        let (number, recovery) = asides.next()?;
        return Some(RecoveryReadResult {
            disk_changed: recovery.base_hash != disk_hash,
            recovery: *recovery,
            other_instance_alive: false,
            own: false,
            other_instance_id: None,
            other_pid: None,
            aside: Some(number),
            earlier_ms: asides.next().map(|(_, earlier)| earlier.saved_at_ms),
        });
    };
    let owner = recovery_owner_state(
        current_instance_id,
        &recovery.editor_instance_id,
        recovery.pid.map(pid_is_alive),
    );
    let other_instance_alive = owner == RecoveryOwner::OtherLive;
    let (other_instance_id, other_pid) = if other_instance_alive {
        (Some(recovery.editor_instance_id.clone()), recovery.pid)
    } else {
        (None, None)
    };
    Some(RecoveryReadResult {
        disk_changed: recovery.base_hash != disk_hash,
        recovery: *recovery,
        other_instance_alive,
        own: owner == RecoveryOwner::Current,
        other_instance_id,
        other_pid,
        aside: None,
        earlier_ms: asides.next().map(|(_, earlier)| earlier.saved_at_ms),
    })
}

/// Keep the copy under a name of its own: the artist opens the saved version,
/// and new edits must not take the copy's place. One that belongs to another
/// live editor stays where it is.
pub fn set_recovery_aside(
    data_dir: &Path,
    canonical_project_root: &Path,
    current_instance_id: &str,
) -> Result<(), String> {
    let path = recovery_path(data_dir, canonical_project_root);
    let Some(recovery) = load_valid_recovery(&path, canonical_project_root) else {
        return Ok(());
    };
    let owner = recovery_owner_state(
        current_instance_id,
        &recovery.editor_instance_id,
        recovery.pid.map(pid_is_alive),
    );
    if owner == RecoveryOwner::OtherLive {
        return Ok(());
    }
    let mut number = recovery.saved_at_ms;
    while aside_path(data_dir, canonical_project_root, number).exists() {
        number += 1;
    }
    std::fs::rename(&path, aside_path(data_dir, canonical_project_root, number))
        .map_err(|error| format!("cannot set the recovery copy aside: {error}"))
}

/// Remove a copy that was set aside: declined, or restored and saved.
pub fn drop_aside(
    data_dir: &Path,
    canonical_project_root: &Path,
    number: u64,
) -> Result<(), String> {
    match std::fs::remove_file(aside_path(data_dir, canonical_project_root, number)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("cannot remove recovery copy: {error}"))
        }
        _ => Ok(()),
    }
}

/// Remove the recovery copy unless it belongs to another live editor instance.
pub fn clear_recovery(
    data_dir: &Path,
    canonical_project_root: &Path,
    current_instance_id: &str,
) -> Result<(), String> {
    let path = recovery_path(data_dir, canonical_project_root);
    if let Some(recovery) = load_valid_recovery(&path, canonical_project_root) {
        let owner = recovery_owner_state(
            current_instance_id,
            &recovery.editor_instance_id,
            recovery.pid.map(pid_is_alive),
        );
        if owner == RecoveryOwner::OtherLive {
            return Ok(());
        }
    }
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("cannot remove recovery copy: {error}")),
    }
}

/// Startup cleanup: remove recovery files older than 30 days or belonging to a
/// project folder that no longer exists. Copies set aside stay: they were
/// promised to be kept, and the project may be on a drive that is not connected.
pub fn prune_stale_recoveries(data_dir: &Path, now_ms: u64) {
    let dir = recoveries_dir(data_dir);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let stale_by_age = entry
            .metadata()
            .ok()
            .and_then(|meta| meta.modified().ok())
            .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64)
            .is_some_and(|modified_ms| now_ms.saturating_sub(modified_ms) > STALE_AFTER_MS);
        if name.contains(".json.tmp-") {
            if stale_by_age {
                let _ = std::fs::remove_file(&path);
            }
            continue;
        }
        if name.contains(ASIDE) || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let missing_project = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            .and_then(|value| {
                value
                    .get("project_path")
                    .and_then(|path| path.as_str())
                    .map(str::to_string)
            })
            .is_some_and(|project_path| !Path::new(&project_path).is_dir());
        if stale_by_age || missing_project {
            let _ = std::fs::remove_file(&path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::screens::Screens;
    use vn_core::theme::Theme;

    struct TempRoot(PathBuf);

    impl std::ops::Deref for TempRoot {
        type Target = Path;

        fn deref(&self) -> &Self::Target {
            &self.0
        }
    }

    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn temp_root(name: &str) -> TempRoot {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "vn-editor-recovery-{name}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&path).unwrap();
        TempRoot(std::fs::canonicalize(path).unwrap())
    }

    fn sample_project(root: &Path) -> (PathBuf, Project, Option<Theme>, Option<Screens>) {
        let parent = root.join("parent");
        std::fs::create_dir_all(&parent).unwrap();
        let (project_root, snapshot) =
            crate::project::create_project(&parent, "Recovery Test", 1280, 720, "en").unwrap();
        let root = std::fs::canonicalize(project_root).unwrap();
        let (project, theme, screens, _assets) = crate::project::read_project_dir(&root).unwrap();
        assert_eq!(snapshot.project, project);
        (root, project, theme, screens)
    }

    fn dir_snapshot(root: &Path) -> Vec<(String, Vec<u8>)> {
        fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>) {
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            let mut entries: Vec<_> = entries.flatten().collect();
            entries.sort_by_key(|entry| entry.path());
            for entry in entries {
                let path = entry.path();
                if path.is_dir() {
                    walk(root, &path, out);
                } else if path.is_file() {
                    let relative = path
                        .strip_prefix(root)
                        .unwrap()
                        .to_string_lossy()
                        .to_string();
                    out.push((relative, std::fs::read(&path).unwrap()));
                }
            }
        }
        let mut out = Vec::new();
        walk(root, root, &mut out);
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn write_sample(
        data_dir: &Path,
        root: &Path,
        project: &Project,
        theme: Option<&Theme>,
        screens: Option<&Screens>,
        hash: &str,
        instance: &str,
        pid: Option<u32>,
        saved_at_ms: u64,
    ) -> RecoveryWriteResult {
        write_recovery(RecoveryWriteInput {
            data_dir,
            project_root: root,
            project,
            theme,
            screens,
            credits: None,
            base_hash: hash,
            editor_instance_id: instance,
            pid,
            saved_at_ms,
        })
        .unwrap()
    }

    #[test]
    fn recovery_path_is_stable_safe_and_project_specific() {
        let data_dir = temp_root("paths");
        let root = temp_root("project-path");
        let other = temp_root("other-path");
        let first = recovery_path(&data_dir, &root);
        assert_eq!(first, recovery_path(&data_dir, &root));
        assert_ne!(first, recovery_path(&data_dir, &other));
        assert_eq!(first.parent().unwrap(), data_dir.join("recoveries"));
        let name = first.file_name().unwrap().to_str().unwrap();
        assert_eq!(name.len(), 21, "16 hex chars + .json");
        assert!(name.ends_with(".json"));
        assert!(name[..16].bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert!(!name.contains(std::path::MAIN_SEPARATOR));
        assert!(valid_hash(
            &snapshot_hash(&sample_project(&root).1, None, None).unwrap()
        ));
        assert!(valid_instance_id(&new_editor_instance_id()));
        assert!(!valid_instance_id("short"));
        assert!(!valid_instance_id("bad id with spaces"));
    }

    #[test]
    fn snapshot_hash_tracks_project_theme_and_screens() {
        let work = temp_root("hash");
        let (_root, project, theme, screens) = sample_project(&work);
        let base = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        assert_eq!(
            base,
            snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap()
        );
        let mut changed = project.clone();
        changed.meta.title = "Changed".into();
        assert_ne!(
            base,
            snapshot_hash(&changed, theme.as_ref(), screens.as_ref()).unwrap()
        );
        assert_ne!(
            base,
            snapshot_hash(&project, Some(&Theme::default()), screens.as_ref()).unwrap()
        );
        let with_screens = Screens {
            splash: vec![vn_core::screens::SplashEntry {
                id: "intro".into(),
                text: "Hello".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_ne!(
            base,
            snapshot_hash(&project, theme.as_ref(), Some(&with_screens)).unwrap()
        );
        assert_eq!(
            snapshot_hash(&project, theme.as_ref(), Some(&Screens::default())).unwrap(),
            base,
            "empty screens are not written to disk"
        );
    }

    #[test]
    fn write_read_canonical_roundtrip_and_clear_idempotent() {
        let work = temp_root("roundtrip");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let before = dir_snapshot(&root);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let instance = new_editor_instance_id();
        let result = write_sample(
            &data_dir,
            &root,
            &project,
            theme.as_ref(),
            screens.as_ref(),
            &hash,
            &instance,
            Some(std::process::id()),
            1765820000000,
        );
        assert_eq!(result.base_hash, hash);
        let path = recovery_path(&data_dir, &root);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.ends_with('\n'));
        assert!(text.contains("\"recovery_version\":1"));
        let result = read_recovery(&data_dir, &root, &hash, &instance).unwrap();
        assert!(!result.disk_changed);
        assert!(!result.other_instance_alive);
        assert!(result.own);
        assert_eq!(result.recovery.snapshot.credits, None);
        assert_eq!(result.recovery.recovery_version, 1);
        assert_eq!(result.recovery.project_path, root.to_string_lossy());
        assert_eq!(result.recovery.project_title, "Recovery Test");
        assert_eq!(result.recovery.base_hash, hash);
        assert_eq!(result.recovery.editor_instance_id, instance);
        assert_eq!(result.recovery.pid, Some(std::process::id()));
        assert_eq!(result.recovery.snapshot.project, project);
        assert_eq!(result.recovery.snapshot.theme, theme);
        assert_eq!(result.recovery.snapshot.screens, screens);
        assert_eq!(result.recovery.saved_at_ms, 1765820000000);
        assert_eq!(
            dir_snapshot(&root),
            before,
            "recovery writes never touch the project folder"
        );
        assert!(
            std::fs::read_dir(data_dir.join("recoveries"))
                .unwrap()
                .all(|entry| !entry
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .contains(".tmp-")),
            "atomic temp file must be renamed away"
        );
        clear_recovery(&data_dir, &root, &instance).unwrap();
        assert!(!path.exists());
        clear_recovery(&data_dir, &root, &instance).unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
        assert_eq!(dir_snapshot(&root), before);
    }

    #[test]
    fn atomic_replace_keeps_only_the_new_copy() {
        let work = temp_root("atomic");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let instance = new_editor_instance_id();
        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 1,
        );
        let mut changed = project.clone();
        changed.meta.title = "Second Copy".into();
        write_sample(
            &data_dir, &root, &changed, None, None, &hash, &instance, None, 2,
        );
        let result = read_recovery(&data_dir, &root, &hash, &instance).unwrap();
        assert_eq!(result.recovery.project_title, "Second Copy");
        let entries: Vec<_> = std::fs::read_dir(data_dir.join("recoveries"))
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries.len(), 1, "{entries:?}");
        assert!(entries[0].ends_with(".json"));
    }

    #[test]
    fn corrupt_oversized_unknown_version_and_legacy_files_are_ignored() {
        let work = temp_root("invalid");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let instance = new_editor_instance_id();
        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 1,
        );
        let path = recovery_path(&data_dir, &root);

        std::fs::write(&path, b"{not json").unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
        assert!(!path.exists(), "corrupt copy is cleaned up");

        std::fs::write(&path, vec![b' '; MAX_RECOVERY_BYTES + 1]).unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
        assert!(!path.exists(), "oversized copy is cleaned up");

        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 1,
        );
        let mut value: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        value["recovery_version"] = serde_json::json!(2);
        std::fs::write(&path, serde_json::to_string(&value).unwrap()).unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
        assert!(!path.exists(), "unknown version is cleaned up");

        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 1,
        );
        let mut value: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        value.as_object_mut().unwrap().remove("base_hash");
        std::fs::write(&path, serde_json::to_string(&value).unwrap()).unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
        assert!(!path.exists(), "legacy copy without base_hash is ignored");

        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 1,
        );
        let mut value: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        value["project_path"] = serde_json::json!("/somewhere/else");
        std::fs::write(&path, serde_json::to_string(&value).unwrap()).unwrap();
        assert!(read_recovery(&data_dir, &root, &hash, &instance).is_none());
    }

    #[test]
    fn owner_state_table_and_pid_probe() {
        assert_eq!(
            recovery_owner_state("same", "same", None),
            RecoveryOwner::Current
        );
        assert_eq!(
            recovery_owner_state("same", "same", Some(false)),
            RecoveryOwner::Current
        );
        assert_eq!(
            recovery_owner_state("me", "other", Some(true)),
            RecoveryOwner::OtherLive
        );
        assert_eq!(
            recovery_owner_state("me", "other", Some(false)),
            RecoveryOwner::OtherGone
        );
        assert_eq!(
            recovery_owner_state("me", "other", None),
            RecoveryOwner::OtherGone
        );

        assert!(pid_is_alive(std::process::id()));
        assert!(!pid_is_alive(0));
        assert!(!pid_is_alive(u32::MAX));
        let mut child = std::process::Command::new("sh")
            .arg("-c")
            .arg("exit 0")
            .spawn()
            .unwrap();
        let dead_pid = child.id();
        let _ = child.wait();
        assert!(!pid_is_alive(dead_pid));
    }

    #[test]
    fn disk_conflict_and_other_instance_are_reported() {
        let work = temp_root("conflict");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let base_hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let stored_instance = "stored-instance-1234";
        let mut edited = project.clone();
        edited.meta.title = "Unsaved edit".into();
        write_sample(
            &data_dir,
            &root,
            &edited,
            None,
            None,
            &base_hash,
            stored_instance,
            None,
            5,
        );

        let mut disk_project = project.clone();
        disk_project.meta.title = "Disk changed".into();
        crate::project::write_project(&root, &disk_project, &theme, &screens).unwrap();
        let disk_hash = snapshot_hash(&disk_project, theme.as_ref(), screens.as_ref()).unwrap();
        assert_ne!(disk_hash, base_hash);

        let result = read_recovery(&data_dir, &root, &disk_hash, "current-instance-5678").unwrap();
        assert!(result.disk_changed);
        assert!(!result.other_instance_alive);
        assert_eq!(result.recovery.snapshot.project.meta.title, "Unsaved edit");

        let result = read_recovery(&data_dir, &root, &disk_hash, stored_instance).unwrap();
        assert!(result.disk_changed);
    }

    #[test]
    fn live_and_dead_other_instances() {
        let work = temp_root("other");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let stored_instance = "other-instance-1234";

        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            stored_instance,
            Some(std::process::id()),
            5,
        );
        let result = read_recovery(&data_dir, &root, &hash, "current-instance-5678").unwrap();
        assert!(result.other_instance_alive);
        assert_eq!(result.other_instance_id.as_deref(), Some(stored_instance));
        assert_eq!(result.other_pid, Some(std::process::id()));

        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            stored_instance,
            None,
            5,
        );
        let result = read_recovery(&data_dir, &root, &hash, "current-instance-5678").unwrap();
        assert!(!result.other_instance_alive);
        assert!(!result.own);
        assert_eq!(result.other_instance_id, None);
        assert_eq!(result.other_pid, None);
    }

    #[test]
    fn edited_credits_come_back() {
        let work = temp_root("credits");
        let data_dir = work.join("data");
        let (root, project, _, _) = sample_project(&work);
        let hash = snapshot_hash(&project, None, None).unwrap();
        let instance = new_editor_instance_id();
        let credits = CreditsText {
            file: "CREDITS.md".into(),
            text: "Music: Anna\n".into(),
        };
        write_recovery(RecoveryWriteInput {
            data_dir: &data_dir,
            project_root: &root,
            project: &project,
            theme: None,
            screens: None,
            credits: Some(&credits),
            base_hash: &hash,
            editor_instance_id: &instance,
            pid: Some(std::process::id()),
            saved_at_ms: 5,
        })
        .unwrap();
        let result = read_recovery(&data_dir, &root, &hash, &instance).unwrap();
        assert_eq!(result.recovery.snapshot.credits, Some(credits));
        // A copy from before the field existed.
        let path = recovery_path(&data_dir, &root);
        let mut old: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        old["snapshot"].as_object_mut().unwrap().remove("credits");
        std::fs::write(&path, old.to_string()).unwrap();
        let result = read_recovery(&data_dir, &root, &hash, &instance).unwrap();
        assert_eq!(result.recovery.snapshot.credits, None);
        assert_eq!(result.recovery.snapshot.project, project);
    }

    #[test]
    fn a_project_of_hundreds_of_scenes_has_a_copy() {
        let work = temp_root("big");
        let data_dir = work.join("data");
        let (root, mut project, _, _) = sample_project(&work);
        let scene = project.scenes.values().next().unwrap().clone();
        let line: vn_core::Step = serde_json::from_value(serde_json::json!({
            "type": "line", "id": "l", "text": "A line of the usual length, one or two rows on the screen of the game."
        }))
        .unwrap();
        for number in 0..600 {
            let mut scene = scene.clone();
            scene.id = format!("scene_{number}");
            scene.steps = vec![line.clone(); 40];
            project.scenes.insert(scene.id.clone(), scene);
        }
        let hash = snapshot_hash(&project, None, None).unwrap();
        let instance = new_editor_instance_id();
        let start = std::time::Instant::now();
        write_sample(
            &data_dir, &root, &project, None, None, &hash, &instance, None, 5,
        );
        let size = std::fs::metadata(recovery_path(&data_dir, &root))
            .unwrap()
            .len();
        println!(
            "{} scenes: {size} bytes in {:?}",
            project.scenes.len(),
            start.elapsed()
        );
        assert!(size > 2 * 1024 * 1024);
        let result = read_recovery(&data_dir, &root, &hash, &instance).unwrap();
        assert_eq!(result.recovery.snapshot.project, project);
    }

    #[test]
    fn clear_skips_recovery_of_another_live_instance() {
        let work = temp_root("clear-other");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let current_instance = "current-instance-5678";
        let stored_instance = "other-instance-1234";
        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            stored_instance,
            Some(std::process::id()),
            5,
        );
        clear_recovery(&data_dir, &root, current_instance).unwrap();
        assert!(
            recovery_path(&data_dir, &root).exists(),
            "a live other instance's copy must survive clear"
        );
        assert!(
            read_recovery(&data_dir, &root, &hash, current_instance)
                .unwrap()
                .other_instance_alive
        );

        // Once the instance is gone, clear removes the stale copy.
        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            stored_instance,
            None,
            5,
        );
        clear_recovery(&data_dir, &root, current_instance).unwrap();
        assert!(!recovery_path(&data_dir, &root).exists());

        // A copy owned by the current instance is removed normally.
        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            current_instance,
            None,
            5,
        );
        clear_recovery(&data_dir, &root, current_instance).unwrap();
        assert!(!recovery_path(&data_dir, &root).exists());
    }

    #[test]
    fn crash_roundtrip_dropping_state_leaves_project_untouched_until_save() {
        let work = temp_root("crash");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let before = dir_snapshot(&root);
        let disk_hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let mut edited = project.clone();
        edited.meta.title = "Recovered title".into();
        let crashed_instance = "crashed-instance-1234";
        write_sample(
            &data_dir,
            &root,
            &edited,
            None,
            None,
            &disk_hash,
            crashed_instance,
            Some(u32::MAX),
            5,
        );
        // Simulate a crash: all in-memory state is dropped, then a fresh host
        // state reopens the project from disk.
        let (reopened, reopened_theme, reopened_screens, assets) =
            crate::project::read_project_dir(&root).unwrap();
        let snapshot = crate::project::snapshot(
            &root,
            reopened.clone(),
            reopened_theme.clone(),
            reopened_screens.clone(),
            assets,
        )
        .unwrap();
        let fresh_instance = new_editor_instance_id();
        let result = read_recovery(&data_dir, &root, &snapshot.disk_hash, &fresh_instance).unwrap();
        assert!(!result.disk_changed);
        assert!(!result.other_instance_alive);
        assert_eq!(
            result.recovery.snapshot.project.meta.title,
            "Recovered title"
        );
        assert_eq!(
            dir_snapshot(&root),
            before,
            "project folder untouched by recovery"
        );
        assert!(!dir_snapshot(&root)
            .iter()
            .any(|(path, _)| path.contains("recovery")));

        // Restore is only in-memory; nothing changes until Save explicitly writes.
        let restored = result.recovery.snapshot;
        assert_eq!(restored.project.meta.title, "Recovered title");
        assert_eq!(dir_snapshot(&root), before);
        crate::project::write_project(&root, &restored.project, &restored.theme, &restored.screens)
            .unwrap();
        let (saved, _, _, _) = crate::project::read_project_dir(&root).unwrap();
        assert_eq!(saved.meta.title, "Recovered title");
    }

    #[test]
    fn copies_set_aside_stay_until_they_are_dropped() {
        let work = temp_root("aside");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let me = "current-instance-5678";
        let write = |title: &str, owner: &str, pid: Option<u32>, at: u64| {
            let mut edited = project.clone();
            edited.meta.title = title.into();
            write_sample(&data_dir, &root, &edited, None, None, &hash, owner, pid, at);
        };
        let read = |disk: &str| read_recovery(&data_dir, &root, disk, me);
        let title = |found: &RecoveryReadResult| found.recovery.project_title.clone();

        set_recovery_aside(&data_dir, &root, me).unwrap();
        assert!(
            read(&hash).is_none(),
            "nothing to set aside is not an error"
        );

        write("First", me, None, 100);
        set_recovery_aside(&data_dir, &root, me).unwrap();
        let first = read(&hash).unwrap();
        assert_eq!((title(&first).as_str(), first.aside), ("First", Some(100)));
        assert!(!first.own, "it is asked about even after a restart");
        assert_eq!(first.earlier_ms, None);

        // New edits, saving and the cleanup go past it.
        write("Second", me, None, 200);
        let fresh = read(&hash).unwrap();
        assert_eq!((title(&fresh).as_str(), fresh.aside), ("Second", None));
        assert_eq!(fresh.earlier_ms, Some(100));
        clear_recovery(&data_dir, &root, me).unwrap();
        prune_stale_recoveries(&data_dir, now_ms() + STALE_AFTER_MS + 1);
        let kept = read("fnv1a64:0000000000000000").unwrap();
        assert_eq!(kept.aside, Some(100));
        assert!(kept.disk_changed, "the project was saved meanwhile");

        // Several, the newest first; copies of the same moment don't collide.
        write("Second", me, None, 200);
        set_recovery_aside(&data_dir, &root, me).unwrap();
        write("Third", me, None, 200);
        set_recovery_aside(&data_dir, &root, me).unwrap();
        let newest = read(&hash).unwrap();
        assert_eq!(
            (title(&newest).as_str(), newest.aside),
            ("Third", Some(201))
        );
        assert_eq!(newest.earlier_ms, Some(200));
        drop_aside(&data_dir, &root, 201).unwrap();
        drop_aside(&data_dir, &root, 201).unwrap();
        assert_eq!(read(&hash).unwrap().aside, Some(200));

        // The copy of another live editor is not ours to move.
        write(
            "Theirs",
            "other-instance-1234",
            Some(std::process::id()),
            300,
        );
        set_recovery_aside(&data_dir, &root, me).unwrap();
        assert!(read(&hash).unwrap().other_instance_alive);
        std::fs::remove_file(recovery_path(&data_dir, &root)).unwrap();

        // One that cannot be read is passed over and left alone.
        let broken = aside_path(&data_dir, &root, 400);
        std::fs::write(&broken, b"{").unwrap();
        assert_eq!(read(&hash).unwrap().aside, Some(200));
        assert!(broken.exists());

        // The project's folder is gone (a drive not connected).
        std::fs::remove_dir_all(&root).unwrap();
        prune_stale_recoveries(&data_dir, now_ms() + STALE_AFTER_MS + 1);
        assert_eq!(aside_paths(&data_dir, &root).len(), 3);
    }

    #[test]
    fn stale_prune_removes_old_and_missing_project_copies_only() {
        let work = temp_root("prune");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let instance = new_editor_instance_id();
        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            &instance,
            None,
            now_ms(),
        );
        let tmp = recoveries_dir(&data_dir).join("0000000000000000.json.tmp-123-1");
        std::fs::write(&tmp, b"partial").unwrap();
        let outside = data_dir.join("outside.json");
        std::fs::write(&outside, b"keep").unwrap();
        prune_stale_recoveries(&data_dir, now_ms());
        assert!(recovery_path(&data_dir, &root).exists());
        assert!(tmp.exists(), "fresh temp file is left alone");
        assert!(outside.exists(), "prune only touches the recoveries folder");

        prune_stale_recoveries(&data_dir, now_ms() + STALE_AFTER_MS + 1);
        assert!(!recovery_path(&data_dir, &root).exists());
        assert!(!tmp.exists(), "stale temp file is removed");
        assert!(outside.exists());

        write_sample(
            &data_dir,
            &root,
            &project,
            None,
            None,
            &hash,
            &instance,
            None,
            now_ms(),
        );
        std::fs::remove_dir_all(&root).unwrap();
        prune_stale_recoveries(&data_dir, now_ms());
        assert!(!recovery_path(&data_dir, &root).exists());
    }
    #[test]
    fn a_copy_of_the_largest_size_is_written_and_one_byte_more_is_not() {
        let data = temp_root("limit-data");
        let folder = temp_root("limit-project");
        let (root, sample, _, _) = sample_project(&folder);
        let data_dir = data.to_path_buf();
        let write = |title: String| {
            let mut project = sample.clone();
            project.meta.title = title;
            write_recovery(RecoveryWriteInput {
                data_dir: &data_dir,
                project_root: &root,
                project: &project,
                theme: None,
                screens: None,
                credits: None,
                base_hash: "fnv1a64:0000000000000000",
                editor_instance_id: "limit-instance-1234",
                pid: None,
                saved_at_ms: 1,
            })
        };
        let size = || {
            std::fs::metadata(recovery_path(&data_dir, &root))
                .unwrap()
                .len() as usize
        };
        write("x".into()).unwrap();
        // The title is written twice: in the project and beside it.
        let room = MAX_RECOVERY_BYTES - size();
        let title = "x".repeat(1 + room / 2);
        write(title.clone()).unwrap();
        assert!(size() <= MAX_RECOVERY_BYTES && size() + 2 > MAX_RECOVERY_BYTES);
        let error = write(title + "x").unwrap_err();
        assert_eq!(error, RecoveryError::TooLarge);
        assert_eq!(error.to_app_error().params["mib"], "16");
    }

    #[test]
    fn recovery_errors_map_to_stable_app_error_codes_and_none_targets() {
        let cases = [
            (RecoveryError::TooLarge, "recovery.too_large"),
            (RecoveryError::Invalid("bad".into()), "recovery.invalid"),
            (RecoveryError::Io("disk".into()), "recovery.write_failed"),
        ];
        for (error, code) in cases {
            let app = error.to_app_error();
            assert_eq!(app.code, code);
            assert!(matches!(
                app.target.as_deref(),
                Some(FixTarget::None { .. })
            ));
            assert!(!app.details.unwrap_or_default().is_empty());
        }
    }

    #[test]
    fn copies_are_read_on_the_small_stack_of_a_command() {
        let work = temp_root("stack");
        let data_dir = work.join("data");
        let (root, project, theme, screens) = sample_project(&work);
        let hash = snapshot_hash(&project, theme.as_ref(), screens.as_ref()).unwrap();
        let me = "current-instance-5678";
        let write = |at: u64| {
            let (theme, screens) = (theme.as_ref(), screens.as_ref());
            write_sample(
                &data_dir, &root, &project, theme, screens, &hash, me, None, at,
            );
        };
        for at in [100, 200] {
            write(at);
            set_recovery_aside(&data_dir, &root, me).unwrap();
        }
        // Less than the 2 MB a command has: other calls stand below this one.
        let on_small_stack = |expected: Option<u64>| {
            std::thread::scope(|scope| {
                std::thread::Builder::new()
                    .stack_size(1024 * 1024)
                    .spawn_scoped(scope, || {
                        let found = read_recovery(&data_dir, &root, &hash, me).unwrap();
                        assert_eq!(found.aside, expected);
                        assert!(found.earlier_ms.is_some());
                    })
                    .unwrap()
                    .join()
                    .unwrap();
            });
        };
        on_small_stack(Some(200));
        write(300);
        on_small_stack(None);
    }
}
