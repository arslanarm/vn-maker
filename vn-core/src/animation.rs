//! Animated image asset sidecars (`assets/images/<name>.anim.json`, v1).
//!
//! Core is I/O-free: callers decode frames and pass `(width, height)` pairs to
//! [`validate_animation_with_dims`]; the editor and exporter own decoding.

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::error::{FormatError, Result};
use crate::validate::{AssetIndex, Issue, IssueKind, Severity};

pub const ANIMATION_VERSION: u32 = 1;
pub const MAX_FRAMES: u32 = 512;
pub const WARN_FRAMES: u32 = 128;
pub const MAX_FRAME_DIM: u32 = 2048;
pub const MIN_DELAY_MS: u32 = 10;
pub const MAX_DELAY_MS: u32 = 10_000;
pub const MIN_FPS: u32 = 1;
pub const MAX_FPS: u32 = 60;
pub const DEFAULT_FPS: u32 = 12;
pub const MIN_SCALE: f64 = 0.25;
pub const MAX_SCALE: f64 = 1.0;

/// Sidecar texts and optional decoded frame dimensions supplied by the caller.
#[derive(Clone, Debug, Default)]
pub struct AnimationSources {
    pub texts: BTreeMap<String, String>,
    pub dims: BTreeMap<String, Vec<(u32, u32)>>,
}

