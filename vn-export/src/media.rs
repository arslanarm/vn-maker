//! MP3 → OGG Vorbis transcoding for the bundle.
//!
//! Native macroquad (audrey) cannot decode MP3 and panics on it, so the player
//! must never receive MP3. `vn-export` decodes MP3 with `puremp3`
//! (MIT OR CC0-1.0) and encodes Vorbis with `chelys-vorbis`/`chelys-ogg` (MIT),
//! all pure Rust — no C toolchain is needed to cross-build the exporter.

use chelys_ogg::vorbis::Encoder;
use chelys_vorbis::{Config, Rate};
use puremp3::{Channels, Error as Mp3DecodeError, Mp3Decoder};

/// Bitrate preset for exported music/sound (Vorbis quality 0–100).
const VORBIS_QUALITY: u8 = 60;

/// True for a project path with an MP3 extension (case-insensitive).
pub fn is_mp3_path(path: &str) -> bool {
    path.rsplit('.')
        .next()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mp3"))
}

/// `assets/audio/theme.mp3` → `assets/audio/theme.ogg`.
pub fn ogg_path_for(path: &str) -> String {
    match path.rsplit_once('.') {
        Some((stem, _)) => format!("{stem}.ogg"),
        None => format!("{path}.ogg"),
    }
}

/// Decode an MP3 to interleaved Vorbis and wrap it in an OGG container.
pub fn transcode_mp3_to_ogg(mp3: &[u8]) -> Result<Vec<u8>, String> {
    let mut decoder = Mp3Decoder::new(mp3);
    let mut samples: Vec<f32> = Vec::new();
    let mut sample_rate = 0;
    let mut channels = 0usize;

    loop {
        let frame = match decoder.next_frame() {
            Ok(frame) => frame,
            Err(Mp3DecodeError::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(error) => {
                return Err(if samples.is_empty() {
                    "no decodable MP3 frames".to_string()
                } else {
                    format!("MP3 decode failed: {error}")
                });
            }
        };

        let rate = frame.header.sample_rate.hz();
        let frame_channels = match frame.header.channels {
            Channels::Mono => 1,
            _ => 2,
        };
        if sample_rate == 0 {
            sample_rate = rate;
            channels = frame_channels;
        } else if rate != sample_rate || frame_channels != channels {
            return Err("MP3 changes sample rate or channel count mid-stream".into());
        }
        for index in 0..frame.num_samples {
            samples.push(frame.samples[0][index]);
            if frame_channels == 2 {
                samples.push(frame.samples[1][index]);
            }
        }
    }

    if sample_rate == 0 || samples.is_empty() {
        return Err("no decodable MP3 frames".into());
    }

    let config = Config::new(
        sample_rate,
        channels,
        Rate::Quality {
            level: VORBIS_QUALITY,
        },
    );
    let mut encoder = Encoder::new(config, 1).map_err(|error| error.to_string())?;
    let mut ogg = encoder.header_pages().to_vec();
    encoder
        .encode_interleaved(&samples, &mut ogg)
        .map_err(|error| error.to_string())?;
    encoder.finish(&mut ogg);

    if !ogg.starts_with(b"OggS") {
        return Err("Vorbis encoder produced no OGG stream".into());
    }
    Ok(ogg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_are_rewritten() {
        assert!(is_mp3_path("assets/audio/Theme.MP3"));
        assert!(!is_mp3_path("assets/audio/theme.ogg"));
        assert_eq!(
            ogg_path_for("assets/audio/theme.mp3"),
            "assets/audio/theme.ogg"
        );
    }
}
