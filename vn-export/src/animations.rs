//! Decode animation sources and pack atlas pages + `animations.json`.
//!
//! Only the exporter depends on animated-format decoders (`image` GIF/PNG/
//! WebP); the player loads static atlas PNG pages from the manifest.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Cursor;

use image::codecs::gif::GifDecoder;
use image::codecs::png::PngDecoder;
use image::codecs::webp::WebPDecoder;
use image::{AnimationDecoder, RgbaImage};
use vn_core::animation::manifest::{AnimationEntry, AnimationFrame, AnimationsManifest};
use vn_core::animation::{
    self, AnimationSidecar, AnimationSource, MAX_FRAMES, MAX_FRAME_DIM, MIN_DELAY_MS,
};
use vn_core::issues::FixTarget;
use vn_core::validate::{Issue, IssueKind, Severity};
use vn_core::Project;

pub const ATLAS_MAX: u32 = 4096;
pub const EXTRUDE: u32 = 2;
pub const BUDGET_WARN_PX: u64 = 8_000_000;
pub const BUDGET_ERROR_PX: u64 = 24_000_000;

#[derive(Clone, Debug, Default)]
pub struct AnimationReport {
    pub animations: usize,
    pub frames: usize,
    pub pages: usize,
    pub bytes: usize,
    pub scenes: Vec<SceneBudget>,
}

#[derive(Clone, Debug)]
pub struct SceneBudget {
    pub scene: String,
    pub pixels: u64,
}

pub(crate) struct Packed {
    pub report: AnimationReport,
    pub issues: Vec<Issue>,
}

struct Decoded {
    frames: Vec<RgbaImage>,
    delays_ms: Vec<u32>,
    logical_size: [u32; 2],
}

