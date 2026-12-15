//! Save slots and persistent player data (settings, seen lines).
//!
//! I/O lives here (the core is I/O-free): native builds write JSON files in a
//! per-user data directory computed without `dirs`; web builds use localStorage
//! through the small `vn_localstorage.js` plugin. Both store the versioned JSON
//! from `vn_core::save`.

use vn_core::save::{Persistent, SaveSlot};

/// Number of legacy save slots (1..9 keep their storage keys).
pub const SLOT_COUNT: usize = 9;
/// Total manual slots cap (small/off thumbnails).
pub const MAX_MANUAL_SLOTS: usize = 60;

/// Map a page × index view coordinate (both 1-based,
/// `per_page = columns × rows`) to the fixed manual slot number 1..=60.
/// The slot number is the storage identity; page/index are presentation only,
/// so changing the theme grid never moves a save (slot 8 is just page 2,
/// index 2 at 6 per page). Keys 1..9 remain compatible.
pub fn manual_slot_index(page: usize, index: usize, per_page: usize) -> Option<usize> {
    if page == 0 || index == 0 || index > per_page || per_page == 0 {
        return None;
    }
    let key = (page - 1) * per_page + index;
    (key <= MAX_MANUAL_SLOTS).then_some(key)
}

/// Present a fixed manual slot number as `(page, index)` (both 1-based) for a
/// grid with `per_page` slots per page.
pub fn slot_page_index(slot: usize, per_page: usize) -> Option<(usize, usize)> {
    if slot == 0 || slot > MAX_MANUAL_SLOTS || per_page == 0 {
        return None;
    }
    Some(((slot - 1) / per_page + 1, (slot - 1) % per_page + 1))
}

/// Result of writing a slot together with its optional thumbnail.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SlotSaveOutcome {
    Saved,
    /// The slot JSON was written, but the thumbnail write failed (e.g. web
    /// quota); the stale thumbnail was cleared and the save is kept.
    SavedWithoutThumbnail(StoreError),
}

/// A storage failure the UI should show to the player.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StoreError {
    /// The filesystem or localStorage rejected the write (e.g. quota).
    Write { message: String },
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Write { message } => write!(f, "{message}"),
        }
    }
}

/// Turn a project title into a filesystem- and key-safe, stable game id: a
/// lowercased slug plus a short hash of the original title so two titles that
/// slugify the same (`"A B"` / `"a-b"`) do not share saves.
pub fn game_id(title: &str) -> String {
    let mut slug = String::new();
    for character in title.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
        if slug.len() >= 40 {
            break;
        }
    }
    let slug = slug.trim_matches('_');
    let slug = if slug.is_empty() { "game" } else { slug };
    let hash = vn_core::bundle::content_hash(title.as_bytes());
    format!("{slug}-{}", &hash[..8])
}

/// Namespace for a project: the explicit stable `game_id` when the project /
/// bundle provides one, otherwise the title-derived fallback. Renaming the
/// title then no longer moves saves.
pub fn project_game_id(explicit: Option<&str>, title: &str) -> String {
    match explicit {
        // Never trust an id into a filesystem path: only valid slugs are used,
        // anything else (`../x`, `/abs`, `C:\…`, `Bad Id`) falls back.
        Some(id) if vn_core::is_valid_game_id(id) => id.to_string(),
        _ => game_id(title),
    }
}

/// File name of a save slot (native). Slots are 1-based.
pub fn slot_file_name(index: usize) -> String {
    format!("slot_{index:02}.json")
}

/// localStorage key of a save slot (web).
pub fn slot_storage_key(game_id: &str, index: usize) -> String {
    format!("vn:{game_id}:slot_{index:02}")
}

/// Native file name of a slot thumbnail (JPEG), next to the slot JSON.
/// Legacy saves used `thumb_NN.png`; `load_thumbnail` still reads them.
pub fn thumbnail_file_name(index: usize) -> String {
    format!("thumb_{index:02}.jpg")
}

/// Legacy PNG thumbnail file name (read-only compatibility).
pub fn legacy_thumbnail_file_name(index: usize) -> String {
    format!("thumb_{index:02}.png")
}

/// localStorage key of a slot thumbnail (base64 JPEG/legacy PNG).
pub fn thumbnail_storage_key(game_id: &str, index: usize) -> String {
    format!("vn:{game_id}:slot_{index:02}.thumb")
}

/// localStorage key of the persistent data (settings + seen lines).
pub fn persistent_storage_key(game_id: &str) -> String {
    format!("vn:{game_id}:persistent")
}

/// File name of the single quick-save slot (native). Separate from the 9 slots.
pub fn quick_file_name() -> &'static str {
    "quick.json"
}

/// localStorage key of the quick-save slot (web).
pub fn quick_storage_key(game_id: &str) -> String {
    format!("vn:{game_id}:quick")
}

/// File name of the auto-save slot (native). Separate from manual/quick keys.
pub fn auto_file_name() -> &'static str {
    "auto.json"
}

/// localStorage key of the auto-save slot (web).
pub fn auto_storage_key(game_id: &str) -> String {
    format!("vn:{game_id}:auto")
}

/// Native file name of the quick-save thumbnail (JPEG).
pub fn quick_thumbnail_file_name() -> &'static str {
    "quick_thumb.jpg"
}