pub fn is_animation_path(path: &str) -> bool {
    path.starts_with("assets/images/") && path.ends_with(".anim.json")
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationSidecar {
    pub animation_version: u32,
    pub source: AnimationSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fps: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delays_ms: Option<Vec<u32>>,
    #[serde(default)]
    pub mode: AnimationMode,
    #[serde(default)]
    pub loop_start: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest_frame: Option<u32>,
    #[serde(default = "default_scale")]
    pub scale: f64,
}

fn default_scale() -> f64 {
    1.0
}

impl Default for AnimationSidecar {
    fn default() -> Self {
        AnimationSidecar {
            animation_version: ANIMATION_VERSION,
            source: AnimationSource::File {
                path: String::new(),
            },
            fps: None,
            delays_ms: None,
            mode: AnimationMode::Once,
            loop_start: 0,
            rest_frame: None,
            scale: 1.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum AnimationSource {
    File {
        path: String,
    },
    Sequence {
        frames: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fps: Option<u32>,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnimationMode {
    Loop,
    #[default]
    Once,
    PingPong,
}

impl fmt::Display for AnimationMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            AnimationMode::Loop => "loop",
            AnimationMode::Once => "once",
            AnimationMode::PingPong => "ping_pong",
        })
    }
}

fn issue(
    kind: IssueKind,
    severity: Severity,
    path: &str,
    reason: &str,
    message: String,
    extra: &[(&str, &str)],
) -> Issue {
    let mut params = BTreeMap::new();
    params.insert("field".to_string(), path.to_string());
    params.insert("path".to_string(), path.to_string());
    params.insert("reason".to_string(), reason.to_string());
    for (key, value) in extra {
        params.insert((*key).to_string(), (*value).to_string());
    }
    Issue {
        severity,
        kind,
        scene: None,
        step: None,
        field: path.to_string(),
        message,
        params,
    }
}

/// Validate sidecar JSON and (optionally) decoded frame dimensions.
/// Returns structured issues instead of a single parse error.
pub fn validate_animation_with_dims(
    path: &str,
    text: &str,
    dims: Option<&[(u32, u32)]>,
) -> Vec<Issue> {
    let mut issues = Vec::new();
    let sidecar: AnimationSidecar = match serde_json::from_str(text) {
        Ok(sidecar) => sidecar,
        Err(error) => {
            issues.push(issue(
                IssueKind::AnimationInvalid,
                Severity::Error,
                path,
                "parse",
                format!("Animation sidecar `{path}` is invalid: {error}"),
                &[("detail", &error.to_string())],
            ));
            return issues;
        }
    };
    if !is_animation_path(path) {
        issues.push(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "path",
            format!("Animation sidecar path `{path}` must be assets/images/<name>.anim.json."),
            &[],
        ));
    }
    if sidecar.animation_version != ANIMATION_VERSION {
        issues.push(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "version",
            format!(
                "Animation sidecar `{path}` uses version {}; this build supports {ANIMATION_VERSION}.",
                sidecar.animation_version
            ),
            &[("actual", &sidecar.animation_version.to_string())],
        ));
    }
    if !(MIN_SCALE..=MAX_SCALE).contains(&sidecar.scale) || !sidecar.scale.is_finite() {
        issues.push(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "scale",
            format!(
                "Animation `{path}` scale {} must be between {MIN_SCALE} and {MAX_SCALE}.",
                sidecar.scale
            ),
            &[("actual", &sidecar.scale.to_string())],
        ));
    }
    let source_fps = match &sidecar.source {
        AnimationSource::File { path: source } => {
            if !is_animation_source_path(path, source) {
                issues.push(issue(
                    IssueKind::AnimationInvalid,
                    Severity::Error,
                    path,
                    "source_path",
                    format!("Animation `{path}` source `{source}` must be an asset next to the sidecar under assets/images/."),
                    &[("value", source)],
                ));
            }
            None
        }
        AnimationSource::Sequence { frames, fps } => {
            if frames.is_empty() {
                issues.push(issue(
                    IssueKind::AnimationFrames,
                    Severity::Error,
                    path,
                    "empty_frames",
                    format!("Animation `{path}` frame sequence is empty."),
                    &[],
                ));
            }
            for frame in frames {
                if !is_animation_source_path(path, frame) {
                    issues.push(issue(
                        IssueKind::AnimationInvalid,
                        Severity::Error,
                        path,
                        "source_path",
                        format!("Animation `{path}` frame `{frame}` must be under assets/images/."),
                        &[("value", frame)],
                    ));
                }
            }
            *fps
        }
    };
    let fps = sidecar.fps.or(source_fps).unwrap_or(DEFAULT_FPS);
    if !(MIN_FPS..=MAX_FPS).contains(&fps) {
        issues.push(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "fps",
            format!("Animation `{path}` fps {fps} must be between {MIN_FPS} and {MAX_FPS}."),
            &[("actual", &fps.to_string())],
        ));
    }
    if let Some(delays) = &sidecar.delays_ms {
        if delays.is_empty() {
            issues.push(issue(
                IssueKind::AnimationFrames,
                Severity::Error,
                path,
                "delays_empty",
                format!("Animation `{path}` delays_ms must not be empty."),
                &[],
            ));
        }
        for delay in delays {
            if !(MIN_DELAY_MS..=MAX_DELAY_MS).contains(delay) {
                issues.push(issue(
                    IssueKind::AnimationFrames,
                    Severity::Error,
                    path,
                    "delay_range",
                    format!("Animation `{path}` frame delay {delay} ms must be between {MIN_DELAY_MS} and {MAX_DELAY_MS}."),
                    &[("actual", &delay.to_string())],
                ));
            }
        }
    }
    if let Some(dims) = dims {
        validate_dims(path, &sidecar, dims, &mut issues);
    }
    issues
}

