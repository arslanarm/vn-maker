// Minimal sfnt (TTF/OTF) cmap reader: which Unicode characters a font file really contains.
type TableRecord = { tag: string; offset: number; length: number };

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, false);
}
function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

/** Codepoints mapped by cmap formats 0, 4, 6 and 12 (enough for TTF/OTF text fonts). */
export function fontCodepoints(buffer: ArrayBuffer): Set<number> {
  const out = new Set<number>();
  const view = new DataView(buffer);
  if (buffer.byteLength < 12) return out;
  const numTables = u16(view, 4);
  let cmapOffset = -1;
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    if (rec + 16 > buffer.byteLength) break;
    let tag = "";
    for (let j = 0; j < 4; j += 1) tag += String.fromCharCode(view.getUint8(rec + j));
    if (tag === "cmap") {
      cmapOffset = u32(view, rec + 8);
      break;
    }
  }
  if (cmapOffset < 0 || cmapOffset + 4 > buffer.byteLength) return out;
  const count = u16(view, cmapOffset + 2);
  for (let i = 0; i < count; i += 1) {
    const rec = cmapOffset + 4 + i * 8;
    if (rec + 8 > buffer.byteLength) break;
    const sub = cmapOffset + u32(view, rec + 4);
    if (sub + 2 > buffer.byteLength) continue;
    const format = u16(view, sub);
    try {
      if (format === 12 && sub + 16 <= buffer.byteLength) {
        const groups = u32(view, sub + 12);
        for (let g = 0; g < groups; g += 1) {
          const pos = sub + 16 + g * 12;
          if (pos + 12 > buffer.byteLength) break;
          const start = u32(view, pos);
          const end = u32(view, pos + 4);
          if (end - start > 0x20000) continue;
          for (let cp = start; cp <= end; cp += 1) out.add(cp);
        }
      } else if (format === 4 && sub + 14 <= buffer.byteLength) {
        const segCount = u16(view, sub + 6) / 2;
        const endCodes = sub + 14;
        const startCodes = endCodes + segCount * 2 + 2;
        const idDeltas = startCodes + segCount * 2;
        const idRangeOffsets = idDeltas + segCount * 2;
        for (let s = 0; s < segCount; s += 1) {
          const end = u16(view, endCodes + s * 2);
          const start = u16(view, startCodes + s * 2);
          const delta = view.getInt16(idDeltas + s * 2, false);
          const rangeOffsetPos = idRangeOffsets + s * 2;
          const rangeOffset = u16(view, rangeOffsetPos);
          if (start > 0xffff || end < start) continue;
          for (let cp = start; cp <= end && cp <= 0xfffe; cp += 1) {
            let glyph = 0;
            if (rangeOffset === 0) {
              glyph = (cp + delta) & 0xffff;
            } else {
              const glyphPos = rangeOffsetPos + rangeOffset + (cp - start) * 2;
              if (glyphPos + 2 <= buffer.byteLength) {
                glyph = u16(view, glyphPos);
                if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
              }
            }
            if (glyph !== 0) out.add(cp);
          }
        }
      } else if (format === 6 && sub + 10 <= buffer.byteLength) {
        const first = u16(view, sub + 6);
        const entries = u16(view, sub + 8);
        for (let e = 0; e < entries; e += 1) {
          if (sub + 10 + e * 2 + 2 > buffer.byteLength) break;
          if (u16(view, sub + 10 + e * 2) !== 0) out.add(first + e);
        }
      } else if (format === 0 && sub + 262 <= buffer.byteLength) {
        for (let cp = 0; cp < 256; cp += 1) {
          if (view.getUint8(sub + 6 + cp) !== 0) out.add(cp);
        }
      }
    } catch {
      // keep what other subtables gave us
    }
  }
  return out;
}

export function missingChars(chars: string, supported: Set<number>): string[] {
  const unique = [...new Set([...chars].filter((ch) => ch.trim().length > 0))];
  return unique.filter((ch) => !supported.has(ch.codePointAt(0) ?? 0));
}
