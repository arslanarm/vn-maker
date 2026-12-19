//! Per-asset credits (format v10, `spec/asset-credits`): which files still
//! need a credit, and the generated `licenses/CREDITS.md` text.
//!
//! I/O-free like the rest of the core: callers pass the project, the asset
//! paths ([`crate::AssetIndex`]) and the hand-written credits text.

use crate::model::{AssetCredit, Licence, Project};
use crate::theme::Theme;

/// Licences in the order the generated file lists them (and the editor shows them).
pub const LICENCES: [Licence; 6] = [
    Licence::Cc0,
    Licence::CcBy,
    Licence::CcBySa,
    Licence::Ofl,
    Licence::Own,
    Licence::Other,
];

impl Licence {
    /// The heading used in the generated credits file.
    pub fn label(self) -> &'static str {
        match self {
            Licence::Cc0 => "CC0",
            Licence::CcBy => "CC BY 4.0",
            Licence::CcBySa => "CC BY-SA 4.0",
            Licence::Ofl => "SIL OFL 1.1",
            Licence::Own => "Own work",
            Licence::Other => "Other",
        }
    }

    /// The licence deed an attribution line links to.
    pub fn url(self) -> Option<&'static str> {
        match self {
            Licence::CcBy => Some("https://creativecommons.org/licenses/by/4.0/"),
            Licence::CcBySa => Some("https://creativecommons.org/licenses/by-sa/4.0/"),
            _ => None,
        }
    }

    /// CC BY and CC BY-SA need the author's name.
    pub fn needs_author(self) -> bool {
        matches!(self, Licence::CcBy | Licence::CcBySa)
    }
}

/// A licence text file (`.txt`/`.md` under `assets/`, as the editor's Library
/// classifies them). It needs no credit entry of its own.
pub fn is_licence_text(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    path.starts_with("assets/") && (lower.ends_with(".txt") || lower.ends_with(".md"))
}

/// Files a theme's own font settings already credit: every custom font face
/// that names its licence file, plus those licence files (`fonts.*.license`,
/// `fonts.player_choices[].license`).
pub fn theme_credited_paths(theme: &Theme) -> Vec<String> {
    let mut out = Vec::new();
    let mut face = |path: &str, licence: &str| {
        if !path.trim().is_empty() && !licence.trim().is_empty() {
            out.push(path.to_string());
            out.push(licence.to_string());
        }
    };
    for spec in [&theme.fonts.dialogue, &theme.fonts.name, &theme.fonts.ui]
        .into_iter()
        .flatten()
    {
        face(&spec.path, &spec.license);
        for extra in [&spec.bold, &spec.italic, &spec.bold_italic]
            .into_iter()
            .flatten()
        {
            face(&extra.path, &extra.license);
        }
    }
    for choice in &theme.fonts.player_choices {
        if let (Some(path), Some(licence)) = (&choice.path, &choice.license) {
            face(path, licence);
        }
        for extra in [&choice.bold, &choice.italic, &choice.bold_italic]
            .into_iter()
            .flatten()
        {
            face(&extra.path, &extra.license);
        }
    }
    out.sort();
    out.dedup();
    out
}

/// The files an animation sidecar (`.anim.json` text) is made of: its
/// `source.path` or `source.frames`. Read loosely, like the editor's Library,
/// so a broken sidecar simply owns nothing.
pub fn animation_parts(sidecar: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(sidecar) else {
        return Vec::new();
    };
    let Some(source) = value.get("source") else {
        return Vec::new();
    };
    let mut out: Vec<String> = source
        .get("path")
        .and_then(|path| path.as_str())
        .map(str::to_string)
        .into_iter()
        .collect();
    if let Some(frames) = source.get("frames").and_then(|frames| frames.as_array()) {
        out.extend(
            frames
                .iter()
                .filter_map(|frame| frame.as_str())
                .map(str::to_string),
        );
    }
    out
}

/// Tells `index` what is credited without an `assets` entry of its own: the
/// theme's fonts with licence files, and the parts of each animation (they
/// share the animation's entry). `animations` maps `.anim.json` paths to
/// their text.
pub fn add_credit_context<'a>(
    index: &mut crate::AssetIndex,
    theme: Option<&Theme>,
    animations: impl IntoIterator<Item = (&'a String, &'a String)>,
) {
    if let Some(theme) = theme {
        index.credit(theme_credited_paths(theme));
    }
    for (owner, text) in animations {
        for part in animation_parts(text) {
            index.set_owner(part, owner.clone());
        }
    }
}

/// The name Library shows for an asset, as the editor's `assetDisplayName`:
/// the file name without folder and extension, runs of `_`/`-` read as one
/// space (`assets/images/bg_roof.png` → `bg roof`). A name that would be empty
/// keeps the file name (`.hidden`).
pub fn asset_display_name(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    let mut base = file;
    if base.len() >= 10 && base[base.len() - 10..].eq_ignore_ascii_case(".anim.json") {
        base = &base[..base.len() - 10];
    }
    if let Some(dot) = base.rfind('.') {
        if dot + 1 < base.len() {
            base = &base[..dot];
        }
    }
    let mut out = String::with_capacity(base.len());
    let mut gap = false;
    for ch in base.chars() {
        if ch == '_' || ch == '-' {
            gap = true;
            continue;
        }
        if gap {
            out.push(' ');
            gap = false;
        }
        out.push(ch);
    }
    if gap {
        out.push(' ');
    }
    let out = out.trim();
    if out.is_empty() {
        file.to_string()
    } else {
        out.to_string()
    }
}

