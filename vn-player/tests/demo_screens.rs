//! Pack `examples/demo` as-is and verify the player-facing bundle exposes the
//! full screens content (splash/help/credits/extras_order/jukebox/achievements).
//!
//! Manual equivalent:
//!   cargo run -p vn-export --example pack -- examples/demo dist/screens-demo.vnb

use std::path::PathBuf;

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

#[test]
fn demo_screens_pack_for_the_player() {
    let root = demo_root();
    let live = std::fs::read_to_string(root.join("screens.json")).unwrap();
    let live_screens = vn_core::screens::Screens::from_json(&live).unwrap();
    assert!(!live_screens.splash.is_empty());
    assert_eq!(live_screens.help.len(), 2);
    assert!(!live_screens.credits.is_empty());
    assert_eq!(live_screens.jukebox.tracks.len(), 2);
    assert!(live_screens
        .jukebox
        .tracks
        .iter()
        .any(|track| track.requires_achievement.is_some()));
    assert_eq!(
        live_screens.extras_order.as_deref(),
        Some(
            [
                "jukebox".to_string(),
                "achievements".to_string(),
                "credits".to_string()
            ]
            .as_slice()
        )
    );
    assert_eq!(live_screens.achievements.len(), 3);
    assert_eq!(
        vn_player::SUPPORTED_SCREENS_VERSION,
        1,
        "player declares screens v1"
    );

    let packed = vn_export::pack_project_dir(&root).expect("demo packs as-is");
    let bundle = vn_core::bundle::Bundle::open(&packed).expect("bundle opens");
    let screens = bundle.screens().expect("bundle carries screens.json");
    let mut expected = live_screens.clone();
    // The pack pipeline transcodes the demo MP3 (chime.mp3 → chime.ogg) and
    // rewrites the Jukebox track path to the packed OGG.
    expected.jukebox.tracks[1].asset = "assets/audio/chime.ogg".into();
    assert_eq!(screens, &expected);
    assert_eq!(screens.jukebox.tracks.len(), 2);
    assert!(bundle.asset("assets/audio/chime.ogg").unwrap().is_some());
    assert!(bundle.asset("assets/audio/chime.mp3").unwrap().is_none());
}
