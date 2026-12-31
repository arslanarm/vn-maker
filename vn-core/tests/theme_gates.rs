//! The theme fields of each template gate: what an older player gets instead
//! of a key it would refuse.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};
use vn_core::theme::Theme;
use vn_core::theme_gates::{gates_behind, needed_version, theme_for_player, THEME_GATES};

/// Every field of the theme that no gate brought.
const UNGATED: &str = include_str!("fixtures/theme-fields-ungated.txt");

/// For each gate a theme that uses it and nothing else.
fn used(gate: &str) -> Value {
    match gate {
        "player_fonts" => {
            json!({"fonts":{"player_choices":[{"id":"a","label":"A","path":"assets/f.ttf","license":"assets/f.txt","bold":{"path":"assets/b.ttf"}}]}})
        }
        "placement" => {
            json!({"dialogue":{"box":{"positioning":{"anchor":"bottom_center","offset":{"x":0,"y":24}}}},"toasts":{"radius":3}})
        }
        "caption_styling" => {
            json!({"captions":{"styles":{"default":{"align":"left"},"mine":{"letter_spacing":2}}}})
        }
        "hotspot_styling" => {
            json!({"hotspots":{"tooltip":{"max_width":200},"outline":{"opacity":0.5}}})
        }
        "credits_styling" => json!({"extras":{"credits":{"body_style":{"line_spacing":9}}}}),
        "drawn_details" => {
            json!({"menus":{"slider":{"fill_image":"assets/a.png"},"checkbox":{"knob_on_image":"assets/a.png"}}})
        }
        "credits_autoscroll" => json!({"extras":{"credits":{"auto_scroll":true}}}),
        "title_divider" => json!({"title":{"divider":{"enabled":false}}}),
        "control_sounds" => json!({"menus":{"control_sounds":true}}),
        "quick_tooltip_strings" => json!({"strings":{"quick":{"back_tooltip":"Назад"}}}),
        "asset_credits_screen" => {
            json!({"extras":{"credits":{"asset_credits":true}},"strings":{"headings":{"other_licences":"Rest"}}})
        }
        "empty_slot_align" => json!({"save_slots":{"empty_align":"left"}}),
        "text_colors" => {
            json!({"menus":{"slider":{"value_color":"#112233"}},"choices":{"button":{"text_colors":{"pressed":"#000000"}}}})
        }
        "save_back_button" => json!({"save_slots":{"back_button":true}}),
        "menu_line_color" => json!({"menus":{"line_color":"#112233"}}),
        "choice_hint" => json!({"strings":{"hints":{"choice":"Pick one"}}}),
        "quick_word_margin" => json!({"quick_bar":{"word_margin":7}}),
        "choice_last_line" => json!({"choices":{"keep_last_line":true}}),
        other => panic!("a theme for the new gate `{other}`"),
    }
}

/// The theme as the editor's in-place edit sends it: defaults written out.
fn full(patch: &Value) -> String {
    let mut patch = patch.clone();
    patch["theme_version"] = json!(4);
    let theme = Theme::from_json(&patch.to_string()).unwrap();
    serde_json::to_string(&theme).unwrap()
}

/// Every place in `value` that `path` names.
fn found(value: &Value, path: &str) -> usize {
    let (first, rest) = match path.split_once('.') {
        Some((first, rest)) => (first, Some(rest)),
        None => (path, None),
    };
    let below = |child: &Value| rest.map_or(1, |rest| found(child, rest));
    match first.strip_suffix("[]") {
        Some(list) => value[list]
            .as_array()
            .map_or(0, |all| all.iter().map(below).sum()),
        None if first == "*" => value
            .as_object()
            .map_or(0, |all| all.values().map(below).sum()),
        None => value.get(first).map_or(0, below),
    }
}

fn without(gate: &str) -> BTreeMap<String, u32> {
    gates_behind(|name| if name == gate { 0 } else { u32::MAX })
}

#[test]
fn each_gate_takes_its_own_fields_and_is_named() {
    for row in &THEME_GATES {
        let behind = without(row.gate);
        assert_eq!(behind, BTreeMap::from([(row.gate.to_string(), 0)]));
        let mut short = used(row.gate);
        short["theme_version"] = json!(4);
        for text in [full(&short), short.to_string()] {
            let for_player = theme_for_player(&text, &behind);
            assert_eq!(for_player.left_out, [row.gate]);
            let before: Value = serde_json::from_str(&text).unwrap();
            let mut after: Value = serde_json::from_str(&for_player.theme).unwrap();
            for field in row.fields {
                assert_eq!(found(&after, field), 0, "{field}");
            }
            // Nothing else is gone: put back, they make the same theme.
            assert!(contains(&before, &after), "{}", row.gate);
            put_back(&mut after, &before, row.fields);
            assert_eq!(after, before, "{}", row.gate);
        }
    }
}

/// Every key of `part` is in `whole` with the same value below it.
fn contains(whole: &Value, part: &Value) -> bool {
    match (whole, part) {
        (Value::Object(whole), Value::Object(part)) => part
            .iter()
            .all(|(key, value)| whole.get(key).is_some_and(|whole| contains(whole, value))),
        (Value::Array(whole), Value::Array(part)) => {
            whole.len() == part.len() && whole.iter().zip(part).all(|(w, p)| contains(w, p))
        }
        _ => whole == part,
    }
}

