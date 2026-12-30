#!/usr/bin/env python3
"""A Linux game draws a letter its font lacks, and nothing else changes.

    xvfb-run -a --server-args="-screen 0 1280x720x24" \\
        python3 scripts/smoke-letters.py <vn-export-cli> [--templates dist/templates] [--shots <dir>]

Exports examples/demo in the default font three times and opens each game in a
window: with an ordinary first line; with the same line in a game that also
carries the second font (a later line needs it), which must look the same pixel
for pixel; and with a first line of Ukrainian letters, which must be drawn.
Needs the fonts of scripts/fetch-font.sh, python3-xlib and Pillow.
"""
import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("pictures", ROOT / "scripts/smoke-save-pictures.py")
pictures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pictures)

ORDINARY = "№ 5 · 10 €. Обычная строка, plain text — «Крыша»?"
BLANK = "☕☕☕☕☕☕"
DRAWN = "ҐґІіЇїЄє"


def fail(message):
    raise SystemExit(f"letters: {message}")


def export(cli, templates, work, name, first, second):
    """Export the demo with these first two lines; returns the player's path."""
    project = work / name / "project"
    shutil.copytree(ROOT / "examples/demo", project)
    theme = json.loads((project / "theme.json").read_text(encoding="utf-8"))
    theme["fonts"] = {}
    (project / "theme.json").write_text(json.dumps(theme, ensure_ascii=False), encoding="utf-8")
    scene = project / "scenes/rooftop.json"
    data = json.loads(scene.read_text(encoding="utf-8"))
    lines = [step for step in data["steps"] if step["type"] == "line"]
    lines[0]["text"], lines[1]["text"] = first, second
    scene.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    out = work / name / "out"
    made = subprocess.run(
        [str(cli), str(project), "--target", "linux", "--templates", str(templates), "--out", str(out)],
        cwd=ROOT, capture_output=True, text=True,
    )
    if made.returncode:
        fail(f"export of {name} failed:\n{made.stdout}{made.stderr}")
    archive = next(out.glob("*-linux.tar.gz"))
    with tarfile.open(archive) as tar:
        tar.extractall(out, filter="data")
    player = next(path for path in out.glob("*-linux/*") if path.is_file() and os.access(path, os.X_OK))
    second_font = (player.parent / "licenses/OFL-game-letters-font.txt").is_file()
    return player, second_font


def frames(player_path, count=10):
    """The first line at rest, a few times: the continue arrow may pulse."""
    with tempfile.TemporaryDirectory(prefix="vn-letters-") as data:
        game = Path(data) / "vn-maker" / pictures.GAME_ID
        game.mkdir(parents=True)
        settings = {"text_speed": 1000, "reduce_motion": True, "mute_all": True}
        (game / "persistent.json").write_text(json.dumps({"format_version": 2, "settings": settings}))
        player = subprocess.Popen(
            [str(player_path), "--start-scene", "rooftop"], cwd=player_path.parent,
            env={**os.environ, "XDG_DATA_HOME": data, "HOME": data},
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            window = pictures.Window(player)
            window.wait(lambda: pictures.compare(window.picture(), window.picture())["colours"] > 200, "the first scene")
            window.settled()
            shown = []
            for _ in range(count):
                shown.append(window.picture())
                time.sleep(0.12)
            return shown
        finally:
            player.kill()
            player.wait()


def moving(shown):
    """The box of everything that changes from frame to frame."""
    box = None
    for frame in shown[1:]:
        found = ImageChops.difference(shown[0], frame).getbbox()
        if found:
            box = found if box is None else (
                min(box[0], found[0]), min(box[1], found[1]), max(box[2], found[2]), max(box[3], found[3]))
    return box


def different_pixels(one, other):
    """Pixels that differ, but for what moves by itself in either game."""
    a, b = one[0].copy(), other[0].copy()
    for box in filter(None, (moving(one), moving(other))):
        if (box[2] - box[0]) * (box[3] - box[1]) > a.width * a.height * 0.01:
            fail(f"too much of the window moves: {box}")
        a.paste(0, box)
        b.paste(0, box)
    red, green, blue = ImageChops.difference(a, b).split()
    worst = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    return sum(worst.histogram()[1:])


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--templates", type=Path, default=ROOT / "dist/templates")
    parser.add_argument("--shots", type=Path, help="also save pictures of the windows here")
    args = parser.parse_args()
    cli, templates = args.cli.resolve(), args.templates.resolve()
    with tempfile.TemporaryDirectory(prefix="vn-letters-") as scratch:
        work = Path(scratch)
        shown = {}
        for name, first, second, needs in [
            ("ordinary", ORDINARY, "Дальше.", False),
            ("ordinary-with-second-font", ORDINARY, DRAWN, True),
            ("blank", BLANK, DRAWN, True),
            ("ukrainian", DRAWN, "Дальше.", True),
        ]:
            player, second_font = export(cli, templates, work, name, first, second)
            if second_font != needs:
                fail(f"{name}: the game {'carries' if second_font else 'has no'} second font")
            shown[name] = frames(player)
            if args.shots:
                args.shots.mkdir(parents=True, exist_ok=True)
                shown[name][0].save(args.shots / f"letters-{name}.png")
    changed = different_pixels(shown["ordinary"], shown["ordinary-with-second-font"])
    if changed:
        fail(f"the second font changed {changed} pixels of ordinary text")
    drawn = different_pixels(shown["blank"], shown["ukrainian"])
    if drawn < 500:
        fail(f"Ukrainian letters are not drawn: {drawn} pixels differ from a blank line")
    print(f"letters: ordinary text is the same to the pixel; {DRAWN} is drawn ({drawn} pixels)")


if __name__ == "__main__":
    main()
