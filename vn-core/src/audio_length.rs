//! How long a sound file plays, read from its container without decoding it.

/// Read a track's duration from its container bytes (OGG Vorbis, WAV, MP3).
/// Returns milliseconds.
pub fn audio_duration_ms(bytes: &[u8], extension: Option<&str>) -> Option<f64> {
    let ext = extension.map(|value| value.to_ascii_lowercase());
    if bytes.starts_with(b"OggS") || matches!(ext.as_deref(), Some("ogg" | "oga")) {
        if let Some(ms) = ogg_duration_ms(bytes) {
            return Some(ms);
        }
    }
    if bytes.starts_with(b"RIFF") || matches!(ext.as_deref(), Some("wav" | "wave")) {
        if let Some(ms) = wav_duration_ms(bytes) {
            return Some(ms);
        }
    }
    if bytes.starts_with(b"ID3")
        || bytes.starts_with(&[0xff, 0xfb])
        || bytes.starts_with(&[0xff, 0xf3])
        || bytes.starts_with(&[0xff, 0xf2])
        || matches!(ext.as_deref(), Some("mp3"))
    {
        if let Some(ms) = mp3_duration_ms(bytes) {
            return Some(ms);
        }
    }
    None
}

fn ogg_duration_ms(bytes: &[u8]) -> Option<f64> {
    let mut pos = 0usize;
    let mut sample_rate: Option<u32> = None;
    let mut last_granule: Option<u64> = None;
    while pos + 27 <= bytes.len() && &bytes[pos..pos + 4] == b"OggS" {
        let granule = u64::from_le_bytes(bytes.get(pos + 6..pos + 14)?.try_into().ok()?);
        let segments = bytes[pos + 26] as usize;
        let table_end = pos + 27 + segments;
        if table_end > bytes.len() {
            break;
        }
        let payload_len: usize = bytes[pos + 27..table_end]
            .iter()
            .map(|value| *value as usize)
            .sum();
        let payload = table_end;
        let page_end = payload + payload_len;
        if page_end > bytes.len() {
            break;
        }
        if sample_rate.is_none()
            && payload_len >= 16
            && &bytes[payload..payload + 7] == b"\x01vorbis"
        {
            let rate = u32::from_le_bytes(bytes.get(payload + 12..payload + 16)?.try_into().ok()?);
            if rate > 0 {
                sample_rate = Some(rate);
            }
        }
        if granule != u64::MAX {
            last_granule = Some(granule);
        }
        pos = page_end;
    }
    let rate = sample_rate? as f64;
    let granule = last_granule? as f64;
    (granule / rate * 1000.0)
        .is_finite()
        .then_some(granule / rate * 1000.0)
}

fn wav_duration_ms(bytes: &[u8]) -> Option<f64> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut pos = 12usize;
    let mut byte_rate: Option<u32> = None;
    let mut data_bytes: Option<usize> = None;
    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let size = u32::from_le_bytes(bytes[pos + 4..pos + 8].try_into().ok()?) as usize;
        let content = pos + 8;
        match id {
            b"fmt " if size >= 16 && content + 12 <= bytes.len() => {
                let rate = u32::from_le_bytes(bytes[content + 8..content + 12].try_into().ok()?);
                if rate > 0 {
                    byte_rate = Some(rate);
                }
            }
            b"data" => {
                data_bytes = Some(size.min(bytes.len().saturating_sub(content)));
            }
            _ => {}
        }
        let next = content.saturating_add(size).saturating_add(size & 1);
        if next <= pos {
            break;
        }
        pos = next;
    }
    let rate = byte_rate? as f64;
    let data = data_bytes? as f64;
    Some(data / rate * 1000.0)
}

fn mp3_duration_ms(bytes: &[u8]) -> Option<f64> {
    let mut start = 0usize;
    if bytes.len() >= 10 && &bytes[0..3] == b"ID3" {
        let size = ((bytes[6] as usize & 0x7f) << 21)
            | ((bytes[7] as usize & 0x7f) << 14)
            | ((bytes[8] as usize & 0x7f) << 7)
            | (bytes[9] as usize & 0x7f);
        start = (10 + size).min(bytes.len());
    }
    let mut pos = start;
    while pos + 4 <= bytes.len() {
        if bytes[pos] == 0xff && (bytes[pos + 1] & 0xe0) == 0xe0 {
            let version = (bytes[pos + 1] >> 3) & 0x03;
            let layer = (bytes[pos + 1] >> 1) & 0x03;
            let bitrate_index = (bytes[pos + 2] >> 4) & 0x0f;
            let sample_index = (bytes[pos + 2] >> 2) & 0x03;
            // Layer III bitrates (kbps): MPEG1 table, MPEG2/2.5 table.
            const MPEG1_L3: [u32; 16] = [
                0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
            ];
            const MPEG2_L3: [u32; 16] = [
                0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
            ];
            if layer == 1 && sample_index != 3 {
                let bitrate = if version == 3 {
                    MPEG1_L3[bitrate_index as usize]
                } else {
                    MPEG2_L3[bitrate_index as usize]
                };
                if bitrate > 0 {
                    let bytes_left = bytes.len().saturating_sub(start) as f64;
                    return Some(bytes_left * 8.0 / bitrate as f64);
                }
            }
        }
        pos += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiny_wav(byte_rate: u32, data_bytes: u32) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data_bytes).to_le_bytes());
        out.extend_from_slice(b"WAVE");
        out.extend_from_slice(b"fmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&44100u32.to_le_bytes());
        out.extend_from_slice(&byte_rate.to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data_bytes.to_le_bytes());
        out.resize(out.len() + data_bytes as usize, 0);
        out
    }

    #[test]
    fn reads_wav_ogg_and_mp3_durations() {
        // 176400 bytes/s = 2 s of PCM16 mono 44.1k.
        let wav = tiny_wav(176_400, 352_800);
        let ms = audio_duration_ms(&wav, Some("wav")).unwrap();
        assert!((ms - 2000.0).abs() < 0.01);

        // Minimal two-page OGG: identification page (rate 48000) and an EOS
        // page with granule 96000 => 2 s.
        let mut ogg = Vec::new();
        let mut ident = vec![0u8; 30];
        ident[..7].copy_from_slice(b"\x01vorbis");
        ident[12..16].copy_from_slice(&48_000u32.to_le_bytes());
        let make_page = |header_type: u8, granule: u64, payload: &[u8]| {
            let mut page = Vec::new();
            page.extend_from_slice(b"OggS");
            page.push(0); // version
            page.push(header_type);
            page.extend_from_slice(&granule.to_le_bytes());
            page.extend_from_slice(&[0; 4]); // serial
            page.extend_from_slice(&[0; 4]); // sequence
            page.extend_from_slice(&[0; 4]); // crc
            page.push(1); // one segment
            page.push(payload.len() as u8);
            page.extend_from_slice(payload);
            page
        };
        ogg.extend_from_slice(&make_page(0, 0, &ident));
        ogg.extend_from_slice(&make_page(4, 96_000, &[]));
        let ms = audio_duration_ms(&ogg, Some("ogg")).unwrap();
        assert!((ms - 2000.0).abs() < 0.01);

        // MPEG1 Layer III, 192 kbps, no ID3: 24000 bytes => 1 s.
        let mut mp3 = vec![0xff, 0xfb, 0xb0, 0x00];
        mp3.resize(24_000, 0);
        let ms = audio_duration_ms(&mp3, Some("mp3")).unwrap();
        assert!((ms - 1000.0).abs() < 0.01);

        assert_eq!(audio_duration_ms(b"not audio", Some("txt")), None);
    }
}
