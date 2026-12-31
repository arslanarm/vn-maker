//! The packed game bundle (`game.vnb`): a zip archive with a manifest, the
//! project JSON files and the binary assets.
//!
//! The bundle is read by the player on native **and** wasm, so the reader lives
//! here in `vn-core` (not in `vn-export`) to keep `vn-player` free of the export
//! toolchain's future dependencies (MP3 decoding, font subsetting). Everything
//! works on byte slices, so the core stays I/O-free.
//!
//! Archive layout:
//! ```text
//! game.vnb
//!   manifest.json         BundleManifest (see spec/bundle-format)
//!   project.json
//!   characters/<id>.json
//!   scenes/<id>.json
//!   assets/images/...     assets/audio/...
//! ```

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::io::{Cursor, Read, Seek, Write};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::error::FormatError;
use crate::files::from_files;
use crate::model::{is_valid_game_id, Project};
use crate::theme::{self, Theme};
use crate::validate::{AssetIndex, Issue, Severity};

/// Version of the bundle/manifest layout.
pub const BUNDLE_VERSION: u32 = 1;
/// Name of the manifest entry inside the archive.
pub const MANIFEST_PATH: &str = "manifest.json";
/// Where the exporter puts the subset dialogue/UI font (see `spec/bundle-format`).
pub const FONT_PATH: &str = "assets/fonts/game.otf";
/// The OFL licence text shipped next to [`FONT_PATH`].
pub const FONT_LICENSE_PATH: &str = "assets/fonts/OFL.txt";
/// Letters the game's other fonts lack (Noto Sans, subset). Only in games that
/// have such letters; the player takes a letter from here one by one.
pub const SECOND_FONT_PATH: &str = "assets/fonts/game-letters.ttf";
/// The OFL licence text shipped next to [`SECOND_FONT_PATH`].
pub const SECOND_FONT_LICENSE_PATH: &str = "assets/fonts/game-letters-OFL.txt";
/// Upper bound for one unpacked entry. A crafted/broken header cannot make us
/// allocate absurd amounts on wasm32 (where `usize` is 32 bits).
pub const MAX_ENTRY_BYTES: u64 = 256 * 1024 * 1024;

/// A problem packing or opening a bundle.
#[derive(Clone, Debug, PartialEq)]
pub enum BundleError {
    /// The zip container is malformed or truncated.
    Archive {
        message: String,
    },
    /// The manifest is missing or unreadable.
    MissingManifest,
    /// The manifest does not match the documented shape.
    InvalidManifest {
        message: String,
    },
    /// Written by a newer exporter than this build understands.
    UnsupportedBundleVersion {
        found: u32,
        supported: u32,
    },
    /// Bundle contains a newer `animations.json` than this player understands.
    UnsupportedAnimationsVersion {
        found: u32,
        supported: u32,
    },
    /// Bundle contains a newer `screens.json` than this player understands.
    UnsupportedScreensVersion {
        found: u32,
        supported: u32,
    },
    /// A path is not a safe project-relative path.
    InvalidPath {
        path: String,
    },
    /// A project file is not valid UTF-8.
    Utf8 {
        path: String,
    },
    /// A manifest entry has no file in the archive.
    MissingEntry {
        path: String,
    },
    /// The archive has a file the manifest does not list.
    UnexpectedEntry {
        path: String,
    },
    /// The same path appears twice.
    DuplicateEntry {
        path: String,
    },
    SizeMismatch {
        path: String,
        expected: u64,
        found: u64,
    },
    HashMismatch {
        path: String,
    },
    /// A file is too large for the player's per-entry limit.
    EntryTooLarge {
        path: String,
        size: u64,
        limit: u64,
    },
    /// Manifest metadata disagrees with the packed project.
    InconsistentManifest {
        message: String,
    },
    /// The packed project itself is invalid.
    Project(FormatError),
    /// `theme.json` is present but cannot be parsed.
    Theme(FormatError),
    /// `screens.json` is present but cannot be parsed.
    Screens(FormatError),
    /// A `game_id` (project or manifest) is not a safe `[a-z0-9_]+` slug.
    InvalidGameId {
        id: String,
    },
    /// The project has a file at a path the exporter writes itself.
    ReservedPath {
        path: String,
    },
    /// The media pipeline (MP3→OGG, font subsetting) failed.
    Media {
        path: String,
        message: String,
    },
    /// Validation found blocking problems (errors, or missing assets, which
    /// would show an empty screen in the exported game).
    Invalid {
        issues: Vec<Issue>,
    },
    /// Reading a project folder for packing failed.
    Io {
        message: String,
    },
}

