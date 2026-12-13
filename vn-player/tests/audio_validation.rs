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
