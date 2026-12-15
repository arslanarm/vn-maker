# vn-export test fixtures

These files make the exporter tests self-contained, so deleting or renaming
`vn-player/assets/spike/*` does not break them.

| File | Source / licence |
| ---- | ---------------- |
| `mono_mpeg1_44100.mp3` | Derived from the same CC0 **“Completion Sound”** recording (`completetask_0.mp3`, `https://opengameart.org/content/completion-sound`, by Brandon Morris/HaelDB, dual OGA-BY 3.0 / CC0, used under **CC0**) — same 0.69 s clip downmixed to mono, 44.1 kHz, MPEG-1 Layer III 64 kbps with LAME (`lameenc`, decoded with `miniaudio`). Used under **CC0**. |
| `stereo_mpeg1_44100.mp3` | **“Completion Sound”** by Brandon Morris (submitted by HaelDB), 0.69 s, stereo MPEG-1 Layer III 44.1 kHz 192 kbps; source `https://opengameart.org/content/completion-sound` (`completetask_0.mp3`, unchanged copy of the demo's `assets/audio/chime.mp3`). Page is dual-licensed **OGA-BY 3.0 / CC0**; used under **CC0**. |
| `mpeg2_stereo_22050.mp3` | Derived from the same CC0 **“Completion Sound”** recording above (`completetask_0.mp3`) — same 0.69 s clip, stereo, resampled to 22.05 kHz and re-encoded as MPEG-2 Layer III 64 kbps with LAME (`lameenc`, decoded with `miniaudio`). Source is CC0; used under **CC0**. |
| `mpeg25_stereo_11025.mp3` | Derived from the same CC0 **“Completion Sound”** recording above (`completetask_0.mp3`) — same 0.69 s clip, stereo, resampled to 11.025 kHz and re-encoded as MPEG-2.5 Layer III 32 kbps with LAME (`lameenc`, decoded with `miniaudio`). Source is CC0; used under **CC0**. |
| `NotoSansCJKsc-spike-subset.otf` | subset of Noto Sans CJK SC Regular (Source Han Sans lineage) covering Latin, Cyrillic, kana, CJK punctuation and the demo Hanzi; SIL OFL 1.1, copyright line in `OFL.txt` |
| `OFL.txt` | SIL Open Font License 1.1 text with the Adobe/Source Han copyright line |

The `mono_mpeg1_44100.mp3`, `mpeg2_stereo_22050.mp3` and `mpeg25_stereo_11025.mp3` derivatives carry a valid Xing/Info metadata frame with a LAME tag (encoder delay 576 samples and matching padding for the 0.6875 s source clip), added so the gapless-trimming path is exercised at all three MPEG versions. `stereo_mpeg1_44100.mp3` keeps the original LAME Info tag (`delay 576`, `padding 1361`).