impl fmt::Display for BundleError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BundleError::Archive { message } => write!(f, "invalid bundle archive: {message}"),
            BundleError::MissingManifest => {
                write!(f, "bundle has no `{MANIFEST_PATH}`")
            }
            BundleError::InvalidManifest { message } => {
                write!(f, "invalid bundle manifest: {message}")
            }
            BundleError::UnsupportedBundleVersion { found, supported } => write!(
                f,
                "bundle version {found} is newer than supported version {supported}"
            ),
            BundleError::UnsupportedAnimationsVersion { found, supported } => write!(
                f,
                "bundle animations version {found} is newer than supported version {supported}; use a newer player"
            ),
            BundleError::UnsupportedScreensVersion { found, supported } => write!(
                f,
                "bundle screens version {found} is newer than supported version {supported}; use a newer player"
            ),
            BundleError::InvalidPath { path } => {
                write!(f, "`{path}` is not a safe project-relative path")
            }
            BundleError::Utf8 { path } => write!(f, "`{path}` is not valid UTF-8"),
            BundleError::MissingEntry { path } => {
                write!(
                    f,
                    "manifest lists `{path}` but the archive does not contain it"
                )
            }
            BundleError::UnexpectedEntry { path } => {
                write!(
                    f,
                    "archive contains `{path}` but the manifest does not list it"
                )
            }
            BundleError::DuplicateEntry { path } => write!(f, "archive contains `{path}` twice"),
            BundleError::SizeMismatch {
                path,
                expected,
                found,
            } => write!(
                f,
                "`{path}` is {found} bytes but the manifest says {expected}"
            ),
            BundleError::HashMismatch { path } => {
                write!(
                    f,
                    "`{path}` does not match its manifest hash (corrupted bundle)"
                )
            }
            BundleError::EntryTooLarge { path, size, limit } => write!(
                f,
                "file \"{path}\" is too large ({:.1} MB, limit {:.0} MB); convert it to OGG or shrink the image",
                *size as f64 / 1_048_576.0,
                *limit as f64 / 1_048_576.0
            ),
            BundleError::InconsistentManifest { message } => {
                write!(f, "bundle manifest disagrees with the project: {message}")
            }
            BundleError::Project(error) => write!(f, "project in bundle: {error}"),
            BundleError::Theme(error) => write!(f, "theme in bundle: {error}"),
            BundleError::Screens(error) => write!(f, "screens in bundle: {error}"),
            BundleError::InvalidGameId { id } => write!(
                f,
                "invalid game_id \"{id}\": use lowercase letters, digits and underscores"
            ),
            BundleError::ReservedPath { path } => write!(
                f,
                "the project has a file named \"{path}\" at its top level; the export writes a file with that name itself. Rename or move that file"
            ),
            BundleError::Media { path, message } => write!(f, "media \"{path}\": {message}"),
            BundleError::Invalid { issues } => {
                let first: Vec<&str> = issues
                    .iter()
                    .take(3)
                    .map(|issue| issue.message.as_str())
                    .collect();
                write!(
                    f,
                    "project has {} blocking issue(s): {}",
                    issues.len(),
                    first.join(" ")
                )
            }
            BundleError::Io { message } => write!(f, "reading project files: {message}"),
        }
    }
}

impl std::error::Error for BundleError {}

impl From<FormatError> for BundleError {
    fn from(error: FormatError) -> Self {
        BundleError::Project(error)
    }
}

/// One entry of [`BundleManifest::entries`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BundleEntry {
    /// Project-relative path with forward slashes.
    pub path: String,
    pub size: u64,
    /// Integrity hash of the contents (FNV-1a 64, 16 hex chars).
    pub hash: String,
}

impl BundleEntry {
    pub fn from_bytes(path: impl Into<String>, bytes: &[u8]) -> Self {
        BundleEntry {
            path: path.into(),
            size: bytes.len() as u64,
            hash: content_hash(bytes),
        }
    }
}

/// `manifest.json` inside the bundle.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BundleManifest {
    pub bundle_version: u32,
    pub project_title: String,
    /// `project.json`'s `game_id`, when the project has one. The player uses
    /// this for the save namespace; older bundles/projects omit it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game_id: Option<String>,
    /// `project.json`'s `format_version` at pack time.
    pub format_version: u32,
    /// Every payload file (not `manifest.json` itself), sorted by path.
    pub entries: Vec<BundleEntry>,
}

/// Integrity hash of a file's bytes: FNV-1a 64-bit, hex encoded. This detects
/// truncation/corruption; it is not a security boundary.
pub fn content_hash(bytes: &[u8]) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// A project-relative path is non-empty, uses `/`, is not absolute and has no
/// empty, `.` or `..` component (no escaping the bundle root).
pub fn validate_entry_path(path: &str) -> Result<(), BundleError> {
    let invalid = path.is_empty()
        || path.starts_with('/')
        || path.contains('\\')
        || path.contains(':')
        || path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..");
    if invalid {
        Err(BundleError::InvalidPath {
            path: path.to_string(),
        })
    } else {
        Ok(())
    }
}

