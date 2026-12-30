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

fn ogg_left_samples(ogg: &[u8]) -> Vec<f32> {
    let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(ogg.to_vec())).unwrap();
    let mut out = Vec::new();
    while let Some(packet) = reader.read_dec_packet().unwrap() {
        if let Some(left) = packet.first() {
            out.extend(left.iter().map(|&sample| sample as f32 / 32_768.0));
        }
    }
    out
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
    let mut files = tiny_project(Some("assets/audio/mono_mpeg1_44100.mp3"), "Hello");
    let mp3 = std::fs::read(fixture("mono_mpeg1_44100.mp3")).unwrap();
    files.insert("assets/audio/mono_mpeg1_44100.mp3".into(), mp3);

    let bytes = pack_project(files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    // The MP3 is gone, replaced by an OGG.
    assert!(!bundle.paths().any(|path| path.ends_with(".mp3")));
    let ogg = bundle
        .asset("assets/audio/mono_mpeg1_44100.ogg")
        .expect("ogg present")
        .unwrap();
    assert!(ogg.starts_with(b"OggS"));

    // The scene now points at the OGG.
    let scene = bundle.project().scene("s").unwrap();
    assert!(matches!(
        &scene.steps[0],
        Step::Sound { asset, .. } if asset == "assets/audio/mono_mpeg1_44100.ogg"
    ));

    // ...and the OGG decodes fully at the real clip length (~0.69 s, gapless
    // LAME delay/padding and the metadata frame trimmed).
    let (channels, rate, seconds) = ogg_stats(&ogg);
    assert_eq!(channels, 1);
    assert_eq!(rate, 44_100);
    assert!(
        (seconds - 0.6875).abs() <= 0.02,
        "decoded {seconds:.3}s, expected 0.688s ±0.02s"
    );
}

#[test]
fn real_cc0_stereo_and_mpeg2_mp3_fixtures_transcode_with_channel_rate_and_duration() {
    // All three fixtures come from the real CC0 recording "Completion Sound"
    // (source and licence in fixtures/ASSETS.md): 0.6875 s after gapless
    // trimming (LAME delay/padding and the Xing/Info metadata frame removed).
    let cases = [
        ("stereo_mpeg1_44100.mp3", 44_100, 0.6875),
        ("mpeg2_stereo_22050.mp3", 22_050, 0.6875),
        ("mpeg25_stereo_11025.mp3", 11_025, 0.6875),
    ];
    for (fixture_name, expected_rate, expected_seconds) in cases {
        let mp3 = std::fs::read(fixture(fixture_name)).unwrap();
        assert!(mp3.len() < 100_000, "{fixture_name} must stay under 100 KB");
        let stem = fixture_name.trim_end_matches(".mp3");
        let input_path = format!("assets/audio/{stem}.mp3");
        let output_path = format!("assets/audio/{stem}.ogg");
        let mut files = tiny_project(Some(&input_path), "Hello");
        files.insert(input_path.clone(), mp3);

        let bytes = pack_project(files).unwrap();
        let bundle = Bundle::open(&bytes).unwrap();
        assert!(
            !bundle.paths().any(|path| path.ends_with(".mp3")),
            "{fixture_name}"
        );
        let ogg = bundle.asset(&output_path).unwrap().unwrap();
        assert!(ogg.starts_with(b"OggS"), "{fixture_name}");

        let scene = bundle.project().scene("s").unwrap();
        assert!(
            matches!(&scene.steps[0], Step::Sound { asset, .. } if asset == &output_path),
            "{fixture_name}: path not rewritten"
        );
        let (channels, rate, seconds) = ogg_stats(&ogg);
        assert_eq!(channels, 2, "{fixture_name}: stereo preserved");
        assert_eq!(rate, expected_rate, "{fixture_name}: sample rate preserved");
        assert!(
            (seconds - expected_seconds).abs() <= 0.02,
            "{fixture_name}: decoded {seconds:.3}s, expected {expected_seconds:.3}s ±0.02s"
        );
    }
}