fn decode_animation(
    _path: &str,
    sidecar: &AnimationSidecar,
    _sidecar_text: &str,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<Decoded, String> {
    let (raw_frames, embedded_delays, logical_size) = match &sidecar.source {
        AnimationSource::File { path: source } => {
            let bytes = files
                .get(source)
                .ok_or_else(|| format!("source `{source}` is missing from the project"))?;
            decode_file(source, bytes)?
        }
        AnimationSource::Sequence { frames, fps } => {
            let mut images = Vec::new();
            for frame in frames {
                let bytes = files
                    .get(frame)
                    .ok_or_else(|| format!("frame `{frame}` is missing from the project"))?;
                let image = image::load_from_memory(bytes)
                    .map_err(|error| format!("frame `{frame}` could not be read as PNG/WebP: {error}; use a frame sequence with readable PNG/WebP frames"))?
                    .to_rgba8();
                images.push(image);
            }
            let first = images
                .first()
                .ok_or_else(|| "frame sequence is empty".to_string())?;
            let size = [first.width(), first.height()];
            let fps = sidecar
                .fps
                .or(*fps)
                .unwrap_or(animation::DEFAULT_FPS)
                .max(1);
            let delay = ((1000.0 / fps as f64).round() as u32).max(1);
            let delays = vec![delay; images.len()];
            (images, delays, size)
        }
    };
    if raw_frames.is_empty() {
        return Err("animation decoded zero frames".into());
    }
    if raw_frames.len() > MAX_FRAMES as usize {
        // Let core validation report the detailed frame_count error, but keep
        // decoding bounded to avoid packing huge inputs.
        return Err(format!(
            "animation has {} frames; the maximum is {MAX_FRAMES}",
            raw_frames.len()
        ));
    }
    let dims: Vec<(u32, u32)> = raw_frames
        .iter()
        .map(|frame| (frame.width(), frame.height()))
        .collect();
    if let Some((w, h)) = dims.first().copied() {
        if let Some((bw, bh)) = dims.iter().find(|&&(fw, fh)| (fw, fh) != (w, h)).copied() {
            return Err(format!(
                "frames have different dimensions ({w}x{h} and {bw}x{bh}); all frames must be the same size"
            ));
        }
    }
    let mut delays: Vec<u32> = if let Some(override_delays) = &sidecar.delays_ms {
        override_delays.clone()
    } else if matches!(sidecar.source, AnimationSource::File { .. }) {
        embedded_delays
            .into_iter()
            .map(|delay| {
                if delay == 0 {
                    100
                } else {
                    delay.clamp(MIN_DELAY_MS, animation::MAX_DELAY_MS)
                }
            })
            .collect()
    } else {
        embedded_delays
    };
    if delays.len() != raw_frames.len() {
        // Core validation reports delays_length; still avoid panicking during
        // packing by truncating/padding only for the error path.
        delays.resize(raw_frames.len(), 83);
    }
    // Apply downscale.
    let (w, h) = (logical_size[0], logical_size[1]);
    let sw = ((w as f64 * sidecar.scale).floor() as u32).max(1);
    let sh = ((h as f64 * sidecar.scale).floor() as u32).max(1);
    if sw > MAX_FRAME_DIM || sh > MAX_FRAME_DIM {
        return Err(format!(
            "scaled frame size {sw}x{sh} exceeds {MAX_FRAME_DIM}x{MAX_FRAME_DIM}; use a smaller scale or source dimensions"
        ));
    }
    let frames: Vec<RgbaImage> = raw_frames
        .into_iter()
        .map(|frame| {
            if (sw, sh) == (frame.width(), frame.height()) {
                frame
            } else {
                image::imageops::resize(&frame, sw, sh, image::imageops::FilterType::Lanczos3)
            }
        })
        .collect();
    Ok(Decoded {
        frames,
        delays_ms: delays,
        logical_size,
    })
}

/// Decode one frame of an animated source and encode it as PNG for previews.
pub fn animation_frame_png(
    source: &str,
    bytes: &[u8],
    frame_index: u32,
) -> Result<Vec<u8>, String> {
    let (frames, _delays, _size) = decode_file(source, bytes)?;
    let frame = frames
        .get(frame_index as usize)
        .or_else(|| frames.first())
        .ok_or_else(|| format!("animation `{source}` has no frames"))?;
    let mut out = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(frame.clone())
        .write_to(&mut out, image::ImageOutputFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

/// Decode an animated source enough for editor import: frame count + logical
/// dimensions (and embedded delays length). Reuses the exporter decoders.
pub fn animation_info(source: &str, bytes: &[u8]) -> Result<(u32, u32, u32), String> {
    let (frames, _delays, size) = decode_file(source, bytes)?;
    Ok((size[0], size[1], frames.len() as u32))
}

type DecodedFile = (Vec<RgbaImage>, Vec<u32>, [u32; 2]);

fn decode_file(source: &str, bytes: &[u8]) -> Result<DecodedFile, String> {
    fn decode_error(source: &str, kind: &str, error: impl std::fmt::Display) -> String {
        format!(
            "cannot decode animated {kind} `{source}`: {error}. Use GIF, APNG, animated WebP or a PNG/WebP frame sequence."
        )
    }
    let frames = if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        let decoder =
            GifDecoder::new(Cursor::new(bytes)).map_err(|e| decode_error(source, "GIF", e))?;
        decoder
            .into_frames()
            .collect_frames()
            .map_err(|e| decode_error(source, "GIF", e))?
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let decoder =
            PngDecoder::new(Cursor::new(bytes)).map_err(|e| decode_error(source, "APNG", e))?;
        decoder
            .apng()
            .into_frames()
            .collect_frames()
            .map_err(|e| decode_error(source, "APNG", e))?
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        let decoder =
            WebPDecoder::new(Cursor::new(bytes)).map_err(|e| decode_error(source, "WebP", e))?;
        decoder
            .into_frames()
            .collect_frames()
            .map_err(|e| decode_error(source, "WebP", e))?
    } else {
        return Err(format!(
            "unsupported animation source `{source}`: expected GIF, APNG, animated WebP or a frame sequence (PNG/WebP frames)."
        ));
    };
    if frames.is_empty() {
        return Err(format!("animated source `{source}` has no frames"));
    }
    let size = [frames[0].buffer().width(), frames[0].buffer().height()];
    let mut images = Vec::with_capacity(frames.len());
    let mut delays = Vec::with_capacity(frames.len());
    for frame in frames {
        let (numer, denom) = frame.delay().numer_denom_ms();
        let delay = if denom == 0 {
            0
        } else {
            ((numer as f64) / (denom as f64)).round() as u32
        };
        delays.push(delay);
        let buffer = frame.into_buffer();
        if [buffer.width(), buffer.height()] != size {
            // Keep the actual buffer; caller reports size mismatch.
            images.push(buffer);
        } else {
            images.push(buffer);
        }
    }
    Ok((images, delays, size))
}

fn decode_raw_gif_frames(bytes: &[u8]) -> Option<u32> {
    let decoder = GifDecoder::new(Cursor::new(bytes)).ok()?;
    let mut count = 0u32;
    for frame in decoder.into_frames() {
        frame.ok()?;
        count += 1;
        if count >= 513 {
            break;
        }
    }
    (count > 1).then_some(count)
}

/// Collect every string path referenced directly by the project or theme.
fn static_strings(files: &BTreeMap<String, Vec<u8>>, project: &Project) -> BTreeSet<String> {
    fn walk(value: &serde_json::Value, out: &mut BTreeSet<String>) {
        match value {
            serde_json::Value::String(s) => {
                out.insert(s.clone());
            }
            serde_json::Value::Array(items) => {
                for item in items {
                    walk(item, out);
                }
            }
            serde_json::Value::Object(map) => {
                for v in map.values() {
                    walk(v, out);
                }
            }
            _ => {}
        }
    }
    let mut out = BTreeSet::new();
    if let Ok(value) = serde_json::to_value(project) {
        walk(&value, &mut out);
    }
    for key in ["theme.json", "screens.json"] {
        if let Some(bytes) = files.get(key) {
            if let Ok(value) = serde_json::from_slice::<serde_json::Value>(bytes) {
                walk(&value, &mut out);
            }
        }
    }
    out
}

type SpriteSet = BTreeSet<(String, String)>;

fn propagate_sprites(
    entries: &mut BTreeMap<String, SpriteSet>,
    target: &str,
    sprites: &SpriteSet,
    changed: &mut bool,
) {
    if let Some(entry) = entries.get_mut(target) {
        for sprite in sprites {
            if entry.insert(sprite.clone()) {
                *changed = true;
            }
        }
    }
}

fn apply_examine_sprites(sprites: &mut SpriteSet, list: &[vn_core::Hotspot]) {
    // Examine substeps normally cannot show/hide, but if they do, union both
    // outcomes conservatively so the budget never undercounts.
    for hotspot in list {
        if let Some(vn_core::HotspotThen::Examine { examine }) = &hotspot.then {
            let mut after = sprites.clone();
            for step in &examine.steps {
                match step {
                    vn_core::Step::Show {
                        character,
                        expression,
                        ..
                    } => {
                        after.insert((character.clone(), expression.clone()));
                    }
                    vn_core::Step::Hide { character, .. } => {
                        after.retain(|(c, _)| c != character);
                    }
                    _ => {}
                }
            }
            sprites.extend(after);
        }
    }
}

fn scene_animation_paths(project: &Project) -> BTreeMap<String, BTreeSet<String>> {
    // Sprites persist across scenes (unlike camera/effects/inserts), so a
    // scene's resident set includes animated expressions of carried sprites.
    // Conservative monotone dataflow over (character, expression) pairs:
    // entry sets are unions over all incoming transitions, including steps in
    // the middle of a scene (Jump / choice goto / hotspot goto) and returns to
    // the start scene.
    let mut entries: BTreeMap<String, SpriteSet> = project
        .scenes
        .keys()
        .map(|id| (id.clone(), SpriteSet::new()))
        .collect();
    let rounds = project.scenes.len().max(1) * 2 + 2;
    for _ in 0..rounds {
        let mut changed = false;
        for (scene_id, scene) in &project.scenes {
            let mut sprites = entries.get(scene_id).cloned().unwrap_or_default();
            for step in &scene.steps {
                match step {
                    vn_core::Step::Show {
                        character,
                        expression,
                        ..
                    } => {
                        sprites.insert((character.clone(), expression.clone()));
                    }
                    vn_core::Step::Hide { character, .. } => {
                        sprites.retain(|(c, _)| c != character);
                    }
                    vn_core::Step::Jump { to, .. } => {
                        propagate_sprites(&mut entries, to, &sprites, &mut changed);
                    }
                    vn_core::Step::Choice { options, .. } => {
                        for option in options {
                            if let vn_core::StepThen::Goto { goto } = &option.then {
                                propagate_sprites(&mut entries, goto, &sprites, &mut changed);
                            }
                        }
                    }
                    vn_core::Step::Hotspots {
                        hotspots, views, ..
                    } => {
                        apply_examine_sprites(&mut sprites, hotspots);
                        for view in views {
                            apply_examine_sprites(&mut sprites, &view.hotspots);
                        }
                        let mut gotos: Vec<String> = Vec::new();
                        let mut collect = |list: &[vn_core::Hotspot]| {
                            for h in list {
                                if let Some(vn_core::HotspotThen::Goto { goto }) = &h.then {
                                    gotos.push(goto.clone());
                                }
                            }
                        };
                        collect(hotspots);
                        for view in views {
                            collect(&view.hotspots);
                        }
                        for goto in gotos {
                            propagate_sprites(&mut entries, &goto, &sprites, &mut changed);
                        }
                    }
                    _ => {}
                }
            }
            let mut targets = Vec::new();
            match &scene.exit {
                vn_core::Exit::Goto { scene } => targets.push(scene.clone()),
                vn_core::Exit::Branch { cases, default } => {
                    targets.push(default.clone());
                    targets.extend(cases.iter().map(|c| c.target.clone()));
                }
                vn_core::Exit::Choice { options } => {
                    targets.extend(options.iter().map(|o| o.target.clone()));
                }
                vn_core::Exit::End => {}
            }
            for target in targets {
                propagate_sprites(&mut entries, &target, &sprites, &mut changed);
            }
        }
        if !changed {
            break;
        }
    }
    let mut out = BTreeMap::new();
    for (scene_id, scene) in &project.scenes {
        let mut refs = BTreeSet::new();
        if let Some(sprites) = entries.get(scene_id) {
            for (character, expression) in sprites {
                if let Some(ch) = project.characters.get(character) {
                    if let Some(path) = ch.expressions.get(expression) {
                        if animation::is_animation_path(path) {
                            refs.insert(path.clone());
                        }
                    }
                    if let Some(talk) = ch.talk.get(expression) {
                        if animation::is_animation_path(talk) {
                            refs.insert(talk.clone());
                        }
                    }
                }
            }
        }
        for step in &scene.steps {
            match step {
                vn_core::Step::Background { asset, .. } => {
                    if animation::is_animation_path(asset) {
                        refs.insert(asset.clone());
                    }
                }
                vn_core::Step::Show {
                    character,
                    expression,
                    ..
                } => {
                    if let Some(ch) = project.characters.get(character) {
                        if let Some(path) = ch.expressions.get(expression) {
                            if animation::is_animation_path(path) {
                                refs.insert(path.clone());
                            }
                        }
                        if let Some(talk) = ch.talk.get(expression) {
                            if animation::is_animation_path(talk) {
                                refs.insert(talk.clone());
                            }
                        }
                    }
                }
                vn_core::Step::InsertShow {
                    asset,
                    character,
                    expression,
                    ..
                } => {
                    let mut paths = Vec::new();
                    if let (Some(c), Some(e)) = (character, expression) {
                        if let Some(ch) = project.character(c) {
                            if let Some(path) = ch.expressions.get(e) {
                                paths.push(path.clone());
                            }
                            if let Some(talk) = ch.talk.get(e) {
                                paths.push(talk.clone());
                            }
                        }
                    } else if let Some(path) = asset {
                        paths.push(path.clone());
                    }
                    for path in paths {
                        if animation::is_animation_path(&path) {
                            refs.insert(path);
                        }
                    }
                }
                _ => {}
            }
        }
        if !refs.is_empty() {
            out.insert(scene_id.clone(), refs);
        }
    }
    out
}

fn pack_atlas(
    frames: &[RgbaImage],
    delays: &[u32],
) -> Result<(RgbaImage, Vec<AnimationFrame>), String> {
    let mut layout: Vec<(u32, u32, u32, u32)> = Vec::new(); // cell x,y,w,h
    let mut unique: Vec<(RgbaImage, u32, u32)> = Vec::new();
    let mut seen: HashMap<Vec<u8>, (u32, u32)> = HashMap::new();
    let mut manifest_frames = Vec::with_capacity(frames.len());
    let mut x = 0u32;
    let mut y = 0u32;
    let mut row_h = 0u32;
    let mut used_w = 0u32;
    let mut used_h = 0u32;
    for (index, frame) in frames.iter().enumerate() {
        let (w, h) = (frame.width(), frame.height());
        let cell_w = w + EXTRUDE * 2;
        let cell_h = h + EXTRUDE * 2;
        if cell_w > ATLAS_MAX || cell_h > ATLAS_MAX {
            return Err(format!(
                "frame {} ({w}x{h}) does not fit a {ATLAS_MAX}x{ATLAS_MAX} atlas page",
                index + 1
            ));
        }
        let key = frame.as_raw().clone();
        let (fx, fy) = if let Some(&(fx, fy)) = seen.get(&key) {
            (fx, fy)
        } else {
            if x + cell_w > ATLAS_MAX && x > 0 {
                x = 0;
                y += row_h;
                row_h = 0;
            }
            if y + cell_h > ATLAS_MAX {
                return Err(format!(
                    "animation needs more than one {ATLAS_MAX}x{ATLAS_MAX} atlas page; reduce scale (e.g. 0.5) or the number of frames"
                ));
            }
            let (fx, fy) = (x, y);
            layout.push((x, y, cell_w, cell_h));
            unique.push((frame.clone(), x, y));
            seen.insert(key, (fx, fy));
            x += cell_w;
            row_h = row_h.max(cell_h);
            used_w = used_w.max(x);
            used_h = used_h.max(y + cell_h);
            (fx, fy)
        };
        manifest_frames.push(AnimationFrame {
            x: fx + EXTRUDE,
            y: fy + EXTRUDE,
            w,
            h,
            delay_ms: delays.get(index).copied().unwrap_or(83),
        });
    }
    if unique.is_empty() {
        return Err("animation has no frames to pack".into());
    }
    let mut page = RgbaImage::new(used_w, used_h);
    for (frame, cx, cy) in &unique {
        let (w, h) = (frame.width() as i64, frame.height() as i64);
        for yy in 0..(h + EXTRUDE as i64 * 2) {
            for xx in 0..(w + EXTRUDE as i64 * 2) {
                let sx = (xx - EXTRUDE as i64).clamp(0, w - 1) as u32;
                let sy = (yy - EXTRUDE as i64).clamp(0, h - 1) as u32;
                let pixel = *frame.get_pixel(sx, sy);
                page.put_pixel(*cx + xx as u32, *cy + yy as u32, pixel);
            }
        }
    }
    Ok((page, manifest_frames))
}

fn encode_png(image: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut out);
    image::ImageEncoder::write_image(
        encoder,
        image.as_raw(),
        image.width(),
        image.height(),
        image::ColorType::Rgba8,
    )
    .map_err(|error| format!("cannot encode atlas PNG: {error}"))?;
    Ok(out)
}

fn issue_budget(scene: &str, pixels: u64) -> Issue {
    let severity = if pixels > BUDGET_ERROR_PX {
        Severity::Error
    } else {
        Severity::Warning
    };
    let mut params = BTreeMap::new();
    params.insert("field".into(), format!("scene:{scene}"));
    params.insert("scene".into(), scene.to_string());
    params.insert("reason".into(), "budget".into());
    params.insert(
        "actual".into(),
        format!("{:.2}", pixels as f64 / 1_000_000.0),
    );
    params.insert("value".into(), format!("{pixels}"));
    Issue {
        severity,
        kind: IssueKind::AnimationFrames,
        reason: Some("budget".into()),
        scene: Some(scene.to_string()),
        step: None,
        field: format!("scene:{scene}"),
        message: format!(
            "Scene `{scene}` keeps {:.2} MP of animation atlases resident ({} pixels); {} is a warning above 8 MP and an error above 24 MP. Use scale 0.5 or fewer frames.",
            pixels as f64 / 1_000_000.0,
            pixels,
            if severity == Severity::Error { "limit" } else { "budget" }
        ),
        params,
        target: FixTarget::story_scene(scene),
    }
}

pub(crate) fn pack(
    files: &mut BTreeMap<String, Vec<u8>>,
    project: &Project,
) -> Result<Packed, String> {
    let mut manifest = AnimationsManifest::default();
    let mut report = AnimationReport::default();
    let mut issues = Vec::new();
    let mut atlases: Vec<(String, Vec<u8>)> = Vec::new();
    let mut sources: BTreeSet<String> = BTreeSet::new();
    let mut sidecars: BTreeSet<String> = BTreeSet::new();
    let mut used_sources: BTreeSet<String> = BTreeSet::new();

    // Pack every valid sidecar in the project (referenced or not).
    let sidecar_paths: Vec<String> = files
        .keys()
        .filter(|path| animation::is_animation_path(path))
        .cloned()
        .collect();
    for path in sidecar_paths {
        let text = std::str::from_utf8(
            files
                .get(&path)
                .ok_or_else(|| format!("animation sidecar `{path}` disappeared"))?,
        )
        .map_err(|_| format!("animation sidecar `{path}` is not valid UTF-8"))?
        .to_string();
        let sidecar = animation::parse_sidecar(&path, &text).map_err(|error| error.to_string())?;
        let decoded = decode_animation(&path, &sidecar, &text, files)?;
        let dims: Vec<(u32, u32)> = decoded
            .frames
            .iter()
            .map(|f| (f.width(), f.height()))
            .collect();
        let validation = animation::validate_animation_with_dims(&path, &text, Some(&dims));
        if let Some(error) = validation.iter().find(|i| i.severity == Severity::Error) {
            return Err(format!("animation `{path}`: {}", error.message));
        }
        issues.extend(validation);
        let source_paths: Vec<String> = match &sidecar.source {
            AnimationSource::File { path: source } => vec![source.clone()],
            AnimationSource::Sequence { frames, .. } => frames.clone(),
        };
        sources.extend(source_paths.iter().cloned());
        used_sources.extend(source_paths);
        let (page, manifest_frames) = pack_atlas(&decoded.frames, &decoded.delays_ms)
            .map_err(|message| format!("animation `{path}`: {message}"))?;
        let atlas_path = format!("assets/animations/atlas_{}.png", report.pages);
        let bytes =
            encode_png(&page).map_err(|message| format!("animation `{path}`: {message}"))?;
        report.bytes += bytes.len();
        report.frames += decoded.frames.len();
        report.pages += 1;
        report.animations += 1;
        manifest.animations.insert(
            path.clone(),
            AnimationEntry {
                atlas: atlas_path.clone(),
                frames: manifest_frames,
                logical_size: decoded.logical_size,
                mode: sidecar.mode,
                loop_start: sidecar.loop_start,
                rest_frame: sidecar.rest_frame,
            },
        );
        atlases.push((atlas_path, bytes));
        sidecars.insert(path);
    }

    // Raw animated GIF hint (no sidecar used it as a source).
    let gif_paths: Vec<String> = files
        .keys()
        .filter(|path| path.ends_with(".gif") && !used_sources.contains(*path))
        .cloned()
        .collect();
    for path in gif_paths {
        if let Some(bytes) = files.get(&path) {
            if let Some(frames) = decode_raw_gif_frames(bytes) {
                issues.push(animation::animated_gif_hint(&path, frames));
            }
        }
    }

    // Per-scene resident atlas budget.
    let mut page_pixels: BTreeMap<String, u64> = BTreeMap::new();
    for (logical, entry) in &manifest.animations {
        if let Some((_, bytes)) = atlases.iter().find(|(atlas, _)| atlas == &entry.atlas) {
            let pixels = image::load_from_memory(bytes)
                .map(|img| img.width() as u64 * img.height() as u64)
                .unwrap_or(0);
            page_pixels.insert(logical.clone(), pixels);
        }
    }
    let scene_refs = scene_animation_paths(project);
    for (scene, refs) in &scene_refs {
        let pixels: u64 = refs.iter().filter_map(|p| page_pixels.get(p)).sum();
        report.scenes.push(SceneBudget {
            scene: scene.clone(),
            pixels,
        });
        if pixels > BUDGET_WARN_PX {
            issues.push(issue_budget(scene, pixels));
        }
    }

    // Do not pack sidecars/sources unless a source is referenced statically.
    let static_refs = static_strings(files, project);
    for path in sidecars {
        files.remove(&path);
    }
    for path in sources {
        if !static_refs.contains(&path) {
            files.remove(&path);
        }
    }
    for (path, bytes) in atlases {
        files.insert(path, bytes);
    }
    if !manifest.is_empty() {
        let text = serde_json::to_string_pretty(&manifest)
            .map_err(|error| format!("cannot serialize animations.json: {error}"))?;
        files.insert(
            vn_core::animation::manifest::ANIMATIONS_FILE.into(),
            format!("{text}\n").into_bytes(),
        );
    }
    Ok(Packed { report, issues })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn budget_thresholds_warn_at_8mp_and_error_at_24mp() {
        assert_eq!(issue_budget("s", 8_000_000).severity, Severity::Warning);
        assert_eq!(issue_budget("s", 8_000_001).severity, Severity::Warning);
        assert_eq!(issue_budget("s", 24_000_000).severity, Severity::Warning);
        assert_eq!(issue_budget("s", 24_000_001).severity, Severity::Error);
    }

    #[test]
    fn atlas_extrude_duplicates_edges_and_frames_pack_in_one_page() {
        let red = RgbaImage::from_pixel(3, 2, image::Rgba([255, 0, 0, 255]));
        let blue = RgbaImage::from_pixel(3, 2, image::Rgba([0, 0, 255, 255]));
        let (page, frames) = pack_atlas(&[red.clone(), blue, red], &[80, 90, 120]).unwrap();
        assert_eq!(frames.len(), 3);
        assert_eq!(
            (frames[0].x, frames[0].y, frames[0].w, frames[0].h),
            (2, 2, 3, 2)
        );
        assert_eq!(frames[2].x, frames[0].x, "identical frame deduped");
        assert_eq!(frames[2].delay_ms, 120);
        for (frame, color) in [
            (&frames[0], [255, 0, 0, 255]),
            (&frames[1], [0, 0, 255, 255]),
        ] {
            for dy in -2i32..4 {
                for dx in -2i32..5 {
                    let x = (frame.x as i32 + dx).clamp(0, page.width() as i32 - 1) as u32;
                    let y = (frame.y as i32 + dy).clamp(0, page.height() as i32 - 1) as u32;
                    assert_eq!(page.get_pixel(x, y).0, color);
                }
            }
        }
    }
}

#[cfg(test)]
mod carry_tests {
    use super::*;

    #[test]
    fn carried_animated_sprites_count_in_later_scenes() {
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"T","start_scene":"a","variables":[]}"#.into(),
        );
        files.insert("characters/anna.json".into(), r#"{"id":"anna","display_name":"Anna","expressions":{"idle":"assets/images/anna.anim.json"}}"#.into());
        files.insert("scenes/a.json".into(), r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"show","id":"s","character":"anna","expression":"idle","position":"center"}],"exit":{"type":"goto","scene":"b"}}"#.into());
        files.insert("scenes/b.json".into(), r#"{"id":"b","title":"B","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"background","id":"bg","asset":"assets/images/bg.png"}],"exit":{"type":"goto","scene":"c"}}"#.into());
        files.insert("scenes/c.json".into(), r#"{"id":"c","title":"C","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.into());
        let project = Project::from_files(files).unwrap();
        let paths = scene_animation_paths(&project);
        assert!(paths
            .get("a")
            .is_some_and(|r| r.contains("assets/images/anna.anim.json")));
        assert!(
            paths
                .get("b")
                .is_some_and(|r| r.contains("assets/images/anna.anim.json")),
            "{paths:?}"
        );
        assert!(
            paths
                .get("c")
                .is_some_and(|r| r.contains("assets/images/anna.anim.json")),
            "{paths:?}"
        );
    }
    fn project_with(char_exprs: &str, scenes: &[(&str, &str)]) -> Project {
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"T","start_scene":"start","variables":[]}"#.into(),
        );
        files.insert(
            "characters/anna.json".into(),
            format!(r#"{{"id":"anna","display_name":"Anna","expressions":{{{char_exprs}}}}}"#),
        );
        for (id, scene) in scenes {
            files.insert(format!("scenes/{id}.json"), (*scene).to_string());
        }
        Project::from_files(files).unwrap()
    }

    #[test]
    fn budget_carries_sprites_through_choice_jump_and_cycles() {
        let exprs =
            r#""idle":"assets/images/idle.anim.json","talk":"assets/images/talk.anim.json""#;
        // Step choice goto carries sprite to next scene.
        let a = r#"{"id":"start","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"show","id":"s","character":"anna","expression":"idle","position":"center"},
            {"type":"choice","id":"c","options":[{"label":"go","then":{"goto":"choice_next"}}]}
        ],"exit":{"type":"end"}}"#;
        let next = r#"{"id":"choice_next","title":"N","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"background","id":"bg","asset":"assets/images/bg.png"}],"exit":{"type":"end"}}"#;
        let p = project_with(exprs, &[("start", a), ("choice_next", next)]);
        let paths = scene_animation_paths(&p);
        assert!(
            paths["choice_next"].contains("assets/images/idle.anim.json"),
            "{paths:?}"
        );

        // Jump in the middle of a scene carries sprites BEFORE a later Hide.
        let jump_scene = r#"{"id":"start","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"show","id":"s","character":"anna","expression":"idle","position":"center"},
            {"type":"jump","id":"j","to":"jumped"},
            {"type":"hide","id":"h","character":"anna"}
        ],"exit":{"type":"end"}}"#;
        let jumped = r#"{"id":"jumped","title":"J","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"background","id":"bg","asset":"assets/images/bg.png"}],"exit":{"type":"end"}}"#;
        let p = project_with(exprs, &[("start", jump_scene), ("jumped", jumped)]);
        let paths = scene_animation_paths(&p);
        assert!(
            paths["jumped"].contains("assets/images/idle.anim.json"),
            "{paths:?}"
        );

        // Two predecessors with different expressions of the same character: both count.
        let p1 = r#"{"id":"p1","title":"P1","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"show","id":"s","character":"anna","expression":"idle","position":"center"}],"exit":{"type":"goto","scene":"merge"}}"#;
        let p2 = r#"{"id":"p2","title":"P2","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"show","id":"s","character":"anna","expression":"talk","position":"center"}],"exit":{"type":"goto","scene":"merge"}}"#;
        let merge = r#"{"id":"merge","title":"M","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"background","id":"bg","asset":"assets/images/bg.png"}],"exit":{"type":"end"}}"#;
        let start = r#"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"choice","id":"c","options":[{"label":"1","then":{"goto":"p1"}},{"label":"2","then":{"goto":"p2"}}]}],"exit":{"type":"end"}}"#;
        let p = project_with(
            exprs,
            &[("start", start), ("p1", p1), ("p2", p2), ("merge", merge)],
        );
        let paths = scene_animation_paths(&p);
        assert!(
            paths["merge"].contains("assets/images/idle.anim.json"),
            "{paths:?}"
        );
        assert!(
            paths["merge"].contains("assets/images/talk.anim.json"),
            "{paths:?}"
        );

        // A cycle back into start_scene also adds carried sprites to start.
        let start_cycle = r#"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"show","id":"s","character":"anna","expression":"idle","position":"center"}],"exit":{"type":"goto","scene":"loop"}}"#;
        let loop_scene = r#"{"id":"loop","title":"L","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"start"}}"#;
        let p = project_with(exprs, &[("start", start_cycle), ("loop", loop_scene)]);
        let paths = scene_animation_paths(&p);
        assert!(
            paths["start"].contains("assets/images/idle.anim.json"),
            "{paths:?}"
        );
        assert!(
            paths["loop"].contains("assets/images/idle.anim.json"),
            "{paths:?}"
        );
    }
}