/// Pack a project (map of relative path → bytes) into a bundle. The project is
/// loaded first, so a broken project is refused with a readable error.
pub fn pack(files: &BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, BundleError> {
    pack_with_preview(files, false)
}

/// Pack a project for the editor's preview: the same bundle as [`pack`], but an
/// empty hotspots step does not block the frame (the preview skips it; export
/// still refuses the project).
pub fn pack_preview(files: &BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, BundleError> {
    pack_with_preview(files, true)
}

fn pack_with_preview(
    files: &BTreeMap<String, Vec<u8>>,
    preview: bool,
) -> Result<Vec<u8>, BundleError> {
    let project = load_project(files)?;
    if let Some(game_id) = &project.meta.game_id {
        if !game_id.is_empty() && !is_valid_game_id(game_id) {
            return Err(BundleError::InvalidGameId {
                id: game_id.clone(),
            });
        }
    }
    let mut asset_paths: Vec<String> = files
        .keys()
        .filter(|path| path.starts_with("assets/"))
        .cloned()
        .collect();
    if let Some(bytes) = files.get(crate::animation::manifest::ANIMATIONS_FILE) {
        let manifest: crate::animation::manifest::AnimationsManifest =
            serde_json::from_slice(bytes).map_err(|error| BundleError::InvalidManifest {
                message: error.to_string(),
            })?;
        if manifest.animations_version != crate::animation::manifest::ANIMATIONS_VERSION {
            return Err(BundleError::UnsupportedAnimationsVersion {
                found: manifest.animations_version,
                supported: crate::animation::manifest::ANIMATIONS_VERSION,
            });
        }
        asset_paths.extend(manifest.animations.keys().cloned());
    }
    let assets = AssetIndex::from_paths(asset_paths);
    let theme = match files.get(crate::theme::THEME_FILE) {
        Some(bytes) => {
            let text = std::str::from_utf8(bytes).map_err(|_| {
                BundleError::Theme(FormatError::Parse {
                    path: crate::theme::THEME_FILE.into(),
                    message: "theme.json is not valid UTF-8".into(),
                })
            })?;
            Some(Theme::from_json(text).map_err(BundleError::Theme)?)
        }
        None => None,
    };
    let extra_fonts: BTreeSet<String> = theme
        .as_ref()
        .map(|theme| {
            theme
                .fonts
                .player_choices
                .iter()
                .map(|c| c.id.clone())
                .collect()
        })
        .unwrap_or_default();
    let insert_styles: BTreeSet<String> = theme
        .as_ref()
        .map(|theme| theme.inserts.styles.keys().cloned().collect())
        .unwrap_or_default();
    let caption_styles: BTreeSet<String> = theme
        .as_ref()
        .map(|theme| theme.captions.styles.keys().cloned().collect())
        .unwrap_or_default();
    let mut blocking: Vec<Issue> = crate::validate::validate_with_context(
        &project,
        &assets,
        None,
        Some(&extra_fonts),
        Some(&insert_styles),
        Some(&caption_styles),
    )
    .into_iter()
    .filter(|issue| issue.severity == Severity::Error)
    .collect();
    if let Some(theme) = &theme {
        blocking.extend(
            theme::validate(theme, &assets)
                .into_iter()
                .filter(|issue| issue.severity == Severity::Error),
        );
    }
    if let Some(bytes) = files.get(crate::screens::SCREENS_FILE) {
        let text = std::str::from_utf8(bytes).map_err(|_| {
            BundleError::Screens(FormatError::Parse {
                path: crate::screens::SCREENS_FILE.into(),
                message: "screens.json is not valid UTF-8".into(),
            })
        })?;
        let screens = crate::screens::Screens::from_json(text).map_err(BundleError::Screens)?;
        blocking.extend(
            crate::screens::validate(&screens, &project, &assets)
                .into_iter()
                .filter(|issue| issue.severity == Severity::Error),
        );
    }
    if preview {
        blocking.retain(crate::validate::issue_blocks_preview);
    }
    if !blocking.is_empty() {
        return Err(BundleError::Invalid { issues: blocking });
    }
    let manifest = build_manifest(&project, files);
    write_archive(&manifest, files)
}

/// Write a bundle from an explicit manifest and files. `open` verifies the two
/// agree; this is also handy for tests and for future custom exports.
pub fn write_archive(
    manifest: &BundleManifest,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<Vec<u8>, BundleError> {
    for entry in &manifest.entries {
        if entry.path == MANIFEST_PATH {
            return Err(BundleError::InvalidManifest {
                message: format!("`{MANIFEST_PATH}` must not be listed as a payload entry"),
            });
        }
        validate_entry_path(&entry.path)?;
    }
    for (path, bytes) in files {
        validate_entry_path(path)?;
        if path == MANIFEST_PATH {
            return Err(BundleError::InvalidPath { path: path.clone() });
        }
        check_entry_size(path, bytes.len() as u64, MAX_ENTRY_BYTES)?;
    }

    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));

    let mut manifest_json =
        serde_json::to_vec_pretty(manifest).map_err(|error| BundleError::InvalidManifest {
            message: error.to_string(),
        })?;
    manifest_json.push(b'\n');
    writer
        .start_file(MANIFEST_PATH, write_options(MANIFEST_PATH))
        .map_err(archive_error)?;
    writer.write_all(&manifest_json).map_err(archive_error)?;

    for (path, bytes) in files {
        writer
            .start_file(path.as_str(), write_options(path))
            .map_err(archive_error)?;
        writer.write_all(bytes).map_err(archive_error)?;
    }

    let cursor = writer.finish().map_err(archive_error)?;
    Ok(cursor.into_inner())
}

/// Shared raw bundle bytes. Wrapping `Arc<Vec<u8>>` lets `open_owned` and
/// `open_shared` keep the original allocation by reference count instead of
/// copying the whole bundle.
#[derive(Clone, Debug)]
struct BundleBytes(Arc<Vec<u8>>);

impl AsRef<[u8]> for BundleBytes {
    fn as_ref(&self) -> &[u8] {
        self.0.as_slice()
    }
}

/// An opened bundle: parsed project plus the shared parsed zip archive and a
/// small index of its payload entries. Entries are decompressed lazily on
/// [`Bundle::read`] / [`Bundle::asset`] demand; only small repeatedly-read
/// documents are cached. Cloning the archive shares its central directory and
/// bytes, so a read does not re-parse the directory.
#[derive(Debug)]
pub struct Bundle {
    manifest: BundleManifest,
    project: Project,
    theme: Option<Theme>,
    screens: Option<crate::screens::Screens>,
    archive: zip::ZipArchive<Cursor<BundleBytes>>,
    entries: BTreeMap<String, PackedEntry>,
    /// Small documents kept decompressed: `project.json`, `characters/*.json`,
    /// `scenes/*.json`, `theme.json`, `screens.json`, `animations.json`.
    cached: BTreeMap<String, Vec<u8>>,
}

#[derive(Clone, Debug)]
struct PackedEntry {
    archive_index: usize,
    size: u64,
    hash: String,
}

/// Small files that are read repeatedly and may stay decompressed in memory.
fn is_cached_file(path: &str) -> bool {
    is_project_file(path)
        || path == crate::theme::THEME_FILE
        || path == crate::screens::SCREENS_FILE
        || path == crate::animation::manifest::ANIMATIONS_FILE
        || path == crate::credits::ASSET_CREDITS_FILE
}

/// Read only `manifest.json` from a bundle, before opening (and decompressing)
/// everything. Cheap enough to resolve the native window title at startup.
///
/// Validates the archive shape, the entry path/size bound and the bundle
/// version, but does not verify payload hashes or the project.
pub fn read_manifest(bytes: &[u8]) -> Result<BundleManifest, BundleError> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(archive_error)?;
    let mut manifest_bytes = None;
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(archive_error)?;
        if entry.is_dir() || entry.name() != MANIFEST_PATH {
            continue;
        }
        manifest_bytes = Some(read_entry(entry, MANIFEST_PATH, MAX_ENTRY_BYTES)?);
        break;
    }
    let manifest_bytes = manifest_bytes.ok_or(BundleError::MissingManifest)?;
    let manifest: BundleManifest =
        serde_json::from_slice(&manifest_bytes).map_err(|error| BundleError::InvalidManifest {
            message: error.to_string(),
        })?;
    if manifest.bundle_version != BUNDLE_VERSION {
        return Err(BundleError::UnsupportedBundleVersion {
            found: manifest.bundle_version,
            supported: BUNDLE_VERSION,
        });
    }
    Ok(manifest)
}