#[test]
fn gapless_trim_starts_at_the_real_signal_not_decoder_silence() {
    // Use the fixture with a real original LAME Info tag.
    let mp3 = std::fs::read(fixture("stereo_mpeg1_44100.mp3")).unwrap();
    let mut files = tiny_project(Some("assets/audio/stereo_mpeg1_44100.mp3"), "Hello");
    files.insert("assets/audio/stereo_mpeg1_44100.mp3".into(), mp3.clone());
    let bundle = Bundle::open(&pack_project(files).unwrap()).unwrap();
    let ogg = bundle
        .asset("assets/audio/stereo_mpeg1_44100.ogg")
        .unwrap()
        .unwrap();
    let ogg_samples = ogg_left_samples(&ogg);

    // Raw puremp3 decode includes the metadata frame, LAME encoder delay and
    // the 529-sample Layer III decoder delay.
    let mut decoder = puremp3::Mp3Decoder::new(&mp3[..]);
    let mut raw_left = Vec::new();
    while let Ok(frame) = decoder.next_frame() {
        raw_left.extend_from_slice(&frame.samples[0][..frame.num_samples]);
    }
    assert_eq!(raw_left.len(), 29 * 1152);
    let tag_frame = 1152;
    let encoder_delay = 576;
    let start = tag_frame + encoder_delay + 529;
    let rms = |samples: &[f32]| {
        (samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32).sqrt()
    };
    let silence = rms(&raw_left[tag_frame + encoder_delay..start]);
    assert!(
        silence < 1e-3,
        "expected decoder-delay silence, got {silence}"
    );
    // The chime's attack starts a few hundred samples into the clip; over the
    // first 1024 samples the correctly trimmed clip has clear signal, while
    // the old start (529 samples early) would still be silent there.
    let window = 1024;
    let expected = rms(&raw_left[start..start + window]);
    let shifted_early =
        rms(&raw_left[tag_frame + encoder_delay..tag_frame + encoder_delay + window]);
    assert!(
        expected > 0.01 && shifted_early < expected * 0.5,
        "expected attack inside first {window} samples (expected={expected}, early={shifted_early})"
    );
    let got = rms(&ogg_samples[..window]);
    assert!(
        got > expected * 0.25,
        "OGG starts with decoder silence: first {window} samples rms={got}, expected ~{expected} (529-sample shift?)"
    );
}

#[test]
fn untagged_mp3_still_converts_with_the_529_sample_fallback_delay() {
    // Corrupt the Info magic so the fixture behaves like an MP3 without a
    // LAME/Xing tag: the first frame is then decoded as audio (29 frames) and
    // only the standard 529-sample decoder delay is trimmed from the start.
    let mut mp3 = std::fs::read(fixture("stereo_mpeg1_44100.mp3")).unwrap();
    mp3[36..40].copy_from_slice(b"JUNK");
    let mut files = tiny_project(Some("assets/audio/untagged.mp3"), "Hello");
    files.insert("assets/audio/untagged.mp3".into(), mp3);
    let bundle = Bundle::open(&pack_project(files).unwrap()).unwrap();
    let ogg = bundle.asset("assets/audio/untagged.ogg").unwrap().unwrap();
    let (channels, rate, seconds) = ogg_stats(&ogg);
    assert_eq!((channels, rate), (2, 44_100));
    let expected = (29.0 * 1152.0 - 529.0) / 44_100.0;
    assert!(
        (seconds - expected).abs() <= 0.02,
        "decoded {seconds:.3}s, expected {expected:.3}s ±0.02s"
    );
}

#[test]
fn mp3_with_id3_tags_transcodes_in_debug_and_release() {
    let base = std::fs::read(fixture("mono_mpeg1_44100.mp3")).unwrap();
    let v1 = id3v1_tag();
    let v2 = id3v2_tag(4096);
    let variants: Vec<(&str, Vec<u8>)> = vec![
        ("only ID3v1", [base.clone(), v1.clone()].concat()),
        ("only ID3v2", [v2.clone(), base.clone()].concat()),
        ("both tags", [v2, base.clone(), v1].concat()),
    ];

    for (name, tagged) in variants {
        let mut files = tiny_project(Some("assets/audio/mono_mpeg1_44100.mp3"), "Hello");
        files.insert("assets/audio/mono_mpeg1_44100.mp3".into(), tagged);
        let bundle = Bundle::open(&pack_project(files).unwrap()).unwrap();

        assert!(!bundle.paths().any(|path| path.ends_with(".mp3")), "{name}");
        let ogg = bundle
            .asset("assets/audio/mono_mpeg1_44100.ogg")
            .unwrap()
            .unwrap_or_else(|| panic!("{name}: no ogg"));
        let (channels, rate, seconds) = ogg_stats(&ogg);
        assert_eq!(channels, 1, "{name}");
        assert_eq!(rate, 44_100, "{name}");
        assert!(
            (seconds - 0.6875).abs() <= 0.02,
            "{name}: decoded {seconds:.3}s, expected 0.688s ±0.02s"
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
            preview: false,
            ..Default::default()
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
            preview: false,
            ..Default::default()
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
            preview: false,
            ..Default::default()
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

/// The frame of the examples' dialogue box shows the box colour in its whole
/// middle: a round hole became a ragged oval once stretched (#7auctwe3).
#[test]
fn the_examples_box_frame_is_clear_in_its_whole_middle() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    for project in ["demo", "tutorial/en", "tutorial/ru"] {
        let path = root.join(project).join("assets/images/theme_panel.png");
        let picture = image::open(&path).unwrap().to_rgba8();
        assert_eq!(picture.dimensions(), (384, 384), "{project}");
        // Its slice margins are 24 units of 4 pixels.
        for (x, y, pixel) in picture.enumerate_pixels() {
            if (96..288).contains(&x) && (96..288).contains(&y) {
                assert_eq!(pixel[3], 0, "{project} at {x},{y}");
            }
        }
    }
}
