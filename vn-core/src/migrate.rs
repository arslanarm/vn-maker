//! Format migrations.
//!
//! Migrations run on the raw JSON of every document before it is deserialised,
//! because a version bump can change any file, not just `project.json`. The
//! version comes from `project.json` (`0` when the field is absent).

use serde_json::{Map, Value};

use crate::error::{FormatError, Result};
use crate::model::FORMAT_VERSION;

/// Bring a single JSON document from `from` up to [`FORMAT_VERSION`].
///
/// Detects the document kind (project/character/scene) from its shape, since
/// only `project.json` carries a version.
pub fn migrate(value: Value, from: u32) -> Result<Value> {
    if from > FORMAT_VERSION {
        return Err(FormatError::UnsupportedVersion {
            found: from,
            supported: FORMAT_VERSION,
        });
    }

    let mut value = value;
    let mut version = from;
    while version < FORMAT_VERSION {
        value = match version {
            0 => migrate_0_to_1(value)?,
            1 => migrate_1_to_2(value)?,
            2 => migrate_2_to_3(value)?,
            3 => migrate_3_to_4(value)?,
            4 => migrate_4_to_5(value)?,
            5 => migrate_5_to_6(value)?,
            6 => migrate_6_to_7(value)?,
            7 => migrate_7_to_8(value)?,
            8 => migrate_8_to_9(value)?,
            9 => migrate_9_to_10(value)?,
            10 => migrate_10_to_11(value)?,
            other => {
                return Err(FormatError::Migration {
                    message: format!("no migration step from format version {other}"),
                })
            }
        };
        version += 1;
    }
    Ok(value)
}

/// v0 → v1.
///
/// v0 is the shape before `graph_pos` was introduced and before `project.json`
/// carried `format_version`. Everything else is unchanged.
fn migrate_0_to_1(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };

    let is_scene = map.contains_key("steps");
    let is_project = map.contains_key("title") && map.contains_key("start_scene");
    let is_character = map.contains_key("display_name");

    if is_scene && !map.contains_key("graph_pos") {
        map.insert(
            "graph_pos".into(),
            serde_json::json!({ "x": 0.0, "y": 0.0 }),
        );
    }
    if is_character && !map.contains_key("expressions") {
        map.insert("expressions".into(), Value::Object(Map::new()));
    }
    if is_project {
        map.insert("format_version".into(), Value::from(1u32));
    }

    Ok(Value::Object(map))
}

/// v10 → v11 adds the optional `keep_layer` of a `show` step; existing steps
/// stay unmarked, so who covers whom does not change, and only the version
/// marker does.
fn migrate_10_to_11(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(11));
    }
    Ok(Value::Object(map))
}

/// v9 → v10 adds the optional `assets` map (author, source and licence per
/// asset file); existing files need no field rewrite and only the version
/// marker changes.
fn migrate_9_to_10(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(10));
    }
    Ok(Value::Object(map))
}

/// v8 → v9 adds optional readable variable `name`; existing files need no
/// field rewrite and only the version marker changes.
fn migrate_8_to_9(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(9));
    }
    Ok(Value::Object(map))
}

/// v7 → v8 adds free character placement (optional `y`) and `scale`; both
/// fields are optional with defaults, so existing files need no field rewrite
/// and old projects look unchanged (only the version marker changes).
fn migrate_7_to_8(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(8));
    }
    Ok(Value::Object(map))
}

/// v6 → v7 adds transitions and hotspots; existing files need no field changes.
fn migrate_6_to_7(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(7));
    }
    Ok(Value::Object(map))
}

/// v5 → v6: rich-text sources escape literal `{` as `{{` in line text, step
/// choice labels and exit choice texts. The same helper is used by save v1→v2.
fn migrate_5_to_6(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(6));
    }
    if let Some(Value::Array(steps)) = map.get_mut("steps") {
        for step in steps {
            let Value::Object(step) = step else { continue };
            if step.get("type").and_then(Value::as_str) == Some("line") {
                if let Some(Value::String(text)) = step.get_mut("text") {
                    *text = crate::rich::escape_braces(text);
                }
            }
            if step.get("type").and_then(Value::as_str) == Some("choice") {
                if let Some(Value::Array(options)) = step.get_mut("options") {
                    for option in options {
                        if let Some(Value::String(label)) = option.get_mut("label") {
                            *label = crate::rich::escape_braces(label);
                        }
                    }
                }
            }
        }
    }
    if let Some(Value::Object(exit)) = map.get_mut("exit") {
        if exit.get("type").and_then(Value::as_str) == Some("choice") {
            if let Some(Value::Array(options)) = exit.get_mut("options") {
                for option in options {
                    if let Some(Value::String(text)) = option.get_mut("text") {
                        *text = crate::rich::escape_braces(text);
                    }
                }
            }
        }
    }
    Ok(Value::Object(map))
}

/// v4 → v5 adds camera steps; existing files need no field changes.
fn migrate_4_to_5(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(5));
    }
    Ok(Value::Object(map))
}

/// v3 → v4 adds the mid-scene choice step; existing files need no changes.
fn migrate_3_to_4(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(4));
    }
    Ok(Value::Object(map))
}

/// v2 → v3 adds the optional jump step; existing files need no field changes.
fn migrate_2_to_3(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };
    if map.contains_key("title") && map.contains_key("start_scene") {
        map.insert("format_version".into(), Value::from(3));
    }
    Ok(Value::Object(map))
}

/// v1 → v2 adds a stable `id` to every scene step (not present in v1 files);
/// deterministic `s1`, `s2`, … in step order.
fn migrate_1_to_2(value: Value) -> Result<Value> {
    let Value::Object(mut map) = value else {
        return Ok(value);
    };

    let is_scene = map.contains_key("steps");
    let is_project = map.contains_key("title") && map.contains_key("start_scene");

    if is_scene {
        if let Some(Value::Array(steps)) = map.get_mut("steps") {
            for (index, step) in steps.iter_mut().enumerate() {
                if let Value::Object(step) = step {
                    step.entry("id".to_string())
                        .or_insert_with(|| Value::from(format!("s{}", index + 1)));
                }
            }
        }
    }
    if is_project {
        map.insert(
            "format_version".into(),
            Value::from(crate::model::FORMAT_VERSION),
        );
    }

    Ok(Value::Object(map))
}