impl Bundle {
    /// Open and verify a bundle from its bytes. Works on wasm: no threads, no fs.
    pub fn open(bytes: &[u8]) -> Result<Bundle, BundleError> {
        Self::open_inner(Arc::new(bytes.to_vec()))
    }

    /// Like [`Bundle::open`], taking ownership of the raw bytes so the fetched
    /// bundle is not copied in memory (used by the player).
    pub fn open_owned(bytes: Vec<u8>) -> Result<Bundle, BundleError> {
        Self::open_inner(Arc::new(bytes))
    }

    /// Like [`Bundle::open_owned`], for callers that need to share the raw
    /// bytes before opening (native window title/icon + runtime).
    pub fn open_shared(bytes: Arc<Vec<u8>>) -> Result<Bundle, BundleError> {
        Self::open_inner(bytes)
    }

    fn open_inner(bytes: Arc<Vec<u8>>) -> Result<Bundle, BundleError> {
        let mut archive = zip::ZipArchive::new(Cursor::new(BundleBytes(Arc::clone(&bytes))))
            .map_err(archive_error)?;
        let mut manifest_index = None;
        let mut archive_index: BTreeMap<String, usize> = BTreeMap::new();
        for index in 0..archive.len() {
            let entry = archive.by_index(index).map_err(archive_error)?;
            if entry.is_dir() {
                continue;
            }
            let path = entry.name().to_string();
            validate_entry_path(&path)?;
            if path == MANIFEST_PATH {
                if manifest_index.replace(index).is_some() {
                    return Err(BundleError::DuplicateEntry { path });
                }
            } else if archive_index.insert(path.clone(), index).is_some() {
                return Err(BundleError::DuplicateEntry { path });
            }
        }

        let manifest_index = manifest_index.ok_or(BundleError::MissingManifest)?;
        let manifest_bytes = {
            let entry = archive.by_index(manifest_index).map_err(archive_error)?;
            read_entry(entry, MANIFEST_PATH, MAX_ENTRY_BYTES)?
        };
        let manifest: BundleManifest =
            serde_json::from_slice(&manifest_bytes).map_err(|error| {
                BundleError::InvalidManifest {
                    message: error.to_string(),
                }
            })?;
        if manifest.bundle_version != BUNDLE_VERSION {
            return Err(BundleError::UnsupportedBundleVersion {
                found: manifest.bundle_version,
                supported: BUNDLE_VERSION,
            });
        }

        // Verify that manifest and archive list the same paths. Payload bytes
        // (size/hash/decompression) are checked on access, except for the
        // small cached documents read eagerly below.
        let mut listed = BTreeSet::new();
        let mut entries: BTreeMap<String, PackedEntry> = BTreeMap::new();
        for entry in &manifest.entries {
            if entry.path == MANIFEST_PATH || !listed.insert(entry.path.clone()) {
                return Err(BundleError::InvalidManifest {
                    message: format!("bad or duplicate entry `{}`", entry.path),
                });
            }
            validate_entry_path(&entry.path)?;
            let Some(&index) = archive_index.get(&entry.path) else {
                return Err(BundleError::MissingEntry {
                    path: entry.path.clone(),
                });
            };
            entries.insert(
                entry.path.clone(),
                PackedEntry {
                    archive_index: index,
                    size: entry.size,
                    hash: entry.hash.clone(),
                },
            );
        }
        for path in archive_index.keys() {
            if !listed.contains(path) {
                return Err(BundleError::UnexpectedEntry { path: path.clone() });
            }
        }

        // Read and verify only the small cached documents at open time.
        let mut cached: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for (path, entry) in &entries {
            if is_cached_file(path) {
                let bytes = read_verified(&mut archive, entry, path, MAX_ENTRY_BYTES)?;
                cached.insert(path.clone(), bytes);
            }
        }

        if let Some(bytes) = cached.get(crate::animation::manifest::ANIMATIONS_FILE) {
            let animations: crate::animation::manifest::AnimationsManifest =
                serde_json::from_slice(bytes).map_err(|error| BundleError::InvalidManifest {
                    message: format!("animations.json: {error}"),
                })?;
            if animations.animations_version > crate::animation::manifest::ANIMATIONS_VERSION {
                return Err(BundleError::UnsupportedAnimationsVersion {
                    found: animations.animations_version,
                    supported: crate::animation::manifest::ANIMATIONS_VERSION,
                });
            }
        }
        let screens = match cached.get(crate::screens::SCREENS_FILE) {
            Some(bytes) => {
                let text = std::str::from_utf8(bytes).map_err(|_| {
                    BundleError::Screens(FormatError::Parse {
                        path: crate::screens::SCREENS_FILE.into(),
                        message: "screens.json is not valid UTF-8".into(),
                    })
                })?;
                match crate::screens::Screens::from_json(text) {
                    Ok(screens) => Some(screens),
                    Err(FormatError::UnsupportedVersion { found, supported }) => {
                        return Err(BundleError::UnsupportedScreensVersion { found, supported });
                    }
                    Err(error) => return Err(BundleError::Screens(error)),
                }
            }
            None => None,
        };

        if let Some(game_id) = &manifest.game_id {
            if !game_id.is_empty() && !is_valid_game_id(game_id) {
                return Err(BundleError::InvalidGameId {
                    id: game_id.clone(),
                });
            }
        }

        let project = load_project(&cached)?;
        let raw_format = raw_project_format(&cached).unwrap_or(project.meta.format_version);
        if raw_format != manifest.format_version {
            return Err(BundleError::InconsistentManifest {
                message: format!(
                    "manifest format_version {} but project is {}",
                    manifest.format_version, raw_format
                ),
            });
        }
        if project.meta.title != manifest.project_title {
            return Err(BundleError::InconsistentManifest {
                message: format!(
                    "manifest title {:?} but project title {:?}",
                    manifest.project_title, project.meta.title
                ),
            });
        }
        if let (Some(manifest_id), Some(project_id)) = (&manifest.game_id, &project.meta.game_id) {
            if manifest_id != project_id {
                return Err(BundleError::InconsistentManifest {
                    message: format!(
                        "manifest game_id {manifest_id:?} but project game_id {project_id:?}"
                    ),
                });
            }
        }

        let theme = match cached.get(crate::theme::THEME_FILE) {
            Some(bytes) => {
                let text = std::str::from_utf8(bytes).map_err(|_| {
                    BundleError::Theme(FormatError::Parse {
                        path: crate::theme::THEME_FILE.into(),
                        message: "theme.json is not valid UTF-8".into(),
                    })
                })?;
                Some(Theme::from_json(text).map_err(BundleError::Theme)?)
            }
            None => None,
        };

        // The asset authors page (`asset_credits.json`, written by export when
        // the theme turns it on) joins the credits after the artist's pages.
        let screens = match cached.get(crate::credits::ASSET_CREDITS_FILE) {
            Some(bytes) => {
                let text =
                    std::str::from_utf8(bytes).map_err(|_| BundleError::InvalidManifest {
                        message: format!(
                            "{} is not valid UTF-8",
                            crate::credits::ASSET_CREDITS_FILE
                        ),
                    })?;
                let page = crate::credits::parse_asset_credits_screen(text)
                    .map_err(|message| BundleError::InvalidManifest { message })?;
                let default_theme;
                let look = match &theme {
                    Some(theme) => theme,
                    None => {
                        default_theme = Theme::default();
                        &default_theme
                    }
                };
                Some(crate::credits::screens_with_asset_credits(
                    screens, &page, look,
                ))
            }
            None => screens,
        };

        Ok(Bundle {
            manifest,
            project,
            theme,
            screens,
            archive,
            entries,
            cached,
        })
    }

