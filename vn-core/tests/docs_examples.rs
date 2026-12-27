//! Every fenced JSON/JSONC example in the author guides must parse, and the
//! complete examples are run through the same validators as real projects.
use serde_json::{json, Value};
use std::collections::BTreeSet;
use vn_core::screens::{validate as validate_screens, Screens};
use vn_core::theme::{validate as validate_theme, Theme};
use vn_core::{validate, AssetIndex, Project, Severity, Step};

const DOCS: &[(&str, &str)] = &[
    (
        "authoring-animated-assets.md",
        include_str!("../../docs/authoring-animated-assets.md"),
    ),
    (
        "authoring-characters.md",
        include_str!("../../docs/authoring-characters.md"),
    ),
    (
        "authoring-hotspots.md",
        include_str!("../../docs/authoring-hotspots.md"),
    ),
    (
        "authoring-screens.md",
        include_str!("../../docs/authoring-screens.md"),
    ),
    (
        "authoring-text-and-effects.md",
        include_str!("../../docs/authoring-text-and-effects.md"),
    ),
    (
        "authoring-transitions.md",
        include_str!("../../docs/authoring-transitions.md"),
    ),
];

fn json_blocks(markdown: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = markdown;
    while let Some(start) = rest.find("```") {
        rest = &rest[start + 3..];
        let Some(line_end) = rest.find('\n') else {
            break;
        };
        let lang = rest[..line_end].trim();
        rest = &rest[line_end + 1..];
        let Some(end) = rest.find("```") else { break };
        let body = &rest[..end];
        rest = &rest[end + 3..];
        if lang == "json" || lang == "jsonc" {
            out.push(body.to_string());
        }
    }
    out
}

/// Remove `//` line comments and `/* ... */` block comments outside strings.
fn strip_comments(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    let mut in_string = false;
    let mut escaped = false;
    while let Some(ch) = chars.next() {
        if in_string {
            out.push(ch);
            if escaped {
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == '"' {
                in_string = false;
            }
            continue;
        }
        if ch == '"' {
            in_string = true;
            out.push(ch);
            continue;
        }
        if ch == '/' && chars.peek() == Some(&'/') {
            for next in chars.by_ref() {
                if next == '\n' {
                    out.push('\n');
                    break;
                }
            }
            continue;
        }
        if ch == '/' && chars.peek() == Some(&'*') {
            chars.next();
            let mut previous = ' ';
            for next in chars.by_ref() {
                if previous == '*' && next == '/' {
                    break;
                }
                previous = next;
            }
            continue;
        }
        out.push(ch);
    }
    out
}

fn collect_strings(value: &Value, assets: &mut BTreeSet<String>) {
    match value {
        Value::String(text) if text.starts_with("assets/") => {
            assets.insert(text.clone());
        }
        Value::Array(items) => items.iter().for_each(|item| collect_strings(item, assets)),
        Value::Object(map) => map.values().for_each(|item| collect_strings(item, assets)),
        _ => {}
    }
}

fn collect_key_values(value: &Value, key: &str, out: &mut BTreeSet<String>) {
    match value {
        Value::Array(items) => items
            .iter()
            .for_each(|item| collect_key_values(item, key, out)),
        Value::Object(map) => {
            if let Some(Value::String(text)) = map.get(key) {
                out.insert(text.clone());
            }
            map.values()
                .for_each(|item| collect_key_values(item, key, out));
        }
        _ => {}
    }
}

fn project_with_steps(steps: Vec<Step>, assets: &mut BTreeSet<String>) -> Project {
    let mut characters = BTreeSet::new();
    let mut targets = BTreeSet::new();
    for step in &steps {
        let value = serde_json::to_value(step).unwrap();
        collect_strings(&value, assets);
        collect_key_values(&value, "character", &mut characters);
        collect_key_values(&value, "goto", &mut targets);
    }
    assets.insert("assets/images/anna.png".into());
    assets.insert("assets/images/anna_smile.png".into());
    assets.insert("CREDITS.md".into());
    if characters.is_empty() {
        characters.insert("anna".into());
    }
    let mut character_map = serde_json::Map::new();
    for id in characters {
        character_map.insert(
            id.clone(),
            json!({
                "id": id,
                "display_name": "Anna",
                "expressions": {
                    "neutral": "assets/images/anna.png",
                    "smile": "assets/images/anna_smile.png"
                }
            }),
        );
    }
    let start = json!({
        "id": "s", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
        "steps": steps, "exit": {"type": "end"}
    });
    let mut scenes = serde_json::Map::new();
    scenes.insert("s".into(), start);
    for target in targets {
        if target != "s" {
            scenes.insert(
                target.clone(),
                json!({
                    "id": target, "title": target, "graph_pos": {"x": 0.0, "y": 0.0},
                    "steps": [], "exit": {"type": "end"}
                }),
            );
        }
    }
    serde_json::from_value(json!({
        "meta": {
            "format_version": 8, "title": "Docs", "game_id": "docs",
            "start_scene": "s",
            "variables": [{"id": "met_anna", "kind": "bool", "default": false}]
        },
        "characters": character_map,
        "scenes": scenes
    }))
    .unwrap()
}

fn validate_step_block(value: &Value, label: &str) {
    let steps: Vec<Step> = if let Some(items) = value.as_array() {
        items
            .iter()
            .map(|item| {
                serde_json::from_value(item.clone()).unwrap_or_else(|e| panic!("{label}: {e}"))
            })
            .collect()
    } else {
        vec![serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("{label}: {e}"))]
    };
    let mut assets = BTreeSet::new();
    let project = project_with_steps(steps, &mut assets);
    let index = AssetIndex::from_paths(assets);
    let issues = validate(&project, &index);
    let errors: Vec<_> = issues
        .into_iter()
        .filter(|issue| issue.severity == Severity::Error)
        .collect();
    assert!(errors.is_empty(), "{label}: {errors:?}");
}

