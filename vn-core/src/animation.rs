//! Animated image asset sidecars (`assets/images/<name>.anim.json`, v1).
//!
//! Core is I/O-free: callers decode frames and pass the frame count here for
//! timing/index checks; the editor and exporter own decoding.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::error::{FormatError, Result};

pub const ANIMATION_VERSION: u32 = 1;
pub const MAX_FRAMES: u32 = 512;
pub const WARN_FRAMES: u32 = 128;
pub const MIN_DELAY_MS: u32 = 10;
pub const MAX_DELAY_MS: u32 = 10_000;
pub const MIN_FPS: u32 = 1;
pub const MAX_FPS: u32 = 60;
pub const DEFAULT_FPS: u32 = 12;
pub const MIN_SCALE: f64 = 0.25;
pub const MAX_SCALE: f64 = 1.0;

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

/// Structural validation that does not need decoded frames.
pub fn validate_sidecar(path: &str, sidecar: &AnimationSidecar) -> Result<()> {
    let error = |message: String| FormatError::Parse {
        path: path.to_string(),
        message,
    };
    if !path.starts_with("assets/images/") || !path.ends_with(".anim.json") {
        return Err(error(
            "animation sidecar path must be assets/images/<name>.anim.json".into(),
        ));
    }
    if sidecar.animation_version != ANIMATION_VERSION {
        return Err(FormatError::UnsupportedVersion {
            found: sidecar.animation_version,
            supported: ANIMATION_VERSION,
        });
    }
    if !(MIN_SCALE..=MAX_SCALE).contains(&sidecar.scale) || !sidecar.scale.is_finite() {
        return Err(error(format!(
            "scale must be between {MIN_SCALE} and {MAX_SCALE}"
        )));
    }
    let source_fps = match &sidecar.source {
        AnimationSource::File { path } => {
            if !is_safe_asset_path(path) {
                return Err(error(format!("invalid animation source path `{path}`")));
            }
            None
        }
        AnimationSource::Sequence { frames, fps } => {
            if frames.is_empty() {
                return Err(error("frame sequence is empty".into()));
            }
            for frame in frames {
                if !is_safe_asset_path(frame) {
                    return Err(error(format!("invalid frame path `{frame}`")));
                }
            }
            *fps
        }
    };
    let fps = sidecar.fps.or(source_fps).unwrap_or(DEFAULT_FPS);
    if !(MIN_FPS..=MAX_FPS).contains(&fps) {
        return Err(error(format!(
            "fps must be between {MIN_FPS} and {MAX_FPS}"
        )));
    }
    if let Some(delays) = &sidecar.delays_ms {
        if delays.is_empty() {
            return Err(error("delays_ms must not be empty".into()));
        }
        for delay in delays {
            if !(MIN_DELAY_MS..=MAX_DELAY_MS).contains(delay) {
                return Err(error(format!(
                    "frame delay {delay} ms must be between {MIN_DELAY_MS} and {MAX_DELAY_MS}"
                )));
            }
        }
    }
    Ok(())
}

/// Additional validation once frame count is known (after decoding/import).
pub fn validate_frame_count(
    path: &str,
    sidecar: &AnimationSidecar,
    frame_count: u32,
) -> Result<()> {
    let error = |message: String| FormatError::Parse {
        path: path.to_string(),
        message,
    };
    if frame_count == 0 || frame_count > MAX_FRAMES {
        return Err(error(format!(
            "frame count {frame_count} must be between 1 and {MAX_FRAMES}"
        )));
    }
    if let Some(delays) = &sidecar.delays_ms {
        if delays.len() as u32 != frame_count {
            return Err(error(format!(
                "delays_ms has {} entries but the animation has {frame_count} frames",
                delays.len()
            )));
        }
    }
    if sidecar.loop_start >= frame_count {
        return Err(error(format!(
            "loop_start {} is outside 0..{}",
            sidecar.loop_start,
            frame_count - 1
        )));
    }
    if let Some(rest) = sidecar.rest_frame {
        if rest >= frame_count {
            return Err(error(format!(
                "rest_frame {rest} is outside 0..{}",
                frame_count - 1
            )));
        }
    }
    Ok(())
}

pub fn parse_sidecar(path: &str, text: &str) -> Result<AnimationSidecar> {
    let sidecar: AnimationSidecar =
        serde_json::from_str(text).map_err(|error| FormatError::Parse {
            path: path.to_string(),
            message: error.to_string(),
        })?;
    validate_sidecar(path, &sidecar)?;
    Ok(sidecar)
}

fn is_safe_asset_path(path: &str) -> bool {
    path.starts_with("assets/") && crate::bundle::validate_entry_path(path).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_file_and_sequence_sidecars_and_defaults_once() {
        let file = parse_sidecar(
            "assets/images/hugo.anim.json",
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/hugo.webp"},"delays_ms":[80,120],"mode":"loop","loop_start":1,"rest_frame":1,"scale":0.5}"#,
        )
        .unwrap();
        assert_eq!(file.mode, AnimationMode::Loop);
        assert_eq!(file.scale, 0.5);
        let sequence = parse_sidecar(
            "assets/images/idle.anim.json",
            r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/idle/1.png","assets/images/idle/2.png"],"fps":24}}"#,
        )
        .unwrap();
        assert_eq!(sequence.mode, AnimationMode::Once);
        assert_eq!(sequence.fps, None);
    }

    #[test]
    fn rejects_bad_versions_ranges_paths_and_unknown_fields() {
        for bad in [
            r#"{"animation_version":2,"source":{"kind":"file","path":"assets/a.webp"}}"#,
            r#"{"animation_version":1,"source":{"kind":"file","path":"../a.webp"}}"#,
            r#"{"animation_version":1,"source":{"kind":"sequence","frames":[]}}"#,
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"},"fps":0}"#,
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"},"delays_ms":[5]}"#,
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"},"scale":0.1}"#,
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"},"extra":1}"#,
        ] {
            assert!(
                parse_sidecar("assets/images/a.anim.json", bad).is_err(),
                "{bad}"
            );
        }
        assert!(parse_sidecar(
            "assets/a.json",
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"}}"#
        )
        .is_err());
    }

    #[test]
    fn frame_count_checks_delays_and_indices() {
        let sidecar = parse_sidecar(
            "assets/images/a.anim.json",
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/a.webp"},"delays_ms":[80,80],"loop_start":1,"rest_frame":1}"#,
        )
        .unwrap();
        assert!(validate_frame_count("assets/images/a.anim.json", &sidecar, 2).is_ok());
        assert!(validate_frame_count("assets/images/a.anim.json", &sidecar, 3).is_err());
        assert!(validate_frame_count("assets/images/a.anim.json", &sidecar, 1).is_err());
        assert!(validate_frame_count("assets/images/a.anim.json", &sidecar, 513).is_err());
    }
}