    pub fn manifest(&self) -> &BundleManifest {
        &self.manifest
    }

    pub fn project(&self) -> &Project {
        &self.project
    }

    /// Parsed `theme.json`, or `None` for the built-in default look.
    pub fn theme(&self) -> Option<&Theme> {
        self.theme.as_ref()
    }

    /// Parsed `screens.json` (with the asset authors page from
    /// `asset_credits.json` after the credits, when packed), or `None` when
    /// the bundle has no screen content.
    pub fn screens(&self) -> Option<&crate::screens::Screens> {
        self.screens.as_ref()
    }

    /// Integrity/content hash of a packed entry from the reader's path map
    /// (independent of the order of `manifest.entries`). `None` when the
    /// bundle has no such path.
    pub fn entry_hash(&self, path: &str) -> Option<&str> {
        self.entries.get(path).map(|entry| entry.hash.as_str())
    }

    /// Raw bytes of a cached small document (`project.json`, `characters/*.json`,
    /// `scenes/*.json`, `theme.json`, `screens.json`, `animations.json`).
    /// Other entries are decompressed on demand with [`Bundle::read`].
    pub fn file(&self, path: &str) -> Option<&[u8]> {
        self.cached.get(path).map(Vec::as_slice)
    }

    /// Decompress and verify any packed file on demand. Returns `Ok(None)` if
    /// the bundle has no such entry; corrupt entries return an error here
    /// (never panic). The caller owns the returned bytes.
    pub fn read(&self, path: &str) -> Result<Option<Vec<u8>>, BundleError> {
        self.read_with_limit(path, MAX_ENTRY_BYTES)
    }