/// Native file name of the auto-save thumbnail (JPEG).
pub fn auto_thumbnail_file_name() -> &'static str {
    "auto_thumb.jpg"
}

/// localStorage key of the quick-save thumbnail (base64 JPEG).
pub fn quick_thumbnail_storage_key(game_id: &str) -> String {
    format!("vn:{game_id}:quick.thumb")
}

/// localStorage key of the auto-save thumbnail (base64 JPEG).
pub fn auto_thumbnail_storage_key(game_id: &str) -> String {
    format!("vn:{game_id}:auto.thumb")
}

/// Save slots and persistent data for one game.
#[derive(Clone, Debug)]
pub struct Store {
    game_id: String,
    preview: bool,
    #[cfg(not(target_arch = "wasm32"))]
    dir: std::path::PathBuf,
    #[cfg(test)]
    fail_thumbnail_writes: bool,
    #[cfg(test)]
    fail_auto_writes: bool,
}

impl Store {
    /// Store for the game with the given project title, in the platform's
    /// per-user data directory.
    pub fn for_title(title: &str) -> Self {
        Store::for_project(None, title)
    }

    /// Store for a project: uses its stable `game_id` when present, else the
    /// title-derived fallback.
    pub fn for_project(game_id: Option<&str>, title: &str) -> Self {
        let game_id = project_game_id(game_id, title);
        Store {
            #[cfg(not(target_arch = "wasm32"))]
            dir: native_base_dir().join(&game_id),
            game_id,
            preview: false,
            #[cfg(test)]
            fail_thumbnail_writes: false,
            #[cfg(test)]
            fail_auto_writes: false,
        }
    }

    /// In-memory preview store: never reads or writes real game storage.
    pub fn preview() -> Self {
        Store {
            game_id: "__preview__".into(),
            preview: true,
            #[cfg(not(target_arch = "wasm32"))]
            dir: std::path::PathBuf::new(),
            #[cfg(test)]
            fail_thumbnail_writes: false,
            #[cfg(test)]
            fail_auto_writes: false,
        }
    }

    /// Store rooted at an explicit directory (tests / tools).
    #[cfg(not(target_arch = "wasm32"))]
    pub fn at(dir: impl Into<std::path::PathBuf>, game_id: impl Into<String>) -> Self {
        Store {
            game_id: game_id.into(),
            preview: false,
            dir: dir.into(),
            #[cfg(test)]
            fail_thumbnail_writes: false,
            #[cfg(test)]
            fail_auto_writes: false,
        }
    }

    pub fn game_id(&self) -> &str {
        &self.game_id
    }

    #[cfg(test)]
    pub fn set_fail_auto_writes(&mut self, fail: bool) {
        self.fail_auto_writes = fail;
    }

    #[cfg(test)]
    pub fn set_fail_thumbnail_writes(&mut self, fail: bool) {
        self.fail_thumbnail_writes = fail;
    }

    /// Load one slot, or `None` if it is empty or unreadable.
    pub fn load_slot(&self, index: usize) -> Option<SaveSlot> {
        let text = self.read(&self.slot_location(index))?;
        SaveSlot::from_json(&text).ok()
    }

    /// Write one slot. `index` is 1-based.
    pub fn save_slot(&self, index: usize, slot: &SaveSlot) -> Result<(), StoreError> {
        let json = slot.to_json().map_err(|error| StoreError::Write {
            message: format!("cannot save: {error}"),
        })?;
        self.write(&self.slot_location(index), &json)
    }

    /// Write a manual slot together with its optional thumbnail. The slot JSON
    /// is written first; if the thumbnail write fails (web quota), the stale
    /// thumbnail is cleared and the slot is kept with `SavedWithoutThumbnail`.
    /// `thumbnail: None` clears any stale thumbnail (e.g. thumbnails off).
    pub fn save_slot_with_thumbnail(
        &self,
        index: usize,
        slot: &SaveSlot,
        thumbnail: Option<&[u8]>,
    ) -> Result<SlotSaveOutcome, StoreError> {
        self.save_slot(index, slot)?;
        match thumbnail {
            Some(bytes) => match self.save_thumbnail(index, bytes) {
                Ok(()) => Ok(SlotSaveOutcome::Saved),
                Err(error) => {
                    self.clear_thumbnail(index);
                    Ok(SlotSaveOutcome::SavedWithoutThumbnail(error))
                }
            },
            None => {
                self.clear_thumbnail(index);
                Ok(SlotSaveOutcome::Saved)
            }
        }
    }

    /// All non-empty manual slots (keys 1..=60), sorted by key.
    pub fn list_slots(&self) -> Vec<(usize, SaveSlot)> {
        (1..=MAX_MANUAL_SLOTS)
            .filter_map(|index| self.load_slot(index).map(|slot| (index, slot)))
            .collect()
    }

    /// Load the single quick-save slot, or `None` if it is empty or unreadable.
    pub fn load_quick(&self) -> Option<SaveSlot> {
        let text = self.read(&self.quick_location())?;
        SaveSlot::from_json(&text).ok()
    }

    /// Write the quick-save slot. It is separate from the 9 numbered slots.
    pub fn save_quick(&self, slot: &SaveSlot) -> Result<(), StoreError> {
        let json = slot.to_json().map_err(|error| StoreError::Write {
            message: format!("cannot quick-save: {error}"),
        })?;
        self.write(&self.quick_location(), &json)
    }