fn validate_dims(
    path: &str,
    sidecar: &AnimationSidecar,
    dims: &[(u32, u32)],
    issues: &mut Vec<Issue>,
) {
    let count = dims.len() as u32;
    if count == 0 || count > MAX_FRAMES {
        issues.push(issue(
            IssueKind::AnimationFrames,
            Severity::Error,
            path,
            "frame_count",
            format!(
                "Animation `{path}` has {count} frames; it must be between 1 and {MAX_FRAMES}."
            ),
            &[("actual", &count.to_string())],
        ));
    } else if count > WARN_FRAMES {
        issues.push(issue(
            IssueKind::AnimationFrames,
            Severity::Warning,
            path,
            "frame_count_warning",
            format!("Animation `{path}` has {count} frames (more than {WARN_FRAMES}); export may be slow and large."),
            &[("actual", &count.to_string())],
        ));
    }
    if let Some((w, h)) = dims.first().copied() {
        if dims.iter().any(|&(fw, fh)| (fw, fh) != (w, h)) {
            issues.push(issue(
                IssueKind::AnimationFrames,
                Severity::Error,
                path,
                "frame_size_mismatch",
                format!("Animation `{path}` frames have different dimensions; all frames must be the same size."),
                &[],
            ));
        }
        for &(fw, fh) in dims {
            let sw = (fw as f64 * sidecar.scale).floor() as u32;
            let sh = (fh as f64 * sidecar.scale).floor() as u32;
            if sw == 0 || sh == 0 || sw > MAX_FRAME_DIM || sh > MAX_FRAME_DIM {
                issues.push(issue(
                    IssueKind::AnimationFrames,
                    Severity::Error,
                    path,
                    "frame_size",
                    format!(
                        "Animation `{path}` frame {fw}×{fh} scaled by {} becomes {sw}×{sh}; it must be 1..={MAX_FRAME_DIM}.",
                        sidecar.scale
                    ),
                    &[("actual", &format!("{fw}x{fh}")), ("scaled", &format!("{sw}x{sh}"))],
                ));
                break;
            }
        }
    }
    if let Some(delays) = &sidecar.delays_ms {
        if delays.len() as u32 != count {
            issues.push(issue(
                IssueKind::AnimationFrames,
                Severity::Error,
                path,
                "delays_length",
                format!(
                    "Animation `{path}` has {} delays for {count} frames.",
                    delays.len()
                ),
                &[("actual", &delays.len().to_string())],
            ));
        }
    }
    if count > 0 {
        if sidecar.loop_start >= count {
            issues.push(issue(
                IssueKind::AnimationFrames,
                Severity::Error,
                path,
                "loop_start",
                format!(
                    "Animation `{path}` loop_start {} is outside 0..{}.",
                    sidecar.loop_start,
                    count - 1
                ),
                &[("actual", &sidecar.loop_start.to_string())],
            ));
        }
        if let Some(rest) = sidecar.rest_frame {
            if rest >= count {
                issues.push(issue(
                    IssueKind::AnimationFrames,
                    Severity::Error,
                    path,
                    "rest_frame",
                    format!(
                        "Animation `{path}` rest_frame {rest} is outside 0..{}.",
                        count - 1
                    ),
                    &[("actual", &rest.to_string())],
                ));
            }
        }
    }
}

/// Raw animated GIF info hint (emitted by import/export after decoding).
pub fn animated_gif_hint(path: &str, frames: u32) -> Issue {
    issue(
        IssueKind::AnimatedGifRaw,
        Severity::Warning,
        path,
        "raw_gif",
        format!("`{path}` is an animated GIF ({frames} frames) — import it as an animation asset."),
        &[("frames", &frames.to_string())],
    )
}

/// Check a talk/expression reference that must point at an animation sidecar.
pub fn check_animation_ref(assets: &AssetIndex, path: &str) -> Option<Issue> {
    if !is_animation_path(path) {
        return Some(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "not_animation",
            format!(
                "`{path}` is not an animation asset (expected assets/images/<name>.anim.json)."
            ),
            &[],
        ));
    }
    if !assets.contains(path) {
        return Some(issue(
            IssueKind::AnimationInvalid,
            Severity::Error,
            path,
            "missing_animation",
            format!("Animation asset `{path}` is missing."),
            &[],
        ));
    }
    None
}

/// Collision check: the logical sidecar must not share a stem with a static
/// image path in the same folder.
pub fn animation_collision(path: &str, own_sources: &[&str], assets: &AssetIndex) -> Option<Issue> {
    let stem = path.strip_suffix(".anim.json")?;
    for ext in ["png", "jpg", "jpeg", "webp", "gif"] {
        let candidate = format!("{stem}.{ext}");
        if own_sources.contains(&candidate.as_str()) {
            continue;
        }
        if assets.contains(&candidate) {
            return Some(issue(
                IssueKind::AnimationInvalid,
                Severity::Error,
                path,
                "collision",
                format!("Animation `{path}` collides with static image `{candidate}`."),
                &[("value", &candidate)],
            ));
        }
    }
    None
}