    fn read_with_limit(&self, path: &str, limit: u64) -> Result<Option<Vec<u8>>, BundleError> {
        if let Some(bytes) = self.cached.get(path) {
            if bytes.len() as u64 > limit {
                return Err(BundleError::EntryTooLarge {
                    path: path.to_string(),
                    size: bytes.len() as u64,
                    limit,
                });
            }
            return Ok(Some(bytes.clone()));
        }
        let Some(entry) = self.entries.get(path) else {
            return Ok(None);
        };
        if entry.size > limit {
            return Err(BundleError::EntryTooLarge {
                path: path.to_string(),
                size: entry.size,
                limit,
            });
        }
        let mut archive = self.archive.clone();
        read_verified(&mut archive, entry, path, limit).map(Some)
    }

    /// Raw bytes of a packed asset, e.g. `assets/images/anna.png`. Returns
    /// `Ok(None)` for project JSON documents (use [`Bundle::file`] for those)
    /// and for unknown paths. The bytes are decompressed on demand and owned by
    /// the caller, so they can be dropped right after creating a texture/sound.
    pub fn asset(&self, path: &str) -> Result<Option<Vec<u8>>, BundleError> {
        if is_project_file(path) {
            Ok(None)
        } else {
            self.read(path)
        }
    }

    /// Paths of all packed files.
    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.entries.keys().map(String::as_str)
    }
}

fn raw_project_format(files: &BTreeMap<String, Vec<u8>>) -> Option<u32> {
    let bytes = files.get("project.json")?;
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let version = value.get("format_version")?.as_u64()?;
    u32::try_from(version).ok()
}

fn build_manifest(project: &Project, files: &BTreeMap<String, Vec<u8>>) -> BundleManifest {
    BundleManifest {
        bundle_version: BUNDLE_VERSION,
        project_title: project.meta.title.clone(),
        game_id: project.meta.game_id.clone().filter(|id| !id.is_empty()),
        // The on-disk project format (not the migrated in-memory version), so
        // an older player that supports this raw format can open the bundle.
        format_version: raw_project_format(files).unwrap_or(project.meta.format_version),
        entries: files
            .iter()
            .map(|(path, bytes)| BundleEntry::from_bytes(path.clone(), bytes))
            .collect(),
    }
}

fn load_project(files: &BTreeMap<String, Vec<u8>>) -> Result<Project, BundleError> {
    let mut text_files: Vec<(String, String)> = Vec::new();
    for (path, bytes) in files {
        if !is_project_file(path) {
            continue;
        }
        let text = String::from_utf8(bytes.clone())
            .map_err(|_| BundleError::Utf8 { path: path.clone() })?;
        text_files.push((path.clone(), text));
    }
    from_files(text_files).map_err(BundleError::from)
}

/// Project JSON documents (as opposed to binary assets).
fn is_project_file(path: &str) -> bool {
    path == "project.json"
        || ((path.starts_with("characters/") || path.starts_with("scenes/"))
            && path.ends_with(".json"))
}