/// Free text made safe for one Markdown list line: line breaks and other
/// control characters collapse to one space, and a leading `#`, `-`, `>` or
/// `*` is escaped.
pub fn markdown_line_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut space = false;
    for ch in value.chars() {
        if ch.is_control() || ch.is_whitespace() {
            space = true;
            continue;
        }
        if space && !out.is_empty() {
            out.push(' ');
        }
        space = false;
        out.push(ch);
    }
    if out.starts_with(['#', '-', '>', '*']) {
        out.insert(0, '\\');
    }
    out
}

fn text(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(markdown_line_text)
        .filter(|text| !text.is_empty())
}

fn credit_line(path: &str, credit: &AssetCredit) -> String {
    let mut parts = vec![path.to_string()];
    parts.extend(text(&credit.author));
    parts.extend(text(&credit.source));
    if credit.licence == Some(Licence::Other) {
        parts.extend(text(&credit.licence_text));
    }
    if let Some(url) = credit.licence.and_then(Licence::url) {
        parts.push(url.to_string());
    }
    format!("- {}", parts.join(" — "))
}

/// One licence group of asset credits: entries sorted by path.
#[derive(Clone, Debug, PartialEq)]
pub struct CreditGroup<'a> {
    /// `None` collects entries with data but no licence yet.
    pub licence: Option<Licence>,
    pub entries: Vec<(&'a str, &'a AssetCredit)>,
}

impl CreditGroup<'_> {
    /// The group heading: the licence label, or "Licence not set".
    pub fn label(&self) -> &'static str {
        self.licence.map_or("Licence not set", Licence::label)
    }
}

/// Asset credits grouped as every credits list shows them: [`LICENCES`]
/// order without the artist's own work, then entries with no licence.
/// Empty entries and groups are left out. The generated credits file and
/// the in-game credits page are both built from this.
pub fn asset_credit_groups(project: &Project) -> Vec<CreditGroup<'_>> {
    let entries: Vec<(&str, &AssetCredit)> = project
        .meta
        .assets
        .iter()
        .filter(|(_, credit)| !credit.is_empty())
        .map(|(path, credit)| (path.as_str(), credit))
        .collect();
    LICENCES
        .into_iter()
        .filter(|licence| *licence != Licence::Own)
        .map(Some)
        .chain([None])
        .filter_map(|licence| {
            let entries: Vec<_> = entries
                .iter()
                .copied()
                .filter(|(_, credit)| credit.licence == licence)
                .collect();
            (!entries.is_empty()).then_some(CreditGroup { licence, entries })
        })
        .collect()
}

/// The generated `licenses/CREDITS.md`, or `None` when no asset entry has any
/// data (export then copies the hand-written file as before, byte for byte).
///
/// Assets are grouped by [`asset_credit_groups`]; the hand-written credits
/// text follows verbatim as "Other notes".
pub fn credits_markdown(project: &Project, hand_written: Option<&str>) -> Option<String> {
    if project.meta.assets.values().all(AssetCredit::is_empty) {
        return None;
    }
    let mut out = String::from("# Credits\n");
    let groups = asset_credit_groups(project);
    if !groups.is_empty() {
        out.push_str("\n## Assets\n");
        for group in &groups {
            out.push_str(&format!("\n### {}\n", group.label()));
            for (path, credit) in &group.entries {
                out.push_str(&credit_line(path, credit));
                out.push('\n');
            }
        }
    }
    if let Some(notes) = hand_written.filter(|notes| !notes.trim().is_empty()) {
        out.push_str("\n## Other notes\n\n");
        out.push_str(notes);
        if !notes.ends_with('\n') {
            out.push('\n');
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_name_is_the_library_name() {
        // Same table as `assetDisplayName` in vn-editor/ui/src/screens/LibraryScreen.test.ts.
        for (path, name) in DISPLAY_NAMES {
            assert_eq!(asset_display_name(path), *name, "{path}");
        }
    }

    pub(crate) const DISPLAY_NAMES: &[(&str, &str)] = &[
        ("assets/images/bg_roof.png", "bg roof"),
        ("assets/images/run.anim.json", "run"),
        ("assets/images/Walk.ANIM.JSON", "Walk"),
        ("assets/audio/door--open_01.ogg", "door open 01"),
        ("assets/images/_edge_.png", "edge"),
        ("assets/audio/.hidden", ".hidden"),
        ("assets/images/___.png", "___.png"),
        ("assets/x", "x"),
        ("assets/images/a.b.png", "a.b"),
    ];

    #[test]
    fn line_text_collapses_breaks_and_escapes_a_leading_mark() {
        assert_eq!(markdown_line_text("Jane\n# Hacked"), "Jane # Hacked");
        assert_eq!(
            markdown_line_text("  # Title\r\n\tline  "),
            "\\# Title line"
        );
        assert_eq!(markdown_line_text("- item"), "\\- item");
        assert_eq!(markdown_line_text("> quote"), "\\> quote");
        assert_eq!(markdown_line_text("*bold*"), "\\*bold*");
        assert_eq!(markdown_line_text("a\u{0}b"), "a b");
        assert_eq!(markdown_line_text(" \n "), "");
    }

    #[test]
    fn licence_text_files_are_under_assets_only() {
        assert!(is_licence_text("assets/fonts/OFL.txt"));
        assert!(is_licence_text("assets/fonts/NOTICE.MD"));
        assert!(!is_licence_text("CREDITS.md"));
        assert!(!is_licence_text("assets/images/bg.png"));
    }
}
