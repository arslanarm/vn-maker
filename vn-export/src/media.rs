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

/// Standard MPEG Layer III decoder delay (MDCT + polyphase) in samples. The
/// LAME tag's encoder delay does not include it; every decoded stream needs
/// this delay trimmed from the start (and effectively restored at the end,
/// because the encoder padding includes it).
const DEFAULT_DECODER_DELAY: u32 = 529;

/// Gapless metadata parsed from the first MP3 frame (Xing/Info + LAME tag).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct GaplessInfo {
    /// The first frame is a Xing/Info metadata frame (no audio samples).
    tag_frame: bool,
    /// Encoder delay at the start of the audio frames, in samples.
    encoder_delay: u32,
    /// Encoder padding at the end of the audio frames, in samples.
    encoder_padding: u32,
}

impl Default for GaplessInfo {
    fn default() -> Self {
        GaplessInfo {
            tag_frame: false,
            encoder_delay: 0,
            encoder_padding: 0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct FrameGeometry {
    /// Offset of the audio data area (after header/CRC + side info).
    tag_offset: usize,
}

const MPEG1_BITRATES_KBPS: [u32; 16] = [
    0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_BITRATES_KBPS: [u32; 16] = [
    0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

fn id3v2_end(data: &[u8]) -> usize {
    if data.len() < 10 || &data[..3] != b"ID3" {
        return 0;
    }
    // ID3v2 size is a 28-bit syncsafe integer in header bytes 6..10.
    let size = ((data[6] as usize & 0x7f) << 21)
        | ((data[7] as usize & 0x7f) << 14)
        | ((data[8] as usize & 0x7f) << 7)
        | (data[9] as usize & 0x7f);
    let footer = if data[5] & 0x10 != 0 { 10 } else { 0 };
    10usize
        .saturating_add(size)
        .saturating_add(footer)
        .min(data.len())
}

fn frame_geometry_at(data: &[u8], offset: usize) -> Option<FrameGeometry> {
    let header = data.get(offset..offset.checked_add(4)?)?;
    if header[0] != 0xff || header[1] & 0xe0 != 0xe0 {
        return None;
    }
    let version_bits = (header[1] >> 3) & 0b11;
    if version_bits == 0b01 {
        return None;
    }
    let layer_bits = (header[1] >> 1) & 0b11;
    if layer_bits != 0b01 {
        // Only MPEG Layer III is supported.
        return None;
    }
    let has_crc = header[1] & 1 == 0;
    let bitrate_index = ((header[2] >> 4) & 0x0f) as usize;
    let rate_index = ((header[2] >> 2) & 0b11) as usize;
    let has_padding = (header[2] >> 1) & 1;
    if bitrate_index == 0 || bitrate_index == 15 || rate_index >= 3 {
        return None;
    }
    let is_mpeg1 = version_bits == 0b11;
    let bitrate_kbps = if is_mpeg1 {
        MPEG1_BITRATES_KBPS[bitrate_index]
    } else {
        MPEG2_BITRATES_KBPS[bitrate_index]
    };
    let sample_rate = match (version_bits, rate_index) {
        (0b11, 0) => 44_100,
        (0b11, 1) => 48_000,
        (0b11, 2) => 32_000,
        (0b10, 0) => 22_050,
        (0b10, 1) => 24_000,
        (0b10, 2) => 16_000,
        (0b00, 0) => 11_025,
        (0b00, 1) => 12_000,
        (0b00, 2) => 8_000,
        _ => return None,
    };
    let samples_per_frame = if is_mpeg1 { 1152 } else { 576 };
    let frame_bytes =
        (samples_per_frame / 8) * bitrate_kbps * 1000 / sample_rate + has_padding as u32;
    if frame_bytes < 4 {
        return None;
    }
    let mono = ((header[3] >> 6) & 0b11) == 0b11;
    let side_info_len = match (is_mpeg1, mono) {
        (true, true) => 17,
        (true, false) => 32,
        (false, true) => 9,
        (false, false) => 17,
    };
    let header_len = if has_crc { 6 } else { 4 };
    let tag_offset = offset.checked_add(header_len)?.checked_add(side_info_len)?;
    Some(FrameGeometry { tag_offset })
}

/// Locate the first valid MPEG Layer III frame after an optional ID3v2 tag.
fn first_frame(data: &[u8]) -> Option<FrameGeometry> {
    let start = id3v2_end(data);
    for offset in start..data.len().saturating_sub(3) {
        if let Some(geometry) = frame_geometry_at(data, offset) {
            return Some(geometry);
        }
    }
    None
}

fn read_be24(bytes: &[u8]) -> u32 {
    ((bytes[0] as u32) << 16) | ((bytes[1] as u32) << 8) | bytes[2] as u32
}

/// Parse the first frame's Xing/Info tag and optional LAME extension.
/// Missing or damaged tags fall back to the standard decoder delay (529
/// samples), with zero padding and no metadata-frame skip; never panics.
fn parse_gapless_info(mp3: &[u8]) -> GaplessInfo {
    let Some(frame) = first_frame(mp3) else {
        return GaplessInfo::default();
    };
    let tag_offset = frame.tag_offset;
    let Some(magic) = mp3.get(tag_offset..tag_offset.saturating_add(4)) else {
        return GaplessInfo::default();
    };
    if magic != b"Xing" && magic != b"Info" {
        return GaplessInfo::default();
    }
    let mut info = GaplessInfo {
        tag_frame: true,
        ..GaplessInfo::default()
    };
    let Some(flags_bytes) = mp3.get(tag_offset + 4..tag_offset + 8) else {
        return info;
    };
    let flags = u32::from_be_bytes(flags_bytes.try_into().expect("4 bytes"));
    let mut pos = tag_offset + 8;
    for (bit, bytes) in [(0x1, 4usize), (0x2, 4), (0x4, 100), (0x8, 4)] {
        if flags & bit != 0 {
            let Some(next) = pos.checked_add(bytes) else {
                return info;
            };
            if next > mp3.len() {
                return info;
            }
            pos = next;
        }
    }
    // LAME extension: 9-byte encoder id, then delay(12 bits)+padding(12 bits)
    // at offset 21..24 of the LAME tag.
    let Some(encoder) = mp3.get(pos..pos.saturating_add(9)) else {
        return info;
    };
    if !encoder.starts_with(b"LAME") {
        return info;
    }
    let Some(delay_padding) = mp3.get(pos + 21..pos + 24) else {
        return info;
    };
    let packed = read_be24(delay_padding);
    info.encoder_delay = packed >> 12;
    info.encoder_padding = packed & 0x0fff;
    info
}

/// Compute the half-open sample range to keep after removing the metadata
/// frame (if present), encoder delay and encoder padding.
fn trim_range(
    total_samples: usize,
    samples_per_frame: usize,
    info: &GaplessInfo,
) -> (usize, usize) {
    let skipped_frame = if info.tag_frame { samples_per_frame } else { 0 };
    let decoder_delay = DEFAULT_DECODER_DELAY as usize;
    // Raw Layer III output still contains the decoder delay after the encoder
    // delay: LAME/mpg123/ffmpeg start at tag_frame + encoder_delay + 529.
    let start = skipped_frame
        .saturating_add(info.encoder_delay as usize)
        .saturating_add(decoder_delay)
        .min(total_samples);
    // The tail keeps the 529 decoder-delay samples that belong to the audio,
    // so only `padding - 529` is trimmed (clamped to zero when padding < 529).
    let tail_trim = (info.encoder_padding as usize).saturating_sub(decoder_delay);
    let end = total_samples.saturating_sub(tail_trim).max(start);
    (start, end)
}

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
    let gapless = parse_gapless_info(mp3);
    let mut decoder = Mp3Decoder::new(mp3);
    let mut samples: Vec<f32> = Vec::new();
    let mut sample_rate = 0;
    let mut channels = 0usize;
    let mut decoded_samples = 0usize;
    let mut samples_per_frame = 0usize;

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
            samples_per_frame = frame.num_samples;
        } else if rate != sample_rate || frame_channels != channels {
            return Err("MP3 changes sample rate or channel count mid-stream".into());
        }
        decoded_samples += frame.num_samples;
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

    // Gapless trimming: drop the Xing/Info metadata frame PCM, encoder delay
    // and encoder padding (or the standard 529-sample delay when untagged).
    let (start_frame, end_frame) = trim_range(decoded_samples, samples_per_frame, &gapless);
    if end_frame <= start_frame {
        return Err("no audio left after MP3 gapless trimming".into());
    }
    let start_index = start_frame.saturating_mul(channels).min(samples.len());
    let end_index = end_frame.saturating_mul(channels).min(samples.len());
    if end_index <= start_index {
        return Err("no audio left after MP3 gapless trimming".into());
    }
    samples.drain(..start_index);
    samples.truncate(end_index - start_index);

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

    fn fixture(name: &str) -> Vec<u8> {
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name);
        std::fs::read(&path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()))
    }

    #[test]
    fn paths_are_rewritten() {
        assert!(is_mp3_path("assets/audio/Theme.MP3"));
        assert!(!is_mp3_path("assets/audio/theme.ogg"));
        assert_eq!(
            ogg_path_for("assets/audio/theme.mp3"),
            "assets/audio/theme.ogg"
        );
    }

    #[test]
    fn reads_lame_and_xing_gapless_tags_from_fixtures() {
        let stereo = parse_gapless_info(&fixture("stereo_mpeg1_44100.mp3"));
        assert!(stereo.tag_frame);
        assert_eq!(stereo.encoder_delay, 576);
        assert_eq!(stereo.encoder_padding, 1361);

        let mono = parse_gapless_info(&fixture("mono_mpeg1_44100.mp3"));
        assert!(mono.tag_frame);
        assert_eq!((mono.encoder_delay, mono.encoder_padding), (576, 1361));

        let mpeg2 = parse_gapless_info(&fixture("mpeg2_stereo_22050.mp3"));
        assert!(mpeg2.tag_frame);
        assert_eq!((mpeg2.encoder_delay, mpeg2.encoder_padding), (576, 968));

        let mpeg25 = parse_gapless_info(&fixture("mpeg25_stereo_11025.mp3"));
        assert!(mpeg25.tag_frame);
        assert_eq!((mpeg25.encoder_delay, mpeg25.encoder_padding), (576, 1060));
    }

    #[test]
    fn no_tag_and_damaged_tag_fall_back_without_panicking() {
        // Plain random bytes / a file without a Xing/Info tag.
        let fallback = parse_gapless_info(b"not an mp3 at all");
        assert_eq!(
            fallback,
            GaplessInfo {
                tag_frame: false,
                encoder_delay: 0,
                encoder_padding: 0,
            }
        );
        let mut untagged = fixture("stereo_mpeg1_44100.mp3");
        // Corrupt the Info magic inside the first frame.
        untagged[36..40].copy_from_slice(b"JUNK");
        assert_eq!(
            parse_gapless_info(&untagged),
            GaplessInfo {
                tag_frame: false,
                encoder_delay: 0,
                encoder_padding: 0,
            }
        );
        // A Xing tag cut short mid-flags/mid-LAME extension still parses safely.
        for end in [37, 40, 44, 80, 160, 180] {
            let truncated = &fixture("stereo_mpeg1_44100.mp3")[..end];
            let info = parse_gapless_info(truncated);
            if end >= 40 {
                assert!(info.tag_frame, "Xing/Info magic present at {end} bytes");
            }
            assert!(info.encoder_delay <= 4095 && info.encoder_padding <= 4095);
        }
        // A tag with flags that point past EOF must not panic.
        let mut overlong = fixture("stereo_mpeg1_44100.mp3");
        overlong.truncate(60);
        overlong[40..44].copy_from_slice(&0xffff_ffffu32.to_be_bytes());
        let info = parse_gapless_info(&overlong);
        assert!(info.tag_frame);
        assert_eq!((info.encoder_delay, info.encoder_padding), (0, 0));
    }

    #[test]
    fn trim_range_removes_tag_frame_delay_and_padding_and_clamps() {
        let info = GaplessInfo {
            tag_frame: true,
            encoder_delay: 576,
            encoder_padding: 1361,
        };
        // 29 decoded frames * 1152 samples - tag frame 1152 - encoder delay
        // 576 - decoder delay 529; tail trims padding 1361 - 529.
        let (start, end) = trim_range(29 * 1152, 1152, &info);
        assert_eq!((start, end), (1152 + 576 + 529, 29 * 1152 - (1361 - 529)));
        assert_eq!(end - start, 30_319);

        // Padding smaller than the decoder delay clamps the tail to total.
        let small_padding = GaplessInfo {
            tag_frame: true,
            encoder_delay: 576,
            encoder_padding: 200,
        };
        let (start, end) = trim_range(29 * 1152, 1152, &small_padding);
        assert_eq!((start, end), (1152 + 576 + 529, 29 * 1152));

        let untagged = GaplessInfo::default();
        let (start, end) = trim_range(1000, 1152, &untagged);
        assert_eq!((start, end), (DEFAULT_DECODER_DELAY as usize, 1000));

        // Tiny streams and damaged (overlarge) padding clamp to an empty range.
        let damaged = GaplessInfo {
            tag_frame: true,
            encoder_delay: 4095,
            encoder_padding: 4095,
        };
        let (start, end) = trim_range(100, 1152, &damaged);
        assert_eq!(start, 100);
        assert_eq!(end, 100);
    }
}