fn read_verified<R: Read + Seek>(
    archive: &mut zip::ZipArchive<R>,
    entry: &PackedEntry,
    path: &str,
    limit: u64,
) -> Result<Vec<u8>, BundleError> {
    let reader = archive
        .by_index(entry.archive_index)
        .map_err(archive_error)?;
    let bytes = read_entry(reader, path, limit)?;
    if bytes.len() as u64 != entry.size {
        return Err(BundleError::SizeMismatch {
            path: path.to_string(),
            expected: entry.size,
            found: bytes.len() as u64,
        });
    }
    if content_hash(&bytes) != entry.hash {
        return Err(BundleError::HashMismatch {
            path: path.to_string(),
        });
    }
    Ok(bytes)
}

fn check_entry_size(path: &str, size: u64, limit: u64) -> Result<(), BundleError> {
    if size > limit {
        Err(BundleError::EntryTooLarge {
            path: path.to_string(),
            size,
            limit,
        })
    } else {
        Ok(())
    }
}

fn archive_error(error: impl fmt::Display) -> BundleError {
    BundleError::Archive {
        message: error.to_string(),
    }
}

/// Images/audio are already compressed; store them as-is (deflate wastes pack
/// time and would force decompressing an asset to read it).
fn write_options(path: &str) -> zip::write::SimpleFileOptions {
    let method = if is_already_compressed(path) {
        zip::CompressionMethod::Stored
    } else {
        zip::CompressionMethod::Deflated
    };
    zip::write::SimpleFileOptions::default()
        .compression_method(method)
        .last_modified_time(zip::DateTime::default())
}

fn is_already_compressed(path: &str) -> bool {
    let extension = path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(
        extension.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "ogg" | "mp3" | "zip"
    )
}

