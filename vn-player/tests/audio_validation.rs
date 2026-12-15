//! Headless runner rejects unplayable audio instead of reporting success.

use std::collections::BTreeMap;

use vn_core::bundle::Bundle;
use vn_player::headless::run;

fn project_with_audio(path: &str, bytes: &[u8]) -> Bundle {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":1,"title":"Audio","start_scene":"s"}"#.to_vec(),
    );
    files.insert(
        "scenes/s.json".into(),
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
                {{"type":"music","asset":"{path}","loop":true}},
                {{"type":"line","text":"hello"}}
            ],"exit":{{"type":"end"}}}}"#
        )
        .into_bytes(),
    );
    files.insert(path.into(), bytes.to_vec());

    let packed = vn_core::bundle::pack(&files).expect("project packs");
    Bundle::open(&packed).expect("bundle opens")
}

fn player_audio_fixture(name: &str) -> Vec<u8> {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-export/tests/fixtures")
        .join(name);
    std::fs::read(&path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()))
}

#[test]
fn exported_mp3_fixtures_load_in_the_native_headless_audio_path() {
    let fixture_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-export/tests/fixtures");
    let mut fixtures: Vec<String> = std::fs::read_dir(&fixture_dir)
        .expect("read fixture dir")
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".mp3"))
        .collect();
    fixtures.sort();
    assert!(!fixtures.is_empty(), "no MP3 fixtures found");
    for fixture in fixtures {
        let stem = fixture.trim_end_matches(".mp3");
        let mp3_path = format!("assets/audio/{stem}.mp3");
        let ogg_path = format!("assets/audio/{stem}.ogg");
        let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            br#"{"format_version":1,"title":"Audio","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".into(),
            format!(
                r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
                    {{"type":"music","asset":"{mp3_path}","loop":true}},
                    {{"type":"line","text":"hello"}}
                ],"exit":{{"type":"end"}}}}"#
            )
            .into_bytes(),
        );
        files.insert(mp3_path.clone(), player_audio_fixture(&fixture));

        let packed = vn_export::pack_project(files).expect("project packs");
        let bundle = Bundle::open(&packed).expect("bundle opens");
        assert!(
            !bundle.paths().any(|path| path.ends_with(".mp3")),
            "{fixture}"
        );
        assert!(bundle.asset(&ogg_path).unwrap().is_some(), "{fixture}");
        let report =
            run(&bundle, None, &[]).expect("headless runner accepts the transcoded OGG");
        assert_eq!(
            report.outcome,
            vn_player::headless::Outcome::End,
            "{fixture}"
        );
    }
}

#[test]
fn corrupt_wav_fails_headless_playback() {
    let bundle = project_with_audio("assets/audio/bad.wav", b"this is not a wav file");
    let error = run(&bundle, None, &[]).expect_err("corrupt audio must not pass");
    assert!(
        error.contains("assets/audio/bad.wav") && error.contains("cannot be played"),
        "unexpected error: {error}"
    );
}

#[test]
fn corrupt_ogg_fails_headless_playback() {
    let bundle = project_with_audio("assets/audio/bad.ogg", b"this is not an ogg file");
    let error = run(&bundle, None, &[]).expect_err("corrupt audio must not pass");
    assert!(
        error.contains("assets/audio/bad.ogg"),
        "unexpected: {error}"
    );
}

#[test]
fn mp3_is_refused_on_native() {
    let bundle = project_with_audio("assets/audio/song.mp3", b"ID3 not really mp3");
    let error = run(&bundle, None, &[]).expect_err("MP3 must be refused natively");
    assert!(error.contains("MP3"), "unexpected: {error}");
}