    /// Write the quick-save slot together with its optional thumbnail; a
    /// thumbnail write failure keeps the slot and clears the stale thumbnail.
    pub fn save_quick_with_thumbnail(
        &self,
        slot: &SaveSlot,
        thumbnail: Option<&[u8]>,
    ) -> Result<SlotSaveOutcome, StoreError> {
        self.save_quick(slot)?;
        match thumbnail {
            Some(bytes) => match self.save_quick_thumbnail(bytes) {
                Ok(()) => Ok(SlotSaveOutcome::Saved),
                Err(error) => {
                    self.clear_quick_thumbnail();
                    Ok(SlotSaveOutcome::SavedWithoutThumbnail(error))
                }
            },
            None => {
                self.clear_quick_thumbnail();
                Ok(SlotSaveOutcome::Saved)
            }
        }
    }

    /// Load the auto-save slot (separate key from manual and quick slots).
    pub fn load_auto(&self) -> Option<SaveSlot> {
        let text = self.read(&self.auto_location())?;
        SaveSlot::from_json(&text).ok()
    }

    /// Write the auto-save slot (never touches manual or quick slots).
    pub fn save_auto(&self, slot: &SaveSlot) -> Result<(), StoreError> {
        #[cfg(test)]
        if self.fail_auto_writes {
            return Err(StoreError::Write {
                message: "browser storage is full; delete an old save to continue".into(),
            });
        }
        let json = slot.to_json().map_err(|error| StoreError::Write {
            message: format!("cannot auto-save: {error}"),
        })?;
        self.write(&self.auto_location(), &json)
    }

    /// Write the auto-save slot together with its optional thumbnail; a
    /// thumbnail write failure keeps the slot and clears the stale thumbnail.
    pub fn save_auto_with_thumbnail(
        &self,
        slot: &SaveSlot,
        thumbnail: Option<&[u8]>,
    ) -> Result<SlotSaveOutcome, StoreError> {
        self.save_auto(slot)?;
        match thumbnail {
            Some(bytes) => match self.save_auto_thumbnail(bytes) {
                Ok(()) => Ok(SlotSaveOutcome::Saved),
                Err(error) => {
                    self.clear_auto_thumbnail();
                    Ok(SlotSaveOutcome::SavedWithoutThumbnail(error))
                }
            },
            None => {
                self.clear_auto_thumbnail();
                Ok(SlotSaveOutcome::Saved)
            }
        }
    }

    /// Load a manual slot by page × index (1-based).
    pub fn load_slot_at(&self, page: usize, index: usize, per_page: usize) -> Option<SaveSlot> {
        manual_slot_index(page, index, per_page).and_then(|key| self.load_slot(key))
    }

    /// Save a manual slot by page × index (1-based).
    pub fn save_slot_at(
        &self,
        page: usize,
        index: usize,
        per_page: usize,
        slot: &SaveSlot,
    ) -> Result<(), StoreError> {
        let key = manual_slot_index(page, index, per_page).ok_or_else(|| StoreError::Write {
            message: "slot page/index is outside 1..=60".into(),
        })?;
        self.save_slot(key, slot)
    }

    /// The most recently written save for "Continue": manual (1..=60), quick
    /// or auto, whichever has the newest timestamp.
    pub fn latest_slot(&self) -> Option<(usize, SaveSlot)> {
        let manual = self
            .list_slots()
            .into_iter()
            .max_by_key(|(_, slot)| slot.timestamp);
        let auto = self.load_auto().map(|slot| (0usize, slot));
        let quick = self.load_quick().map(|slot| (usize::MAX, slot));
        [manual, auto, quick]
            .into_iter()
            .flatten()
            .max_by_key(|(_, slot)| slot.timestamp)
    }

    /// Alias of [`Store::latest_slot`] (manual, auto and quick included).
    pub fn latest_any(&self) -> Option<(usize, SaveSlot)> {
        self.latest_slot()
    }

    fn save_thumbnail_at(
        &self,
        native_name: &str,
        web_key: &str,
        bytes: &[u8],
    ) -> Result<(), StoreError> {
        if self.preview {
            return Ok(());
        }
        #[cfg(test)]
        if self.fail_thumbnail_writes {
            return Err(StoreError::Write {
                message: "browser storage is full; delete an old save to continue".into(),
            });
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = web_key;
            self.write_bytes(native_name, bytes)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = native_name;
            self.write(web_key, &base64_encode(bytes))
        }
    }

    fn load_thumbnail_at(
        &self,
        native_name: &str,
        legacy_native: Option<&str>,
        web_key: &str,
    ) -> Option<Vec<u8>> {
        if self.preview {
            return None;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = web_key;
            std::fs::read(self.dir.join(native_name))
                .or_else(|_| match legacy_native {
                    Some(legacy) => std::fs::read(self.dir.join(legacy)),
                    None => Err(std::io::Error::from(std::io::ErrorKind::NotFound)),
                })
                .ok()
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = native_name;
            let _ = legacy_native;
            self.read(web_key)
                .filter(|text| !text.is_empty())
                .and_then(|text| base64_decode(&text))
        }
    }

