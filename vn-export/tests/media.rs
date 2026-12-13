//! Media pipeline tests: MP3→OGG transcoding and font subsetting inside a bundle.

use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::PathBuf;

use vn_core::Step;
use vn_export::{
    pack_project, pack_project_with, Bundle, BundleError, PackOptions, FONT_LICENSE_PATH, FONT_PATH,
};

fn spike_asset(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-player/assets/spike")
        .join(name)
}

fn tiny_project(audio_path: Option<&str>, line: &str) -> BTreeMap<String, Vec<u8>> {
    let mut steps = Vec::new();
    if let Some(audio_path) = audio_path {
        steps.push(format!(r#"{{"type": "sound", "asset": "{audio_path}"}}"#));
    }
    steps.push(format!(r#"{{"type": "line", "text": "{line}"}}"#));

    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":1,"title":"Media","start_scene":"s"}"#.to_vec(),
    );
    files.insert(
        "scenes/s.json".into(),
        format!(
            r#"{{
                "id": "s", "title": "S", "graph_pos": {{"x": 0.0, "y": 0.0}},
                "steps": [{}],
                "exit": {{"type": "end"}}
            }}"#,
            steps.join(",")
        )
        .into_bytes(),
    );
    files
}

#[test]
fn mp3_is_transcoded_to_a_decodable_ogg_and_paths_are_rewritten() {
    let mut files = tiny_project(Some("assets/audio/tone.mp3"), "Hello");
    let mp3 = std::fs::read(spike_asset("tone.mp3")).unwrap();
    files.insert("assets/audio/tone.mp3".into(), mp3);

    let bytes = pack_project(files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    // The MP3 is gone, replaced by an OGG.
    assert!(!bundle.paths().any(|path| path.ends_with(".mp3")));
    let ogg = bundle.asset("assets/audio/tone.ogg").expect("ogg present");
    assert!(ogg.starts_with(b"OggS"));

    // The scene now points at the OGG.
    let scene = bundle.project().scene("s").unwrap();
    assert!(matches!(
        &scene.steps[0],
        Step::Sound { asset } if asset == "assets/audio/tone.ogg"
    ));

    // ...and the OGG decodes fully, matching the source duration (~1.218 s).
    let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(ogg.to_vec())).unwrap();
    let rate = reader.ident_hdr.audio_sample_rate as f64;
    assert_eq!(rate, 44_100.0);
    assert_eq!(reader.ident_hdr.audio_channels, 1);
    let mut frames = 0u64;
    while let Some(packet) = reader.read_dec_packet().unwrap() {
        frames += packet.first().map_or(0, Vec::len) as u64;
    }
    let seconds = frames as f64 / rate;
    assert!(
        (seconds - 1.218).abs() < 0.1,
        "decoded {seconds:.3}s, expected ~1.218s"
    );
}

#[test]
fn font_is_subset_shipped_with_its_licence() {
    let font = std::fs::read(spike_asset("NotoSansCJKsc-spike-subset.otf")).unwrap();
    let license = std::fs::read(spike_asset("OFL.txt")).unwrap();
    let files = tiny_project(None, "Привет 你好");

    let bytes = pack_project_with(
        files,
        PackOptions {
            font: Some(&font),
            font_license: Some(&license),
        },
    )
    .unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    let subset = bundle.asset(FONT_PATH).expect("subset font in bundle");
    assert!(!subset.is_empty() && subset.len() < font.len());
    assert!(bundle.asset(FONT_LICENSE_PATH).is_some());
    // Still a parseable OpenType font with cmap entries for the project text.
    use read_fonts::TableProvider;
    let font_ref = read_fonts::FontRef::new(subset).unwrap();
    let cmap = font_ref.cmap().unwrap();
    for character in "Привет你好AЖ。Save".chars() {
        assert!(
            cmap.map_codepoint(character).is_some(),
            "subset cmap is missing {character:?}"
        );
    }
}

#[test]
fn embedding_a_font_requires_its_licence() {
    let font = std::fs::read(spike_asset("NotoSansCJKsc-spike-subset.otf")).unwrap();
    let files = tiny_project(None, "Hello");
    let error = pack_project_with(
        files,
        PackOptions {
            font: Some(&font),
            font_license: None,
        },
    )
    .unwrap_err();
    assert!(matches!(
        error,
        BundleError::Media { ref path, .. } if path == FONT_LICENSE_PATH
    ));
}