fn put_back(after: &mut Value, before: &Value, fields: &[&str]) {
    for field in fields {
        restore(after, before, field);
    }
}

fn restore(after: &mut Value, before: &Value, path: &str) {
    let Some((first, rest)) = path.split_once('.') else {
        if let Some(value) = before.get(path) {
            after[path] = value.clone();
        }
        return;
    };
    if let Some(list) = first.strip_suffix("[]") {
        for (index, before) in before[list].as_array().into_iter().flatten().enumerate() {
            restore(&mut after[list][index], before, rest);
        }
    } else if first == "*" {
        for (key, before) in before.as_object().into_iter().flatten() {
            restore(&mut after[key.as_str()], before, rest);
        }
    } else if let Some(before) = before.get(first) {
        restore(&mut after[first], before, rest);
    }
}

/// The key alone is refused, so it goes; nothing looks different, so no note.
#[test]
fn default_values_go_without_a_word() {
    let behind = gates_behind(|_| 0);
    assert_eq!(behind.len(), 18);
    let for_player = theme_for_player(&full(&json!({})), &behind);
    let value: Value = serde_json::from_str(&for_player.theme).unwrap();
    for row in &THEME_GATES {
        for field in row.fields {
            assert_eq!(found(&value, field), 0, "{field}");
        }
    }
    assert_eq!(for_player.left_out, [""; 0]);
    // Older themes that keep the Settings sliders plain say so in a field an
    // older player doesn't have; that player draws them plain anyway.
    let plain = json!({"menus":{"slider":{"fill_image":"assets/a.png","settings_art":false}}});
    let for_player = theme_for_player(&full(&plain), &behind);
    assert!(for_player.left_out.is_empty());
    assert!(for_player.theme.contains(r#""fill_image":"assets/a.png""#));
}

#[test]
fn a_current_player_gets_the_theme_byte_for_byte() {
    let current = |gate: &str| {
        THEME_GATES
            .iter()
            .filter(|row| row.gate == gate)
            .map(|row| row.version)
            .max()
            .unwrap()
    };
    let behind = gates_behind(current);
    assert!(behind.is_empty());
    for row in &THEME_GATES {
        let text = format!("  {}\n", full(&used(row.gate)));
        let for_player = theme_for_player(&text, &behind);
        assert_eq!(for_player.theme, text);
        assert!(for_player.left_out.is_empty());
    }
}

#[test]
fn a_wrong_field_stays_wrong() {
    let behind = gates_behind(|_| 0);
    for text in [
        r#"{"theme_version":4,"save_slots":{"empty_align":"left","empty_alin":"left"}}"#,
        r#"{"theme_version":4,"save_slots":{"empty_align":"right"}}"#,
        "null",
        "{",
    ] {
        let for_player = theme_for_player(text, &behind);
        assert_eq!(for_player.theme, text);
        assert!(for_player.left_out.is_empty());
        assert!(Theme::from_json(&for_player.theme).is_err());
    }
}

#[test]
fn left_out_groups_come_in_table_order() {
    let theme = r#"{"theme_version":4,"save_slots":{"empty_align":"left"},"menus":{"control_sounds":true},"toasts":{"radius":3}}"#;
    let all = theme_for_player(theme, &gates_behind(|_| 0));
    assert_eq!(
        all.left_out,
        ["placement", "control_sounds", "empty_slot_align"]
    );
    assert_eq!(
        serde_json::from_str::<Value>(&all.theme).unwrap(),
        json!({"theme_version":4,"save_slots":{},"menus":{}})
    );
}

#[test]
fn export_needs_what_the_preview_names() {
    for row in &THEME_GATES {
        let theme = Theme::from_json(&full(&used(row.gate))).unwrap();
        for other in &THEME_GATES {
            let needed = if other.gate == row.gate {
                row.version
            } else {
                0
            };
            assert_eq!(needed_version(&theme, other.gate), needed, "{}", other.gate);
        }
    }
}

/// A new theme field needs a gate, or a player from before it refuses the
/// theme. Fields move into the list only together with a new `theme_version`.
#[test]
fn every_theme_field_is_old_or_has_a_gate() {
    let schema: Value =
        serde_json::from_str(&vn_core::settings_schema::settings_field_schema_json()).unwrap();
    let gated = |path: &str| {
        THEME_GATES.iter().flat_map(|row| row.fields).any(|field| {
            path.strip_prefix(field)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with(['.', '[']))
        })
    };
    let paths: Vec<&str> = schema["theme"]
        .as_array()
        .unwrap()
        .iter()
        .map(|field| field["path"].as_str().unwrap())
        .collect();
    let ungated: BTreeSet<&str> = paths.iter().copied().filter(|path| !gated(path)).collect();
    let pinned: BTreeSet<&str> = UNGATED.lines().collect();
    let new: Vec<_> = ungated.difference(&pinned).collect();
    assert!(new.is_empty(), "add a row to THEME_GATES for {new:?}");
    let gone: Vec<_> = pinned.difference(&ungated).collect();
    assert!(gone.is_empty(), "not in the theme any more: {gone:?}");
    for field in THEME_GATES.iter().flat_map(|row| row.fields) {
        assert!(
            paths.iter().any(|path| path.starts_with(field)),
            "no such field: {field}"
        );
    }
}
