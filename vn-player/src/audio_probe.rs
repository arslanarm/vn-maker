//! Native audio validation before sound bytes reach quad-snd/audrey.
//!
//! `quad-snd` calls `audrey::Reader::new(...).unwrap()` and
//! `samples().map(Result::unwrap)`, so an unrecognised or corrupt file panics
//! the whole player. We fully decode the bytes first with the same decoders
//! audrey uses (lewton for OGG Vorbis, hound for WAV); on any error the player
//! logs and skips the file instead of crashing.
//!
//! Native only: the web build lets the browser decode (and MP3 is valid there).

use std::io::Cursor;

/// Check that `bytes` is audio this platform can decode. `Ok(())` means
/// `load_sound_from_bytes` should not panic; `Err` carries a readable reason.
pub fn probe(path: &str, bytes: &[u8]) -> Result<(), String> {
    match crate::audio::extension(path).as_deref() {
        Some("ogg") | Some("oga") => probe_ogg(bytes),
        Some("wav") | Some("wave") => probe_wav(bytes),
        Some("mp3") => Err("MP3 is not supported on this platform (convert it to OGG)".into()),
        Some(other) => Err(format!("unsupported audio format `.{other}`")),
        None => Err("not an audio file".into()),
    }
}

fn probe_ogg(bytes: &[u8]) -> Result<(), String> {
    let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(bytes))
        .map_err(|error| format!("invalid OGG: {error}"))?;
    while reader
        .read_dec_packet()
        .map_err(|error| format!("invalid OGG: {error}"))?
        .is_some()
    {}
    Ok(())
}

fn probe_wav(bytes: &[u8]) -> Result<(), String> {
    let mut reader = hound::WavReader::new(Cursor::new(bytes))
        .map_err(|error| format!("invalid WAV: {error}"))?;
    let format = reader.spec().sample_format;
    match format {
        hound::SampleFormat::Int => {
            for sample in reader.samples::<i32>() {
                sample.map_err(|error| format!("invalid WAV: {error}"))?;
            }
        }
        hound::SampleFormat::Float => {
            for sample in reader.samples::<f32>() {
                sample.map_err(|error| format!("invalid WAV: {error}"))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiny_wav() -> Vec<u8> {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 8000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut writer = hound::WavWriter::new(&mut cursor, spec).unwrap();
            for sample in [0i16, 1000, -1000, 0] {
                writer.write_sample(sample).unwrap();
            }
            writer.finalize().unwrap();
        }
        cursor.into_inner()
    }

    #[test]
    fn valid_wav_probes_ok() {
        assert_eq!(probe("assets/audio/tone.wav", &tiny_wav()), Ok(()));
    }

    #[test]
    fn garbage_wav_is_rejected() {
        assert!(probe("assets/audio/bad.wav", b"not a wav at all").is_err());
    }

    #[test]
    fn garbage_ogg_is_rejected() {
        assert!(probe("assets/audio/bad.ogg", b"not an ogg at all").is_err());
    }

    #[test]
    fn mp3_is_rejected_on_native() {
        assert!(probe("assets/audio/song.mp3", b"ID3...").is_err());
    }
}