#[test]
fn every_json_example_parses_and_complete_examples_pass_the_validators() {
    let mut parsed = 0usize;
    let mut validated = 0usize;
    let mut schematic = 0usize;
    for (name, markdown) in DOCS {
        let mut steps_blocks: Vec<(String, Value)> = Vec::new();
        let mut theme_blocks: Vec<(String, Value)> = Vec::new();
        let mut screens_blocks: Vec<(String, Value)> = Vec::new();
        let mut screens_fragments: Vec<(String, serde_json::Map<String, Value>)> = Vec::new();
        for (index, raw) in json_blocks(markdown).into_iter().enumerate() {
            let label = format!("{name} block {}", index + 1);
            assert!(
                raw.trim_start().starts_with(['{', '"', '[']),
                "{label}: unexpected example shape"
            );
            let clean = strip_comments(&raw);
            let trimmed = clean.trim();
            let text = if trimmed.starts_with('"') {
                format!("{{{trimmed}}}")
            } else {
                trimmed.to_string()
            };
            let value: Value =
                serde_json::from_str(&text).unwrap_or_else(|e| panic!("{label}: {e}\n{text}"));
            parsed += 1;

            // A block with an elided `/* ... */` piece is a sketch, not a
            // usable example (for example a views list with a placeholder
            // hotspot); it still has to be valid JSON after comments.
            if raw.contains("/* ... */") || raw.contains("// ...") {
                schematic += 1;
                continue;
            }

            if value.is_array() || value.get("type").is_some() {
                steps_blocks.push((label, value));
            } else if let Some(object) = value.as_object() {
                if value.get("screens_version").is_some() {
                    screens_blocks.push((label, value));
                } else {
                    let keys: Vec<&str> = object.keys().map(String::as_str).collect();
                    let screens_fragment = keys.iter().all(|key| {
                        matches!(
                            *key,
                            "splash"
                                | "help"
                                | "credits"
                                | "jukebox"
                                | "achievements"
                                | "extras_order"
                                | "screens_version"
                        )
                    });
                    if screens_fragment {
                        screens_fragments.push((label, object.clone()));
                    } else {
                        theme_blocks.push((label, value));
                    }
                }
            } else {
                panic!("{label}: unexpected example shape");
            }
        }

        for (label, value) in steps_blocks {
            validate_step_block(&value, &label);
            validated += 1;
        }
        for (label, value) in theme_blocks {
            let mut object = value.as_object().unwrap().clone();
            object
                .entry("theme_version".to_string())
                .or_insert(json!(3));
            let text = serde_json::to_string(&object).unwrap();
            let theme = Theme::from_json(&text).unwrap_or_else(|e| panic!("{label}: {e}"));
            let mut assets = BTreeSet::new();
            collect_strings(&Value::Object(object), &mut assets);
            let index = AssetIndex::from_paths(assets);
            let errors: Vec<_> = validate_theme(&theme, &index)
                .into_iter()
                .filter(|issue| issue.severity == Severity::Error)
                .collect();
            assert!(errors.is_empty(), "{label}: {errors:?}");
            validated += 1;
        }
        for (label, value) in screens_blocks {
            let text = serde_json::to_string(&value).unwrap();
            let screens = Screens::from_json(&text).unwrap_or_else(|e| panic!("{label}: {e}"));
            let mut assets = BTreeSet::new();
            collect_strings(&value, &mut assets);
            assets.insert("assets/audio/theme.ogg".into());
            assets.insert("assets/audio/chime.mp3".into());
            let project = project_with_steps(Vec::new(), &mut assets);
            let index = AssetIndex::from_paths(assets);
            let errors: Vec<_> = validate_screens(&screens, &project, &index)
                .into_iter()
                .filter(|issue| issue.severity == Severity::Error)
                .collect();
            assert!(errors.is_empty(), "{label}: {errors:?}");
            validated += 1;
        }
        if !screens_fragments.is_empty() {
            // The Jukebox and Achievements sections show two halves of one
            // screens.json: validate them together so the achievement a track
            // unlocks by is present.
            let mut merged = serde_json::Map::new();
            let mut assets = BTreeSet::new();
            let labels: Vec<String> = screens_fragments
                .iter()
                .map(|(label, _)| label.clone())
                .collect();
            for (_, object) in screens_fragments {
                collect_strings(&Value::Object(object.clone()), &mut assets);
                for (key, value) in object {
                    merged.insert(key, value);
                }
            }
            merged
                .entry("screens_version".to_string())
                .or_insert(json!(1));
            let value = Value::Object(merged);
            let text = serde_json::to_string(&value).unwrap();
            let screens = Screens::from_json(&text).unwrap_or_else(|e| panic!("{name}: {e}"));
            assets.insert("assets/audio/theme.ogg".into());
            assets.insert("assets/audio/chime.mp3".into());
            let project = project_with_steps(Vec::new(), &mut assets);
            let index = AssetIndex::from_paths(assets);
            let errors: Vec<_> = validate_screens(&screens, &project, &index)
                .into_iter()
                .filter(|issue| issue.severity == Severity::Error)
                .collect();
            assert!(errors.is_empty(), "{}: {errors:?}", labels.join(", "));
            validated += labels.len();
        }
    }
    assert!(
        parsed >= 8,
        "expected the guides' JSON examples, got {parsed}"
    );
    assert!(
        validated >= 7,
        "expected complete examples to be validated, got {validated}"
    );
    assert_eq!(schematic, 1, "only the elided views sketch is schematic");
}

#[test]
fn character_guide_covers_placement_and_moves_without_code() {
    let guide = include_str!("../../docs/authoring-characters.md");
    for needle in [
        "from −50 to 150",
        "goes to 300",
        "From 10 to 300%",
        "feet",
        "**Move** (Перемещение)",
        "`name_expression`",
        "Templates are outdated",
    ] {
        assert!(
            guide.contains(needle),
            "character guide is missing {needle:?}"
        );
    }
    // For artists: no data files in it.
    assert!(!guide.contains("```"), "character guide shows code");
}
