//! Field inventory of `Theme` and `Screens` exported for the settings catalog
//! guard (`settingsCatalog.test.ts`). Keeps the field list in core instead of
//! re-parsing Rust sources in TypeScript.

use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SchemaField {
    pub path: String,
    pub r#type: String,
    pub optional: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variants: Option<Vec<String>>,
}

#[derive(Clone, Debug, Default)]
struct Model {
    structs: BTreeMap<String, Vec<(String, String, bool)>>,
    enums: BTreeMap<String, Vec<String>>,
}

fn snake_case(name: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = name.chars().collect();
    for (i, c) in chars.iter().enumerate() {
        if c.is_ascii_uppercase() {
            if i > 0 {
                out.push('_');
            }
            out.push(c.to_ascii_lowercase());
        } else {
            out.push(*c);
        }
    }
    out
}

fn parse_model(source: &str) -> Model {
    let mut model = Model::default();
    let lines: Vec<&str> = source.lines().collect();
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index];
        if let Some(rest) = line.strip_prefix("pub struct ") {
            if let Some(name) = rest.strip_suffix(" {") {
                let mut fields = Vec::new();
                let mut flatten = false;
                index += 1;
                while index < lines.len() && lines[index] != "}" {
                    let field_line = lines[index];
                    if field_line.trim() == "#[serde(flatten)]" {
                        flatten = true;
                    } else if let Some(body) = field_line
                        .strip_prefix("    pub ")
                        .and_then(|value| value.strip_suffix(','))
                    {
                        if let Some((name, ty)) = body.split_once(": ") {
                            let name = name.strip_prefix("r#").unwrap_or(name);
                            fields.push((name.to_string(), ty.to_string(), flatten));
                        }
                        flatten = false;
                    }
                    index += 1;
                }
                model.structs.insert(name.to_string(), fields);
            }
        } else if let Some(rest) = line.strip_prefix("pub enum ") {
            if let Some(name) = rest.strip_suffix(" {") {
                let mut variants = Vec::new();
                index += 1;
                while index < lines.len() && lines[index] != "}" {
                    if let Some(variant) = lines[index]
                        .strip_prefix("    ")
                        .and_then(|value| value.strip_suffix(','))
                    {
                        if !variant.is_empty() && variant.chars().all(|c| c.is_ascii_alphanumeric())
                        {
                            variants.push(snake_case(variant));
                        }
                    }
                    index += 1;
                }
                model.enums.insert(name.to_string(), variants);
            }
        }
        index += 1;
    }
    model
}

fn strip_collections(ty: &str) -> String {
    ty.strip_prefix("std::collections::")
        .unwrap_or(ty)
        .to_string()
}

fn option_inner(ty: &str) -> Option<&str> {
    ty.strip_prefix("Option<").and_then(|v| v.strip_suffix('>'))
}

fn vec_inner(ty: &str) -> Option<&str> {
    ty.strip_prefix("Vec<").and_then(|v| v.strip_suffix('>'))
}

fn map_inner(ty: &str) -> Option<&str> {
    ty.strip_prefix("BTreeMap<String, ")
        .and_then(|v| v.strip_suffix('>'))
}

fn collect(model: &Model, ty: &str, path: &str, optional: bool, out: &mut Vec<SchemaField>) {
    let name = strip_collections(ty);
    if let Some(inner) = option_inner(&name) {
        return collect(model, inner, path, true, out);
    }
    if let Some(inner) = map_inner(&name) {
        let next = if path.is_empty() {
            "*".to_string()
        } else {
            format!("{path}.*")
        };
        return collect(model, inner, &next, optional, out);
    }
    if let Some(inner) = vec_inner(&name) {
        if model.structs.contains_key(inner) {
            let next = format!("{path}[]");
            return collect(model, inner, &next, optional, out);
        }
    }
    if let Some(fields) = model.structs.get(&name) {
        for (field, field_type, flatten) in fields {
            if *flatten {
                collect(model, field_type, path, false, out);
            } else {
                let next = if path.is_empty() {
                    field.clone()
                } else {
                    format!("{path}.{field}")
                };
                collect(model, field_type, &next, false, out);
            }
        }
        return;
    }
    out.push(SchemaField {
        path: path.to_string(),
        r#type: name.clone(),
        optional,
        variants: model.enums.get(&name).cloned(),
    });
}

fn fields_for(source: &str, root: &str, atomic: &[&str]) -> Vec<SchemaField> {
    let model = parse_model(source);
    let mut out = Vec::new();
    collect(&model, root, "", false, &mut out);
    let atomic: BTreeSet<&str> = atomic.iter().copied().collect();
    out.into_iter()
        .filter(|field| !atomic.contains(field.path.as_str()))
        .collect()
}

/// JSON object `{ "theme": [...], "screens": [...] }` with every field,
/// type, optional flag and enum variants, generated from the Rust structs.
pub fn settings_field_schema_json() -> String {
    let theme = fields_for(include_str!("theme.rs"), "Theme", &["theme_version"]);
    let screens = fields_for(include_str!("screens.rs"), "Screens", &["screens_version"]);
    serde_json::to_string(&serde_json::json!({
        "theme": theme,
        "screens": screens,
    }))
    .unwrap_or_else(|_| "{}".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_contains_theme_and_screens_fields() {
        let value: serde_json::Value = serde_json::from_str(&settings_field_schema_json()).unwrap();
        assert!(value["theme"].as_array().unwrap().len() > 900);
        assert!(value["screens"].as_array().unwrap().len() > 20);
        assert!(value["theme"]
            .as_array()
            .unwrap()
            .iter()
            .any(|field| field["path"] == "hotspots.highlight.glow"));
    }
}