/// Read pixel dimensions from PNG/WebP bytes without decoding pixels.
pub fn image_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return Some((w, h));
    }
    if bytes.len() >= 16 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        match &bytes[12..16] {
            b"VP8X" if bytes.len() >= 30 => {
                let w = 1 + u32::from_le_bytes([bytes[24], bytes[25], bytes[26], 0]);
                let h = 1 + u32::from_le_bytes([bytes[27], bytes[28], bytes[29], 0]);
                return Some((w, h));
            }
            b"VP8L" if bytes.len() >= 25 => {
                let bits = u32::from_le_bytes([bytes[21], bytes[22], bytes[23], bytes[24]]);
                return Some(((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1));
            }
            b"VP8 " if bytes.len() >= 30 => {
                let w = u16::from_le_bytes([bytes[26], bytes[27]]) as u32 & 0x3FFF;
                let h = u16::from_le_bytes([bytes[28], bytes[29]]) as u32 & 0x3FFF;
                return Some((w, h));
            }
            _ => {}
        }
    }
    None
}

pub fn parse_sidecar(path: &str, text: &str) -> Result<AnimationSidecar> {
    let issues = validate_animation_with_dims(path, text, None);
    if let Some(first) = issues.iter().find(|i| i.severity == Severity::Error) {
        return Err(FormatError::Parse {
            path: path.to_string(),
            message: first.message.clone(),
        });
    }
    serde_json::from_str(text).map_err(|error| FormatError::Parse {
        path: path.to_string(),
        message: error.to_string(),
    })
}