/// Read one archive entry, refusing anything over `limit` bytes. Never trusts
/// the size in the (untrusted) zip header.
fn read_entry<R: Read>(reader: R, path: &str, limit: u64) -> Result<Vec<u8>, BundleError> {
    let mut contents = Vec::new();
    let read = reader
        .take(limit.saturating_add(1))
        .read_to_end(&mut contents)
        .map_err(archive_error)?;
    if read as u64 > limit {
        return Err(BundleError::Archive {
            message: format!("`{path}` is larger than the {limit}-byte entry limit"),
        });
    }
    Ok(contents)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn read_entry_enforces_the_limit() {
        let data = vec![0u8; 10];
        assert_eq!(
            read_entry(Cursor::new(data.clone()), "ok", 10).unwrap(),
            data
        );
        assert!(matches!(
            read_entry(Cursor::new(data), "big", 4).unwrap_err(),
            BundleError::Archive { .. }
        ));
    }

    #[test]
    fn oversized_entries_are_refused() {
        assert!(check_entry_size("ok", 10, 10).is_ok());
        assert!(matches!(
            check_entry_size("big", 11, 10).unwrap_err(),
            BundleError::EntryTooLarge { .. }
        ));
    }

    fn zip_with(files: &[(&str, &[u8])]) -> Vec<u8> {
        use std::io::Write;
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (path, bytes) in files {
            writer
                .start_file(*path, zip::write::SimpleFileOptions::default())
                .unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn read_manifest_returns_the_project_title_without_opening_the_bundle() {
        let project = r#"{"format_version":1,"title":"Тест","start_scene":"s"}"#;
        let scene = br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#;
        let mut files = BTreeMap::new();
        files.insert("project.json".to_string(), project.as_bytes().to_vec());
        files.insert("scenes/s.json".to_string(), scene.to_vec());
        let bytes = pack(&files).unwrap();
        assert_eq!(read_manifest(&bytes).unwrap().project_title, "Тест");
    }

    #[test]
    fn read_manifest_rejects_missing_broken_or_newer_manifests() {
        assert!(matches!(
            read_manifest(&zip_with(&[("project.json", b"{}")])).unwrap_err(),
            BundleError::MissingManifest
        ));
        assert!(matches!(
            read_manifest(&zip_with(&[(MANIFEST_PATH, b"not json")])).unwrap_err(),
            BundleError::InvalidManifest { .. }
        ));
        let manifest = format!(
            r#"{{"bundle_version":{},"project_title":"x","format_version":1,"entries":[]}}"#,
            BUNDLE_VERSION + 1
        );
        assert!(matches!(
            read_manifest(&zip_with(&[(MANIFEST_PATH, manifest.as_bytes())])).unwrap_err(),
            BundleError::UnsupportedBundleVersion { .. }
        ));
    }

    #[test]
    fn size_bound_is_enforced_on_access_not_open() {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        files.insert("assets/images/medium.png".to_string(), vec![7u8; 1024]);
        let bytes = pack(&files).unwrap();
        let bundle = Bundle::open(&bytes).unwrap();
        assert!(bundle.asset("assets/images/medium.png").unwrap().is_some());
        assert!(matches!(
            bundle.read_with_limit("assets/images/medium.png", 64),
            Err(BundleError::EntryTooLarge { .. })
        ));
        assert!(matches!(
            bundle.read_with_limit("project.json", 4),
            Err(BundleError::EntryTooLarge { .. })
        ));
    }
    #[test]
    fn images_are_stored_and_json_deflated() {
        assert!(is_already_compressed("assets/images/a.PNG"));
        assert!(is_already_compressed("assets/audio/a.ogg"));
        assert!(!is_already_compressed("assets/audio/a.wav"));
        assert!(!is_already_compressed("project.json"));
    }
    #[test]
    fn open_rejects_newer_animations_manifest() {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        files.insert(
            "animations.json".to_string(),
            br#"{"animations_version":99,"animations":{}}"#.to_vec(),
        );
        let project = load_project(&files).unwrap();
        let manifest = build_manifest(&project, &files);
        let bytes = write_archive(&manifest, &files).unwrap();
        assert!(matches!(
            Bundle::open(&bytes).unwrap_err(),
            BundleError::UnsupportedAnimationsVersion { found: 99, .. }
        ));
    }
    #[test]
    fn open_rejects_newer_screens_manifest() {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        files.insert(
            "screens.json".to_string(),
            br#"{"screens_version":99}"#.to_vec(),
        );
        let project = load_project(&files).unwrap();
        let manifest = build_manifest(&project, &files);
        let bytes = write_archive(&manifest, &files).unwrap();
        assert!(matches!(
            Bundle::open(&bytes).unwrap_err(),
            BundleError::UnsupportedScreensVersion { found: 99, .. }
        ));
    }
    #[test]
    fn entry_hash_and_asset_lookup_ignore_manifest_entry_order() {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        let logo = b"\x89PNG\r\n\x1a\nlogo-bytes".to_vec();
        files.insert("assets/images/logo.png".to_string(), logo.clone());
        let sorted = pack(&files).unwrap();
        let mut manifest = read_manifest(&sorted).unwrap();
        manifest.entries.reverse();
        assert!(manifest
            .entries
            .windows(2)
            .any(|pair| pair[0].path > pair[1].path));
        let unsorted = write_archive(&manifest, &files).unwrap();
        let bundle = Bundle::open(&unsorted).unwrap();
        // The manifest order is preserved in the reader's public manifest, but
        // entry_hash/read use the reader's path map and still find the entry.
        assert!(bundle
            .manifest()
            .entries
            .windows(2)
            .any(|pair| pair[0].path > pair[1].path));
        assert_eq!(
            bundle.entry_hash("assets/images/logo.png"),
            Some(content_hash(&logo).as_str())
        );
        assert_eq!(bundle.entry_hash("assets/images/absent.png"), None);
        assert_eq!(bundle.asset("assets/images/logo.png").unwrap(), Some(logo));
    }

    #[test]
    fn preview_allows_an_empty_hotspots_step_but_export_keeps_the_error() {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":10,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"type":"hotspots","id":"h","complete":"manual"}
            ],"exit":{"type":"end"}}"#
                .to_vec(),
        );
        let error = pack(&files).unwrap_err();
        let issues = match error {
            BundleError::Invalid { issues } => issues,
            other => panic!("expected validation error, got {other:?}"),
        };
        assert!(issues.iter().any(|issue| {
            issue.kind == crate::validate::IssueKind::HotspotInvalid
                && issue.reason.as_deref() == Some("empty_hotspots")
        }));
        assert!(issues
            .iter()
            .any(|issue| !crate::validate::issue_blocks_preview(issue)));
        assert!(pack_preview(&files).is_ok());
    }

    #[test]
    fn preview_allows_a_jump_without_a_scene_but_not_to_a_deleted_one() {
        let with_jump = |to: &str| {
            BTreeMap::from([
                (
                    "project.json".to_string(),
                    br#"{"format_version":10,"title":"T","start_scene":"s"}"#.to_vec(),
                ),
                (
                    "scenes/s.json".to_string(),
                    format!(
                        r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
                            {{"type":"jump","id":"j","to":"{to}"}},
                            {{"type":"line","id":"l","text":"After"}}
                        ],"exit":{{"type":"end"}}}}"#
                    )
                    .into_bytes(),
                ),
            ])
        };
        let issues = match pack(&with_jump("")).unwrap_err() {
            BundleError::Invalid { issues } => issues,
            other => panic!("expected validation error, got {other:?}"),
        };
        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].reason.as_deref(), Some("unset_target"));
        assert!(pack_preview(&with_jump("gone")).is_err());
        assert!(pack_preview(&with_jump("")).is_ok());

        let project = crate::Project::from_files(
            with_jump("")
                .into_iter()
                .map(|(path, bytes)| (path, String::from_utf8(bytes).unwrap())),
        )
        .unwrap();
        let mut story = crate::Story::new(&project).unwrap();
        assert!(matches!(story.advance(), crate::Event::Line { .. }));
    }

    #[test]
    fn preview_allows_a_set_step_without_a_variable_but_not_a_deleted_one() {
        let with_set = |variable: &str| {
            BTreeMap::from([
                (
                    "project.json".to_string(),
                    br#"{"format_version":10,"title":"T","start_scene":"s"}"#.to_vec(),
                ),
                (
                    "scenes/s.json".to_string(),
                    format!(
                        r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
                            {{"type":"set","id":"v","variable":"{variable}","value":false}}
                        ],"exit":{{"type":"end"}}}}"#
                    )
                    .into_bytes(),
                ),
            ])
        };
        assert!(pack(&with_set("")).is_err());
        assert!(pack_preview(&with_set("")).is_ok());
        assert!(pack_preview(&with_set("gone")).is_err());
    }
}
