use std::path::Path;

fn permissions(file: &str) -> Vec<String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("capabilities")
        .join(file);
    let value: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut permissions: Vec<String> = value["permissions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|permission| permission.as_str().unwrap().to_string())
        .collect();
    permissions.sort();
    permissions
}

#[test]
fn preview_window_only_gets_the_bridge_commands() {
    assert_eq!(
        permissions("preview.json"),
        [
            "allow-preview-error",
            "allow-preview-stuck",
            "allow-preview-warning"
        ]
    );
}

#[test]
fn main_window_gets_every_registered_command() {
    let lib =
        std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs")).unwrap();
    let handler = lib
        .split("tauri::generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split(']').next())
        .unwrap();
    let registered: Vec<String> = handler
        .split(',')
        .filter_map(|item| item.trim().strip_prefix("commands::"))
        .map(|command| format!("allow-{}", command.replace('_', "-")))
        .collect();
    let main = permissions("default.json");
    for command in registered {
        assert!(
            main.contains(&command),
            "main capability is missing {command}"
        );
    }
}