fn is_animation_source_path(sidecar: &str, source: &str) -> bool {
    if !source.starts_with("assets/images/") || crate::bundle::validate_entry_path(source).is_err()
    {
        return false;
    }
    if let Some(stem) = sidecar.strip_suffix(".anim.json") {
        if source.starts_with(&format!("{stem}/")) {
            return true;
        }
    }
    match (
        std::path::Path::new(sidecar).parent(),
        std::path::Path::new(source).parent(),
    ) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issues(path: &str, json: &str, dims: Option<&[(u32, u32)]>) -> Vec<Issue> {
        validate_animation_with_dims(path, json, dims)
    }

    #[test]
    fn valid_file_and_sequence_have_no_issues() {
        let file = r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/hugo.webp"},"delays_ms":[80,120],"mode":"loop","loop_start":1,"rest_frame":1,"scale":0.5}"#;
        assert!(issues(
            "assets/images/hugo.anim.json",
            file,
            Some(&[(100, 100), (100, 100)])
        )
        .is_empty());
        let seq = r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/idle/1.png","assets/images/idle/2.png"],"fps":24},"mode":"ping_pong","loop_start":0}"#;
        let found = issues(
            "assets/images/idle.anim.json",
            seq,
            Some(&[(100, 100), (100, 100)]),
        );
        assert!(found.is_empty(), "{found:?}");
    }

    #[test]
    fn reports_structured_reasons_for_layout_rules() {
        let bad = r#"{"animation_version":2,"source":{"kind":"file","path":"assets/other.webp"},"fps":0,"delays_ms":[5],"scale":0.1}"#;
        let found = issues(
            "assets/images/a.anim.json",
            bad,
            Some(&[(16, 16), (32, 16)]),
        );
        let reasons: Vec<&str> = found
            .iter()
            .filter_map(|i| i.params.get("reason").map(String::as_str))
            .collect();
        for reason in ["version", "scale", "source_path", "fps", "delay_range"] {
            assert!(reasons.contains(&reason), "{reason}: {reasons:?}");
        }
        assert!(found.iter().all(|i| i.params.contains_key("path")));

        let dims = issues(
            "assets/images/a.anim.json",
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"delays_ms":[60]}"#,
            Some(&[(3000, 10), (3000, 10)]),
        );
        assert!(dims
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("frame_size")));
    }

    #[test]
    fn frame_count_warns_above_128_and_errors_above_512() {
        let json = r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"scale":0.25}"#;
        let warn: Vec<(u32, u32)> = vec![(4, 4); 129];
        let found = issues("assets/images/a.anim.json", json, Some(&warn));
        assert!(found.iter().any(|i| i.severity == Severity::Warning
            && i.params.get("reason").map(String::as_str) == Some("frame_count_warning")));
        let err: Vec<(u32, u32)> = vec![(4, 4); 513];
        let found = issues("assets/images/a.anim.json", json, Some(&err));
        assert!(found.iter().any(|i| i.kind == IssueKind::AnimationFrames
            && i.severity == Severity::Error
            && i.params.get("reason").map(String::as_str) == Some("frame_count")));
    }

    #[test]
    fn collision_and_talk_ref_helpers() {
        let assets = AssetIndex::from_paths(["assets/images/a.png", "assets/images/a.anim.json"]);
        let collision = animation_collision("assets/images/a.anim.json", &[], &assets).unwrap();
        assert!(animation_collision(
            "assets/images/a.anim.json",
            &["assets/images/a.png"],
            &assets
        )
        .is_none());
        assert_eq!(
            collision.params.get("reason").map(String::as_str),
            Some("collision")
        );
        assert!(check_animation_ref(&assets, "assets/images/missing.anim.json").is_some());
        assert!(check_animation_ref(&assets, "assets/images/a.anim.json").is_none());
        assert!(check_animation_ref(&assets, "assets/images/a.png").is_some());
    }

    #[test]
    fn ping_pong_with_loop_start_outside_range_is_an_error() {
        let json = r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/a.webp"},"mode":"ping_pong","loop_start":3}"#;
        let found = issues(
            "assets/images/a.anim.json",
            json,
            Some(&[(10, 10), (10, 10), (10, 10)]),
        );
        assert!(found.iter().any(|i| i.kind == IssueKind::AnimationFrames
            && i.params.get("reason").map(String::as_str) == Some("loop_start")));
    }

    #[test]
    fn raw_gif_hint_has_struct_params() {
        let hint = animated_gif_hint("assets/images/raw.gif", 12);
        assert_eq!(hint.kind, IssueKind::AnimatedGifRaw);
        assert_eq!(
            hint.params.get("path").map(String::as_str),
            Some("assets/images/raw.gif")
        );
        assert_eq!(hint.params.get("frames").map(String::as_str), Some("12"));
    }
}

#[cfg(test)]
mod size_tests {
    use super::image_size;

    #[test]
    fn reads_png_and_webp_headers() {
        let mut png = vec![0u8; 24];
        png[..8].copy_from_slice(b"\x89PNG\r\n\x1a\n");
        png[16..20].copy_from_slice(&640u32.to_be_bytes());
        png[20..24].copy_from_slice(&480u32.to_be_bytes());
        assert_eq!(image_size(&png), Some((640, 480)));

        let mut vp8x = vec![0u8; 30];
        vp8x[..4].copy_from_slice(b"RIFF");
        vp8x[8..12].copy_from_slice(b"WEBP");
        vp8x[12..16].copy_from_slice(b"VP8X");
        vp8x[24..27].copy_from_slice(&[0x7f, 0x02, 0x00]); // 640 - 1
        vp8x[27..30].copy_from_slice(&[0xdf, 0x01, 0x00]); // 480 - 1
        assert_eq!(image_size(&vp8x), Some((640, 480)));

        let mut vp8l = vec![0u8; 25];
        vp8l[..4].copy_from_slice(b"RIFF");
        vp8l[8..12].copy_from_slice(b"WEBP");
        vp8l[12..16].copy_from_slice(b"VP8L");
        let bits = (639u32) | (479u32 << 14);
        vp8l[21..25].copy_from_slice(&bits.to_le_bytes());
        assert_eq!(image_size(&vp8l), Some((640, 480)));
        assert_eq!(image_size(b"nope"), None);
    }
}
