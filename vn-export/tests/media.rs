//! Media pipeline tests: MP3→OGG transcoding and font subsetting inside a bundle.

use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::PathBuf;

use vn_core::Step;
use vn_export::{
    pack_project, pack_project_with, Bundle, BundleError, PackOptions, FONT_LICENSE_PATH, FONT_PATH,
};

fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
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

fn ogg_stats(ogg: &[u8]) -> (u8, u32, f64) {
    let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(ogg.to_vec())).unwrap();
    let rate = reader.ident_hdr.audio_sample_rate;
    let channels = reader.ident_hdr.audio_channels;
    let mut frames = 0u64;
    while let Some(packet) = reader.read_dec_packet().unwrap() {
        frames += packet.first().map_or(0, Vec::len) as u64;
    }
    (channels, rate, frames as f64 / rate as f64)
}

fn id3v1_tag() -> Vec<u8> {
    let mut tag = b"TAG".to_vec();
    tag.resize(128, 0);
    tag
}

fn id3v2_tag(payload_len: usize) -> Vec<u8> {
    let mut tag = vec![b'I', b'D', b'3', 4, 0, 0];
    let size = payload_len as u32;
    tag.push(((size >> 21) & 0x7f) as u8);
    tag.push(((size >> 14) & 0x7f) as u8);
    tag.push(((size >> 7) & 0x7f) as u8);
    tag.push((size & 0x7f) as u8);
    tag.resize(10 + payload_len, 0);
    tag
}

#[test]
fn mp3_is_transcoded_to_a_decodable_ogg_and_paths_are_rewritten() {
    let mut files = tiny_project(Some("assets/audio/tone.mp3"), "Hello");
    let mp3 = std::fs::read(fixture("tone.mp3")).unwrap();
    files.insert("assets/audio/tone.mp3".into(), mp3);

    let bytes = pack_project(files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    // The MP3 is gone, replaced by an OGG.
    assert!(!bundle.paths().any(|path| path.ends_with(".mp3")));
    let ogg = bundle
        .asset("assets/audio/tone.ogg")
        .expect("ogg present")
        .unwrap();
    assert!(ogg.starts_with(b"OggS"));

    // The scene now points at the OGG.
    let scene = bundle.project().scene("s").unwrap();
    assert!(matches!(
        &scene.steps[0],
        Step::Sound { asset, .. } if asset == "assets/audio/tone.ogg"
    ));

    // ...and the OGG decodes fully, matching the source duration (~1.218 s).
    let (channels, rate, seconds) = ogg_stats(&ogg);
    assert_eq!(channels, 1);
    assert_eq!(rate, 44_100);
    assert!(
        (seconds - 1.218).abs() < 0.1,
        "decoded {seconds:.3}s, expected ~1.218s"
    );
}

#[test]
fn mp3_with_id3_tags_transcodes_in_debug_and_release() {
    let base = std::fs::read(fixture("tone.mp3")).unwrap();
    let v1 = id3v1_tag();
    let v2 = id3v2_tag(4096);
    let variants: Vec<(&str, Vec<u8>)> = vec![
        ("only ID3v1", [base.clone(), v1.clone()].concat()),
        ("only ID3v2", [v2.clone(), base.clone()].concat()),
        ("both tags", [v2, base.clone(), v1].concat()),
    ];

    for (name, tagged) in variants {
        let mut files = tiny_project(Some("assets/audio/tone.mp3"), "Hello");
        files.insert("assets/audio/tone.mp3".into(), tagged);
        let bundle = Bundle::open(&pack_project(files).unwrap()).unwrap();

        assert!(!bundle.paths().any(|path| path.ends_with(".mp3")), "{name}");
        let ogg = bundle
            .asset("assets/audio/tone.ogg")
            .unwrap()
            .unwrap_or_else(|| panic!("{name}: no ogg"));
        let (channels, rate, seconds) = ogg_stats(&ogg);
        assert_eq!(channels, 1, "{name}");
        assert_eq!(rate, 44_100, "{name}");
        assert!(
            (seconds - 1.218).abs() < 0.1,
            "{name}: decoded {seconds:.3}s, expected ~1.218s"
        );
    }
}

fn player_font(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-player/assets/font")
        .join(name)
}

#[test]
fn font_is_subset_shipped_with_its_licence() {
    let font = std::fs::read(fixture("NotoSansCJKsc-spike-subset.otf")).unwrap();
    let license = std::fs::read(fixture("OFL.txt")).unwrap();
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

    let subset = bundle
        .asset(FONT_PATH)
        .expect("subset font in bundle")
        .unwrap();
    assert!(!subset.is_empty() && subset.len() < font.len());
    assert!(bundle.asset(FONT_LICENSE_PATH).unwrap().is_some());
    // Still a parseable OpenType font with cmap entries for the project text.
    use read_fonts::TableProvider;
    let font_ref = read_fonts::FontRef::new(&subset).unwrap();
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
    let font = std::fs::read(fixture("NotoSansCJKsc-spike-subset.otf")).unwrap();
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

#[test]
fn demo_bundle_font_covers_all_project_text() {
    use read_fonts::TableProvider;

    let font = std::fs::read(player_font("NotoSansCJKsc-subset.otf")).unwrap();
    let license = std::fs::read(player_font("OFL.txt")).unwrap();
    let demo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");

    let bytes = vn_export::pack_project_dir_with(
        &demo,
        PackOptions {
            font: Some(&font),
            font_license: Some(&license),
        },
    )
    .unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    let subset = bundle
        .asset(FONT_PATH)
        .expect("demo bundle has a font")
        .unwrap();
    let font_ref = read_fonts::FontRef::new(&subset).unwrap();
    let cmap = font_ref.cmap().unwrap();

    let text = vn_export::collect_font_text(bundle.project());
    // Sanity: the demo really does exercise Unicode now.
    assert!(text.contains('Ж') || text.contains('П'));
    assert!(text.contains('你') && text.contains('世'));
    for character in text.chars().filter(|c| !c.is_control()) {
        assert!(
            cmap.map_codepoint(character).is_some(),
            "subset font is missing {character:?} (U+{:04X})",
            character as u32
        );
    }
}
