//! `vn-player` executable: plays a packed `game.vnb` game.
//!
//! Native: takes an optional path to `game.vnb` (default: next to the
//! executable, else the current directory). Web: fetches `game.vnb` next to
//! `index.html`. `--headless` runs the story without a window (tests / CI).

// Release Windows builds are GUI apps: no console window pops up for players.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(feature = "runtime")]
fn main() {
    let args = match Args::parse(std::env::args().skip(1)) {
        Ok(args) => args,
        Err(message) => {
            eprintln!("{message}");
            eprintln!();
            print_help();
            std::process::exit(2);
        }
    };

    #[cfg(not(target_arch = "wasm32"))]
    {
        if args.headless {
            match run_headless(&args) {
                Ok(code) => std::process::exit(code),
                Err(message) => {
                    eprintln!("error: {message}");
                    std::process::exit(1);
                }
            }
        }

        let bytes = match load_bundle_native(args.bundle.as_deref()) {
            Ok(bytes) => std::sync::Arc::new(bytes),
            Err(message) => {
                eprintln!("error: {message}");
                std::process::exit(1);
            }
        };
        // The window is created before the runtime opens the bundle: read the
        // title/icon from it (theme `screen.window_title` / `screen.icon`).
        let (title, icon) = window_settings(&bytes);
        macroquad::Window::from_config(
            window_conf(title, icon),
            vn_player::runtime::run_native(bytes, args.start_scene),
        );
    }

    #[cfg(target_arch = "wasm32")]
    {
        let _ = &args.bundle;
        // The web page title/favicon come from the exported index.html.
        macroquad::Window::from_config(
            window_conf("VN-Maker".to_string(), None),
            vn_player::runtime::run_web(args.start_scene),
        );
    }
}

#[cfg(not(feature = "runtime"))]
fn main() {
    println!(
        "vn-player {}: build with `--features runtime` to play a game",
        vn_player::VERSION
    );
}

#[cfg(feature = "runtime")]
#[allow(dead_code)]
struct Args {
    /// Path to `game.vnb` (native only).
    bundle: Option<String>,
    /// Start at this scene instead of `start_scene` (editor "play from here").
    start_scene: Option<String>,
    /// Run without a window and print the event trace.
    headless: bool,
    /// Choice indices to pick in order in headless mode.
    choices: Vec<usize>,
}

#[cfg(feature = "runtime")]
impl Args {
    fn parse(mut args: impl Iterator<Item = String>) -> Result<Self, String> {
        let mut parsed = Args {
            bundle: None,
            start_scene: None,
            headless: false,
            choices: Vec::new(),
        };
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--headless" => parsed.headless = true,
                "--start-scene" => {
                    parsed.start_scene = Some(args.next().ok_or("--start-scene needs a scene id")?);
                }
                "--choices" => {
                    let value = args.next().ok_or("--choices needs a value like 0,1,0")?;
                    parsed.choices = parse_choices(&value)?;
                }
                "--bundle" => {
                    parsed.bundle = Some(args.next().ok_or("--bundle needs a path")?);
                }
                "--help" | "-h" => {
                    print_help();
                    std::process::exit(0);
                }
                other if other.starts_with("--") => {
                    return Err(format!("unknown option `{other}`"));
                }
                other => {
                    if parsed.bundle.is_some() {
                        return Err(format!("unexpected extra argument `{other}`"));
                    }
                    parsed.bundle = Some(other.to_string());
                }
            }
        }
        Ok(parsed)
    }
}

#[cfg(feature = "runtime")]
fn parse_choices(value: &str) -> Result<Vec<usize>, String> {
    let mut choices = Vec::new();
    for part in value.split(',') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let index: usize = part
            .parse()
            .map_err(|_| format!("`{part}` is not a choice number"))?;
        choices.push(index);
    }
    Ok(choices)
}

#[cfg(feature = "runtime")]
fn print_help() {
    println!(
        "vn-player {} — play a VN-Maker game\n\
         \n\
         Usage: vn-player [game.vnb] [options]\n\
         \n\
         Options:\n\
           --bundle <path>      path to game.vnb (default: next to the executable)\n\
           --start-scene <id>   start at a scene (editor preview)\n\
           --headless           run without a window and print the event trace\n\
           --choices 0,1,...    choices to pick in order (headless only)\n\
           -h, --help           show this help",
        vn_player::VERSION
    );
}