    fn clear_thumbnail_at(&self, native_name: &str, legacy_native: Option<&str>, web_key: &str) {
        if self.preview {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = web_key;
            let _ = std::fs::remove_file(self.dir.join(native_name));
            if let Some(legacy) = legacy_native {
                let _ = std::fs::remove_file(self.dir.join(legacy));
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = native_name;
            let _ = legacy_native;
            let _ = self.write(web_key, "");
        }
    }

    /// Store a slot thumbnail (JPEG; legacy PNG bytes are still decodable).
    /// `index` is 1-based.
    pub fn save_thumbnail(&self, index: usize, bytes: &[u8]) -> Result<(), StoreError> {
        let native = thumbnail_file_name(index);
        let web = thumbnail_storage_key(&self.game_id, index);
        self.save_thumbnail_at(&native, &web, bytes)
    }

    /// Load a slot thumbnail, or `None` if it is absent/empty/corrupt.
    pub fn load_thumbnail(&self, index: usize) -> Option<Vec<u8>> {
        let native = thumbnail_file_name(index);
        let legacy = legacy_thumbnail_file_name(index);
        let web = thumbnail_storage_key(&self.game_id, index);
        self.load_thumbnail_at(&native, Some(&legacy), &web)
    }

    /// Remove a stale thumbnail (e.g. when thumbnails are turned off).
    pub fn clear_thumbnail(&self, index: usize) {
        let native = thumbnail_file_name(index);
        let legacy = legacy_thumbnail_file_name(index);
        let web = thumbnail_storage_key(&self.game_id, index);
        self.clear_thumbnail_at(&native, Some(&legacy), &web);
    }

    /// Store the quick-save thumbnail (same byte caps as manual slots).
    pub fn save_quick_thumbnail(&self, bytes: &[u8]) -> Result<(), StoreError> {
        let web = quick_thumbnail_storage_key(&self.game_id);
        self.save_thumbnail_at(quick_thumbnail_file_name(), &web, bytes)
    }

    pub fn load_quick_thumbnail(&self) -> Option<Vec<u8>> {
        let web = quick_thumbnail_storage_key(&self.game_id);
        self.load_thumbnail_at(quick_thumbnail_file_name(), None, &web)
    }

    pub fn clear_quick_thumbnail(&self) {
        let web = quick_thumbnail_storage_key(&self.game_id);
        self.clear_thumbnail_at(quick_thumbnail_file_name(), None, &web);
    }

    /// Store the auto-save thumbnail (same byte caps as manual slots).
    pub fn save_auto_thumbnail(&self, bytes: &[u8]) -> Result<(), StoreError> {
        let web = auto_thumbnail_storage_key(&self.game_id);
        self.save_thumbnail_at(auto_thumbnail_file_name(), &web, bytes)
    }

    pub fn load_auto_thumbnail(&self) -> Option<Vec<u8>> {
        let web = auto_thumbnail_storage_key(&self.game_id);
        self.load_thumbnail_at(auto_thumbnail_file_name(), None, &web)
    }

    pub fn clear_auto_thumbnail(&self) {
        let web = auto_thumbnail_storage_key(&self.game_id);
        self.clear_thumbnail_at(auto_thumbnail_file_name(), None, &web);
    }

    /// Persistent data; missing or corrupt data falls back to defaults.
    pub fn load_persistent(&self) -> Persistent {
        self.read(&self.persistent_location())
            .and_then(|text| Persistent::from_json(&text).ok())
            .unwrap_or_default()
    }

    /// Persist settings and seen lines.
    pub fn save_persistent(&self, persistent: &Persistent) -> Result<(), StoreError> {
        let json = persistent.to_json().map_err(|error| StoreError::Write {
            message: format!("cannot save settings: {error}"),
        })?;
        self.write(&self.persistent_location(), &json)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn slot_location(&self, index: usize) -> String {
        slot_file_name(index)
    }

    #[cfg(target_arch = "wasm32")]
    fn slot_location(&self, index: usize) -> String {
        slot_storage_key(&self.game_id, index)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn quick_location(&self) -> String {
        quick_file_name().to_string()
    }

    #[cfg(target_arch = "wasm32")]
    fn quick_location(&self) -> String {
        quick_storage_key(&self.game_id)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn auto_location(&self) -> String {
        auto_file_name().to_string()
    }

    #[cfg(target_arch = "wasm32")]
    fn auto_location(&self) -> String {
        auto_storage_key(&self.game_id)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn persistent_location(&self) -> String {
        "persistent.json".to_string()
    }

    #[cfg(target_arch = "wasm32")]
    fn persistent_location(&self) -> String {
        persistent_storage_key(&self.game_id)
    }

    /// Save a screenshot PNG under `<data dir>/screenshots/<file_name>`.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn save_screenshot(
        &self,
        file_name: &str,
        png: &[u8],
    ) -> Result<std::path::PathBuf, StoreError> {
        let dir = self.dir.join("screenshots");
        std::fs::create_dir_all(&dir).map_err(|error| StoreError::Write {
            message: format!("cannot create screenshots folder: {error}"),
        })?;
        let path = dir.join(file_name);
        std::fs::write(&path, png).map_err(|error| StoreError::Write {
            message: format!("cannot write screenshot: {error}"),
        })?;
        Ok(path)
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn read(&self, name: &str) -> Option<String> {
        if self.preview {
            return None;
        }
        std::fs::read_to_string(self.dir.join(name)).ok()
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn write(&self, name: &str, value: &str) -> Result<(), StoreError> {
        self.write_bytes(name, value.as_bytes())
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn write_bytes(&self, name: &str, bytes: &[u8]) -> Result<(), StoreError> {
        if self.preview {
            return Ok(());
        }
        std::fs::create_dir_all(&self.dir).map_err(|error| StoreError::Write {
            message: format!("cannot create save folder: {error}"),
        })?;
        std::fs::write(self.dir.join(name), bytes).map_err(|error| StoreError::Write {
            message: format!("cannot write save file: {error}"),
        })
    }

    #[cfg(target_arch = "wasm32")]
    fn read(&self, key: &str) -> Option<String> {
        if self.preview {
            return None;
        }
        web_storage::get(key)
    }

    #[cfg(target_arch = "wasm32")]
    fn write(&self, key: &str, value: &str) -> Result<(), StoreError> {
        if self.preview {
            return Ok(());
        }
        web_storage::set(key, value)
    }
}

/// Platform per-user data directory, computed without `dirs` (which pulls an
/// MPL dependency; see `decisions`).
#[cfg(not(target_arch = "wasm32"))]
fn native_base_dir() -> std::path::PathBuf {
    use std::path::PathBuf;

    let env = crate::screenshot::DataDirEnv {
        xdg_data_home: std::env::var_os("XDG_DATA_HOME").map(PathBuf::from),
        home: std::env::var_os("HOME").map(PathBuf::from),
        appdata: std::env::var_os("APPDATA").map(PathBuf::from),
        temp_dir: std::env::temp_dir(),
    };
    crate::screenshot::data_dir_for(crate::screenshot::current_platform(), &env)
}

/// Seconds since the Unix epoch, for save timestamps.
#[cfg(not(target_arch = "wasm32"))]
pub fn now_seconds() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    match SystemTime::now().duration_since(UNIX_EPOCH) {
        Ok(duration) => duration.as_secs() as i64,
        Err(_) => 0,
    }
}

#[cfg(target_arch = "wasm32")]
pub fn now_seconds() -> i64 {
    (web_storage::now_millis() / 1000.0) as i64
}

/// Format a Unix timestamp as `YYYY-MM-DD HH:MM` (UTC). The core has no clock;
/// the player formats the `i64` it stored.
pub fn format_timestamp(seconds: i64) -> String {
    let seconds = seconds.max(0);
    let days = seconds / 86_400;
    let rem = seconds % 86_400;
    let (year, month, day) = civil_from_days(days);
    let hour = rem / 3600;
    let minute = (rem % 3600) / 60;
    format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}")
}

/// Howard Hinnant's days-from-civil inverse: civil date from days since
/// 1970-01-01.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if month <= 2 { year + 1 } else { year };
    (year, month, day)
}

#[cfg(target_arch = "wasm32")]
mod web_storage {
    //! Binding to `web/vn_localstorage.js`. Keys/values cross as raw UTF-8
    //! pointers into wasm memory.

    use super::StoreError;

    extern "C" {
        fn vn_local_len(key_ptr: *const u8, key_len: u32) -> i32;
        fn vn_local_get(key_ptr: *const u8, key_len: u32, out_ptr: *mut u8, out_cap: u32) -> i32;
        fn vn_local_set(key_ptr: *const u8, key_len: u32, val_ptr: *const u8, val_len: u32) -> i32;
        fn vn_now_ms() -> f64;
    }

    pub fn get(key: &str) -> Option<String> {
        // Ask the JS side for the byte length first, then allocate exactly that
        // much and read it — no fixed 8 KB buffer.
        let len = unsafe { vn_local_len(key.as_ptr(), key.len() as u32) };
        if len < 0 {
            return None;
        }
        let mut buf = vec![0u8; len as usize];
        if buf.is_empty() {
            return Some(String::new());
        }
        let written = unsafe {
            vn_local_get(
                key.as_ptr(),
                key.len() as u32,
                buf.as_mut_ptr(),
                buf.len() as u32,
            )
        };
        if written < 0 {
            return None;
        }
        buf.truncate(written as usize);
        String::from_utf8(buf).ok()
    }

    pub fn set(key: &str, value: &str) -> Result<(), StoreError> {
        let status = unsafe {
            vn_local_set(
                key.as_ptr(),
                key.len() as u32,
                value.as_ptr(),
                value.len() as u32,
            )
        };
        if status == 0 {
            Ok(())
        } else {
            Err(StoreError::Write {
                message: "browser storage is full; delete an old save to continue".into(),
            })
        }
    }

    pub fn now_millis() -> f64 {
        unsafe { vn_now_ms() }
    }
}

/// Minimal standard base64 (no crate dependency); used for web thumbnails.
#[cfg(any(target_arch = "wasm32", test))]
fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(any(target_arch = "wasm32", test))]
fn base64_decode(text: &str) -> Option<Vec<u8>> {
    fn value(byte: u8) -> Option<u32> {
        Some(match byte {
            b'A'..=b'Z' => (byte - b'A') as u32,
            b'a'..=b'z' => (byte - b'a' + 26) as u32,
            b'0'..=b'9' => (byte - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        })
    }
    if !text.len().is_multiple_of(4) {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let bytes = text.as_bytes();
    let mut index = 0;
    while index + 3 < bytes.len() {
        let a = value(bytes[index])?;
        let b = value(bytes[index + 1])?;
        let c = if bytes[index + 2] == b'=' {
            0
        } else {
            value(bytes[index + 2])?
        };
        let d = if bytes[index + 3] == b'=' {
            0
        } else {
            value(bytes[index + 3])?
        };
        let n = (a << 18) | (b << 12) | (c << 6) | d;
        out.push((n >> 16) as u8);
        if bytes[index + 2] != b'=' {
            out.push((n >> 8) as u8);
        }
        if bytes[index + 3] != b'=' {
            out.push(n as u8);
        }
        index += 4;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::save::{SaveSlot, SAVE_FORMAT_VERSION};
    use vn_core::story::StoryState;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vn-store-{tag}-{}-{nanos}", std::process::id()))
    }

    fn slot(timestamp: i64, preview: &str) -> SaveSlot {
        SaveSlot {
            format_version: SAVE_FORMAT_VERSION,
            story_state: StoryState {
                scene: "s".into(),
                step: 0,
                step_id: None,
                variables: Default::default(),
                visual: Default::default(),
                backlog: Vec::new(),
                pending: None,
                pending_hotspots: None,
                examine: None,
                visited_hotspots: std::collections::BTreeSet::new(),
                finished: false,
                stuck: None,
            },
            scene_title: "Scene".into(),
            line_preview: Some(preview.into()),
            timestamp,
            thumbnail: None,
        }
    }

    #[test]
    fn game_id_is_safe_and_stable() {
        let id = game_id("The Rooftop!");
        assert!(id.starts_with("the_rooftop-"));
        assert!(!id.contains('!') && !id.contains('/') && !id.contains(' '));
        assert_eq!(id, game_id("The Rooftop!"));
        assert_ne!(game_id("A B"), game_id("a-b"));
        assert!(game_id("").starts_with("game-"));
    }

    #[test]
    fn slot_names_are_stable() {
        assert_eq!(slot_file_name(1), "slot_01.json");
        assert_eq!(slot_file_name(9), "slot_09.json");
        assert_eq!(slot_storage_key("g", 3), "vn:g:slot_03");
        assert_eq!(quick_file_name(), "quick.json");
        assert_eq!(quick_storage_key("g"), "vn:g:quick");
    }

    #[test]
    fn saves_round_trip_on_disk() {
        let dir = temp_dir("roundtrip");
        let store = Store::at(&dir, "g");
        assert!(store.load_slot(1).is_none());
        store.save_slot(1, &slot(100, "first")).unwrap();
        store.save_slot(2, &slot(200, "second")).unwrap();

        let loaded = store.load_slot(1).expect("slot 1 loads");
        assert_eq!(loaded.line_preview.as_deref(), Some("first"));
        let slots = store.list_slots();
        assert_eq!(slots.len(), 2);
        assert_eq!(store.latest_slot().unwrap().0, 2);

        // Thumbnails stay separate from the slot JSON: a plain/old save still
        // loads without one, and a saved thumbnail does not affect it.
        assert!(store.load_thumbnail(1).is_none());
        store.save_thumbnail(1, b"png").unwrap();
        assert!(store.load_slot(1).is_some());
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"png"[..]));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn quick_slot_round_trips_separately_from_numbered_slots() {
        let dir = temp_dir("quick");
        let store = Store::at(&dir, "g");
        assert!(store.load_quick().is_none());
        store.save_slot(1, &slot(100, "slot")).unwrap();
        store.save_quick(&slot(200, "quick")).unwrap();

        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick")
        );
        // The quick save stays out of the manual list, but is the newest save
        // for "Continue".
        assert_eq!(store.list_slots().len(), 1);
        assert_eq!(store.latest_slot().unwrap().0, usize::MAX);
        assert_eq!(
            store.latest_slot().unwrap().1.line_preview.as_deref(),
            Some("quick")
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn auto_and_page_slots_use_separate_keys_and_old_keys_stay_readable() {
        let dir = temp_dir("auto-pages");
        let store = Store::at(&dir, "g");
        store.save_slot(1, &slot(10, "legacy1")).unwrap();
        store.save_slot(9, &slot(90, "legacy9")).unwrap();
        store.save_quick(&slot(20, "quick")).unwrap();
        store.save_auto(&slot(30, "auto")).unwrap();
        assert_eq!(
            store.load_slot(1).unwrap().line_preview.as_deref(),
            Some("legacy1")
        );
        assert_eq!(
            store.load_slot(9).unwrap().line_preview.as_deref(),
            Some("legacy9")
        );
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick")
        );
        assert_eq!(
            store.load_auto().unwrap().line_preview.as_deref(),
            Some("auto")
        );
        assert_ne!(quick_file_name(), auto_file_name());
        assert_ne!(quick_storage_key("g"), auto_storage_key("g"));
        assert_eq!(manual_slot_index(1, 1, 9), Some(1));
        assert_eq!(manual_slot_index(1, 9, 9), Some(9));
        assert_eq!(manual_slot_index(2, 1, 9), Some(10));
        assert_eq!(manual_slot_index(7, 9, 9), None);
        store.save_slot_at(2, 1, 9, &slot(100, "page2")).unwrap();
        assert_eq!(
            store.load_slot_at(2, 1, 9).unwrap().line_preview.as_deref(),
            Some("page2")
        );
        // Slot 8 stays slot 8 when the theme grid changes 9 -> 6 per page:
        // page 1/index 8 becomes page 2/index 2, same file.
        store.save_slot_at(1, 8, 9, &slot(80, "slot8")).unwrap();
        assert!(dir.join(slot_file_name(8)).is_file());
        assert_eq!(slot_page_index(8, 6), Some((2, 2)));
        assert_eq!(manual_slot_index(2, 2, 6), Some(8));
        assert_eq!(
            store.load_slot_at(2, 2, 6).unwrap().line_preview.as_deref(),
            Some("slot8")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn quota_failure_keeps_the_slot_json_and_drops_the_thumbnail() {
        let dir = temp_dir("quota");
        let mut store = Store::at(&dir, "g");
        // An older thumbnail exists before the quota fills up.
        store.save_slot(1, &slot(10, "old")).unwrap();
        store.save_thumbnail(1, b"old-thumb").unwrap();
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"old-thumb"[..]));

        store.fail_thumbnail_writes = true;
        let outcome = store
            .save_slot_with_thumbnail(1, &slot(20, "new"), Some(b"new-thumb"))
            .unwrap();
        match outcome {
            SlotSaveOutcome::SavedWithoutThumbnail(error) => {
                assert!(error.to_string().contains("storage is full"));
            }
            SlotSaveOutcome::Saved => panic!("expected thumbnail write failure"),
        }
        // The slot JSON is kept, with the new content, and the thumbnail is gone.
        assert_eq!(
            store.load_slot(1).unwrap().line_preview.as_deref(),
            Some("new")
        );
        assert!(store.load_thumbnail(1).is_none());

        // Normal path stores both; None clears a stale thumbnail.
        store.fail_thumbnail_writes = false;
        assert_eq!(
            store
                .save_slot_with_thumbnail(1, &slot(30, "good"), Some(b"thumb"))
                .unwrap(),
            SlotSaveOutcome::Saved
        );
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"thumb"[..]));
        assert_eq!(
            store
                .save_slot_with_thumbnail(1, &slot(40, "plain"), None)
                .unwrap(),
            SlotSaveOutcome::Saved
        );
        assert!(store.load_thumbnail(1).is_none());
        assert_eq!(
            store.load_slot(1).unwrap().line_preview.as_deref(),
            Some("plain")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn auto_and_quick_thumbnails_round_trip_and_quota_keeps_slots() {
        let dir = temp_dir("aux-thumbs");
        let mut store = Store::at(&dir, "g");
        assert_eq!(
            store
                .save_auto_with_thumbnail(&slot(10, "auto"), Some(b"auto-thumb"))
                .unwrap(),
            SlotSaveOutcome::Saved
        );
        assert_eq!(
            store
                .save_quick_with_thumbnail(&slot(20, "quick"), Some(b"quick-thumb"))
                .unwrap(),
            SlotSaveOutcome::Saved
        );
        assert_eq!(
            store.load_auto_thumbnail().as_deref(),
            Some(&b"auto-thumb"[..])
        );
        assert_eq!(
            store.load_quick_thumbnail().as_deref(),
            Some(&b"quick-thumb"[..])
        );
        assert_ne!(auto_thumbnail_file_name(), quick_thumbnail_file_name());
        assert_ne!(auto_storage_key("g"), auto_thumbnail_storage_key("g"));

        // Quota failure keeps the auto/quick slot JSON and drops the thumbnail.
        store.fail_thumbnail_writes = true;
        let auto = store
            .save_auto_with_thumbnail(&slot(30, "auto2"), Some(b"new-auto"))
            .unwrap();
        assert!(matches!(auto, SlotSaveOutcome::SavedWithoutThumbnail(_)));
        assert_eq!(
            store.load_auto().unwrap().line_preview.as_deref(),
            Some("auto2")
        );
        assert!(store.load_auto_thumbnail().is_none());
        let quick = store
            .save_quick_with_thumbnail(&slot(40, "quick2"), Some(b"new-quick"))
            .unwrap();
        assert!(matches!(quick, SlotSaveOutcome::SavedWithoutThumbnail(_)));
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick2")
        );
        assert!(store.load_quick_thumbnail().is_none());

        // None clears a stale thumbnail.
        store.fail_thumbnail_writes = false;
        store
            .save_auto_with_thumbnail(&slot(50, "plain"), None)
            .unwrap();
        assert!(store.load_auto_thumbnail().is_none());
        assert_eq!(
            store.load_auto().unwrap().line_preview.as_deref(),
            Some("plain")
        );
        // Old A/Q slots written without any thumbnail still load.
        store.save_auto(&slot(60, "old-auto")).unwrap();
        store.save_quick(&slot(70, "old-quick")).unwrap();
        assert_eq!(
            store.load_auto().unwrap().line_preview.as_deref(),
            Some("old-auto")
        );
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("old-quick")
        );
        assert!(store.load_auto_thumbnail().is_none());
        assert!(store.load_quick_thumbnail().is_none());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn persistent_round_trips_settings_and_seen_lines() {
        let dir = temp_dir("persistent");
        let store = Store::at(&dir, "g");
        let mut persistent = store.load_persistent();
        assert_eq!(persistent.settings, vn_core::save::Settings::default());

        persistent.settings.text_speed = 123.0;
        persistent.settings.auto_advance = true;
        persistent.settings.master_volume = 0.7;
        persistent.settings.voice_volume = 0.6;
        persistent.settings.mute_all = true;
        persistent.settings.player_font = Some("reader".into());
        persistent.mark_seen(vn_core::story::LineKey::new("s", 2));
        persistent.achievements.insert("reached_door".into());
        store.save_persistent(&persistent).unwrap();

        let loaded = store.load_persistent();
        assert_eq!(loaded.settings.text_speed, 123.0);
        assert!(loaded.settings.auto_advance);
        assert_eq!(loaded.settings.master_volume, 0.7);
        assert_eq!(loaded.settings.voice_volume, 0.6);
        assert!(loaded.settings.mute_all);
        assert_eq!(loaded.settings.player_font.as_deref(), Some("reader"));
        assert!(loaded.is_seen(&vn_core::story::LineKey::new("s", 2)));
        assert!(loaded.achievements.contains("reached_door"));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn base64_round_trips() {
        for data in [&b""[..], b"a", b"ab", b"abc", &[0u8, 255, 128, 1, 2, 3]] {
            let encoded = base64_encode(data);
            assert_eq!(base64_decode(&encoded).as_deref(), Some(data));
        }
        assert!(base64_decode("!!!").is_none());
    }

    #[test]
    fn thumbnails_round_trip_on_disk() {
        let dir = temp_dir("thumbs");
        let store = Store::at(&dir, "g");
        assert!(store.load_thumbnail(1).is_none());
        store.save_thumbnail(1, b"PNGDATA").unwrap();
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"PNGDATA"[..]));
        store.clear_thumbnail(1);
        assert!(store.load_thumbnail(1).is_none());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn continue_sees_page_two_and_auto_and_legacy_png_thumbnail_loads() {
        let dir = temp_dir("continue-new");
        let store = Store::at(&dir, "g");
        store.save_slot(1, &slot(10, "old")).unwrap();
        store.save_slot_at(2, 1, 9, &slot(50, "page2")).unwrap();
        assert_eq!(store.latest_slot().unwrap().0, 10);
        assert_eq!(
            store.latest_slot().unwrap().1.line_preview.as_deref(),
            Some("page2")
        );
        store.save_auto(&slot(100, "auto")).unwrap();
        assert_eq!(store.latest_slot().unwrap().0, 0);
        assert_eq!(
            store.latest_slot().unwrap().1.line_preview.as_deref(),
            Some("auto")
        );
        // Legacy PNG thumbnail file is still readable; new saves use .jpg.
        #[cfg(not(target_arch = "wasm32"))]
        {
            std::fs::create_dir_all(&store.dir).unwrap();
            std::fs::write(store.dir.join(legacy_thumbnail_file_name(1)), b"legacy-png").unwrap();
        }
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"legacy-png"[..]));
        store.save_thumbnail(1, b"new-jpeg").unwrap();
        assert_eq!(store.load_thumbnail(1).as_deref(), Some(&b"new-jpeg"[..]));
        assert!(dir.join(thumbnail_file_name(1)).is_file());
        store.clear_thumbnail(1);
        assert!(!dir.join(thumbnail_file_name(1)).exists());
        assert!(!dir.join(legacy_thumbnail_file_name(1)).exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn formats_timestamps() {
        assert_eq!(format_timestamp(0), "1970-01-01 00:00");
        assert_eq!(format_timestamp(1_700_000_000), "2023-11-14 22:13");
    }
}

#[cfg(test)]
mod project_id_tests {
    use super::*;

    #[test]
    fn explicit_game_id_beats_the_title_and_survives_renames() {
        let before = project_game_id(Some("krysha_demo"), "Old Title");
        let after = project_game_id(Some("krysha_demo"), "New Title");
        assert_eq!(before, "krysha_demo");
        assert_eq!(before, after);
    }

    #[test]
    fn missing_game_id_keeps_the_title_fallback() {
        assert_eq!(project_game_id(None, "The Rooftop"), game_id("The Rooftop"));
        assert_eq!(
            project_game_id(Some(""), "The Rooftop"),
            game_id("The Rooftop")
        );
    }

    #[test]
    fn unsafe_or_invalid_game_ids_fall_back_to_the_title() {
        let fallback = game_id("The Rooftop");
        for bad in [
            "../x",
            "/abs",
            "C:\\temp",
            "Bad Id",
            "with-dash",
            "..",
            "con",
            "LPT1",
            "nul",
        ] {
            assert_eq!(
                project_game_id(Some(bad), "The Rooftop"),
                fallback,
                "`{bad}` must not become a save namespace"
            );
        }
    }

    #[test]
    fn preview_store_never_reads_or_writes_game_storage() {
        let store = Store::preview();
        assert_eq!(store.game_id(), "__preview__");
        let mut p = Persistent::default();
        p.settings.text_scale = 1.5;
        store.save_persistent(&p).unwrap();
        assert_eq!(store.load_persistent(), Persistent::default());
        assert!(store.load_quick().is_none());
        assert!(store.save_quick_thumbnail(&[1, 2, 3]).is_ok());
        assert!(store.load_quick_thumbnail().is_none());
        store.clear_quick_thumbnail();
        store.clear_thumbnail(1);
        store.clear_auto_thumbnail();
    }
}
