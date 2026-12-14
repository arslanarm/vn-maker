#!/usr/bin/env python3
"""Compare the code/data of two wasm files, ignoring custom sections.

Custom sections may include build paths or producer strings that differ between
machines; the executable content must be identical.
"""
import sys


def sections(path):
    data = open(path, "rb").read()
    assert data[:4] == b"\0asm", path
    pos = 8
    out = []
    while pos < len(data):
        sid = data[pos]
        pos += 1
        size = 0
        shift = 0
        while True:
            byte = data[pos]
            pos += 1
            size |= (byte & 0x7F) << shift
            shift += 7
            if not byte & 0x80:
                break
        body = data[pos:pos + size]
        pos += size
        if sid != 0:  # custom sections are intentionally ignored
            out.append((sid, body))
    return out


a, b = sections(sys.argv[1]), sections(sys.argv[2])
if a != b:
    print(f"wasm code differs: {sys.argv[1]} vs {sys.argv[2]}", file=sys.stderr)
    sys.exit(1)