#[cfg(all(feature = "runtime", not(target_arch = "wasm32")))]
fn resolve_bundle_path(explicit: Option<&str>) -> std::path::PathBuf {
    if let Some(path) = explicit {
        return std::path::PathBuf::from(path);
    }
    if let Ok(executable) = std::env::current_exe() {
        if let Some(dir) = executable.parent() {
            let candidate = dir.join("game.vnb");
            if candidate.exists() {
                return candidate;
            }
            // macOS .app bundle: Contents/MacOS/<exe> -> Contents/Resources/game.vnb
            let bundled = dir.join("../Resources/game.vnb");
            if bundled.exists() {
                return bundled;
            }
        }
    }
    std::path::PathBuf::from("game.vnb")
}

#[cfg(all(feature = "runtime", not(target_arch = "wasm32")))]
fn load_bundle_native(explicit: Option<&str>) -> Result<Vec<u8>, String> {
    let path = resolve_bundle_path(explicit);
    std::fs::read(&path).map_err(|error| {
        format!(
            "cannot read game bundle `{}`: {error}\n\
             Pass the path to game.vnb as an argument or run the player next to it.",
            path.display()
        )
    })
}

#[cfg(all(feature = "runtime", not(target_arch = "wasm32")))]
fn run_headless(args: &Args) -> Result<i32, String> {
    use vn_core::bundle::Bundle;
    use vn_player::headless::{run, Outcome};

    let path = resolve_bundle_path(args.bundle.as_deref());
    let bytes = std::fs::read(&path)
        .map_err(|error| format!("cannot read game bundle `{}`: {error}", path.display()))?;
    let bundle = Bundle::open_owned(bytes)
        .map_err(|error| format!("cannot open game bundle `{}`: {error}", path.display()))?;

    let report = run(&bundle, args.start_scene.as_deref(), &args.choices)?;
    for line in &report.trace {
        println!("{line}");
    }
    match report.outcome {
        Outcome::End => {
            println!("ok: reached the end");
            Ok(0)
        }
        Outcome::Stuck(scene) => {
            eprintln!("error: the story got stuck in scene `{scene}`");
            Ok(1)
        }
    }
}

#[cfg(feature = "runtime")]
fn window_conf(
    window_title: String,
    icon: Option<macroquad::miniquad::conf::Icon>,
) -> macroquad::conf::Conf {
    macroquad::conf::Conf {
        miniquad_conf: macroquad::miniquad::conf::Conf {
            window_title,
            window_width: 1280,
            window_height: 720,
            high_dpi: true,
            window_resizable: true,
            icon,
            ..Default::default()
        },
        update_on: Some(macroquad::conf::UpdateTrigger {
            key_down: true,
            mouse_down: true,
            mouse_up: true,
            mouse_motion: true,
            mouse_wheel: true,
            touch: true,
            specific_key: None,
        }),
        ..Default::default()
    }
}

/// The theme's window icon, decoded for the three miniquad icon sizes.
#[cfg(all(feature = "runtime", not(target_arch = "wasm32")))]
fn window_settings(
    bundle_bytes: &std::sync::Arc<Vec<u8>>,
) -> (String, Option<macroquad::miniquad::conf::Icon>) {
    use vn_core::bundle::Bundle;

    match Bundle::open_shared(std::sync::Arc::clone(bundle_bytes)) {
        Ok(bundle) => {
            let theme_title = bundle
                .theme()
                .and_then(|theme| theme.screen.window_title.as_deref())
                .map(str::trim)
                .filter(|title| !title.is_empty());
            let project_title = bundle.project().meta.title.trim();
            let title = theme_title
                .or(if project_title.is_empty() {
                    None
                } else {
                    Some(project_title)
                })
                .unwrap_or("VN-Maker")
                .to_string();
            (title, window_icon(&bundle))
        }
        Err(_) => (vn_player::window_title_from_bundle(bundle_bytes), None),
    }
}

#[cfg(all(feature = "runtime", not(target_arch = "wasm32")))]
fn window_icon(bundle: &vn_core::bundle::Bundle) -> Option<macroquad::miniquad::conf::Icon> {
    let path = bundle.theme()?.screen.icon.as_deref()?;
    let bytes = bundle.asset(path).ok().flatten()?;
    let image = image::load_from_memory(&bytes).ok()?;

    fn channel(image: &image::DynamicImage, size: u32) -> Option<Vec<u8>> {
        let resized = image.resize_exact(size, size, image::imageops::FilterType::Triangle);
        Some(resized.to_rgba8().into_raw())
    }
    fn fixed<const N: usize>(bytes: Vec<u8>) -> Option<[u8; N]> {
        bytes.try_into().ok()
    }

    Some(macroquad::miniquad::conf::Icon {
        small: fixed(channel(&image, 16)?)?,
        medium: fixed(channel(&image, 32)?)?,
        big: fixed(channel(&image, 64)?)?,
    })
}
