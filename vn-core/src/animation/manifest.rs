//! Bundle animation manifest (`animations.json`, v1).
//!
//! I/O-free types shared by the exporter (writer) and the player (loader).
//! Atlas images live under `assets/animations/`; frames reference a rectangle
//! in the entry's atlas page. The player insets UVs by half a texel.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::animation::AnimationMode;

pub const ANIMATIONS_VERSION: u32 = 1;
pub const ANIMATIONS_FILE: &str = "animations.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AnimationsManifest {
    pub animations_version: u32,
    pub animations: BTreeMap<String, AnimationEntry>,
}

impl Default for AnimationsManifest {
    fn default() -> Self {
        AnimationsManifest {
            animations_version: ANIMATIONS_VERSION,
            animations: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationEntry {
    /// Bundle-relative PNG path (`assets/animations/atlas_N.png`).
    pub atlas: String,
    pub frames: Vec<AnimationFrame>,
    /// Original (unscaled) frame dimensions `[w, h]`; rects stretch to this.
    pub logical_size: [u32; 2],
    pub mode: AnimationMode,
    #[serde(default)]
    pub loop_start: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest_frame: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnimationFrame {
    /// Frame rectangle inside the atlas page (without the 2 px extrude border).
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub delay_ms: u32,
}

impl AnimationsManifest {
    pub fn is_empty(&self) -> bool {
        self.animations.is_empty()
    }
}
