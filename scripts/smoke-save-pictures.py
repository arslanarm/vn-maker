#!/usr/bin/env python3
"""The pictures a Linux game makes of itself show the game.

    xvfb-run -a --server-args="-screen 0 1280x720x24" \\
        python3 scripts/smoke-save-pictures.py <player> [--shots <dir>]

Starts the exported examples/demo in a window, presses S, F5, saves through the
menu and lets the auto-save run, then compares each picture with the window: not
one flat colour, the right way up, the frame on show and nothing over it.
Saves go to a scratch folder. Needs python3-xlib and Pillow (python3-pil).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from Xlib import XK, X, display
from Xlib.ext import xtest

GAME_ID = "krysha_demo"
SMALL_CAP_BYTES = 32 * 1024
TIMEOUT = 20.0


def fail(message):
    raise SystemExit(f"save pictures: {message}")


class Window:
    def __init__(self, player):
        self.dpy = display.Display()
        self.player = player
        self.window = self.wait(self._find, "the player window")
        self.window.set_input_focus(X.RevertToParent, X.CurrentTime)
        self.dpy.sync()

    def _find(self):
        for window in self.dpy.screen().root.query_tree().children:
            geometry = window.get_geometry()
            if window.get_attributes().map_state == X.IsViewable and geometry.width > 320:
                return window
        return None

    def wait(self, check, what):
        end = time.monotonic() + TIMEOUT
        while time.monotonic() < end:
            if self.player.poll() is not None:
                fail(f"the player stopped (exit {self.player.returncode}) while waiting for {what}")
            found = check()
            if found:
                return found
            time.sleep(0.05)
        fail(f"timed out waiting for {what}")

    def picture(self):
        size = self.window.get_geometry()
        raw = self.window.get_image(0, 0, size.width, size.height, X.ZPixmap, 0xFFFFFFFF)
        return Image.frombytes("RGB", (size.width, size.height), raw.data, "raw", "BGRX")

    def settled(self, unlike=None):
        """The window once nothing moves on it but the pulse of the continue
        arrow; with `unlike`, only after it stopped showing that picture."""
        last = [self.picture()]

        def check():
            time.sleep(0.15)
            now = self.picture()
            still = compare(last[0], now)["diff"] < 0.05
            last[0] = now
            return now if still and (unlike is None or compare(unlike, now)["far"] > 0.02) else None

        return self.wait(check, "the window to come to rest")

    def press(self, key):
        code = self.dpy.keysym_to_keycode(XK.string_to_keysym(key))
        xtest.fake_input(self.dpy, X.KeyPress, code)
        self.dpy.sync()
        time.sleep(0.1)
        xtest.fake_input(self.dpy, X.KeyRelease, code)
        self.dpy.sync()
        time.sleep(0.1)


def compare(made, shown):
    """Both at the size of `made`: average difference (0..255), the same with
    `made` upside down, the share of clearly different pixels, the colours."""
    made = made.convert("RGB")
    if shown.size != made.size:
        shown = shown.resize(made.size, Image.BILINEAR)
    difference = ImageChops.difference(made, shown)
    flipped = ImageChops.difference(made.transpose(Image.FLIP_TOP_BOTTOM), shown)
    red, green, blue = difference.split()
    worst = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    return {
        "size": made.size,
        "colours": len(made.getcolors(made.width * made.height)),
        "diff": round(sum(ImageStat.Stat(difference).mean) / 3, 3),
        "flippedDiff": round(sum(ImageStat.Stat(flipped).mean) / 3, 3),
        "far": round(sum(worst.histogram()[61:]) / (made.width * made.height), 4),
    }


def check_shows(path, shown, what):
    result = compare(Image.open(path), shown)
    text = json.dumps(result)
    if result["colours"] < 50:
        fail(f"{what}: the picture is blank: {text}")
    if result["flippedDiff"] < result["diff"] * 2:
        fail(f"{what}: the picture is upside down: {text}")
    if result["diff"] > 6 or result["far"] > 0.02:
        fail(f"{what}: the picture is not the frame on show: {text}")
    print(f"   {what}: {text}")
    return result


def run(player_path, data, shots):
    game = data / "vn-maker" / GAME_ID
    game.mkdir(parents=True)
    settings = {"text_speed": 1000, "reduce_motion": True, "mute_all": True}
    (game / "persistent.json").write_text(json.dumps({"format_version": 2, "settings": settings}))
    env = {**os.environ, "XDG_DATA_HOME": str(data), "HOME": str(data)}
    log = open(data / "player.log", "w")
    player = subprocess.Popen(
        [str(player_path), "--start-scene", "rooftop"],
        cwd=player_path.parent, env=env, stdout=log, stderr=subprocess.STDOUT,
    )
    try:
        window = Window(player)

        def written(pattern):
            """The file once it is whole: its size no longer changes."""
            def check():
                found = sorted(game.glob(pattern))
                if not found:
                    return None
                size = found[-1].stat().st_size
                time.sleep(0.1)
                return found[-1] if size and size == found[-1].stat().st_size else None
            return window.wait(check, pattern)

        def slot(name, shown, what):
            path = written(name)
            if path.stat().st_size > SMALL_CAP_BYTES:
                fail(f"{what}: the picture takes {path.stat().st_size} bytes, over 32 KB")
            check_shows(path, shown, what)

        def keep(name):
            if shots:
                window.picture().save(shots / name)

        # The window shows a flat colour until the first scene is drawn.
        window.wait(lambda: compare(window.picture(), window.picture())["colours"] > 200, "the first scene")
        line = window.settled()
        window.press("s")
        shot = written("screenshots/screenshot-*.png")
        size = check_shows(shot, line, "S screenshot")["size"]
        if size != line.size:
            fail(f"S screenshot: {size}, the window is {line.size}")

        window.press("F5")
        slot("quick_thumb.jpg", line, "F5 slot")

        window.press("Escape")
        pause = window.settled(unlike=line)
        window.press("Down")  # Continue -> Save
        window.press("Return")
        window.settled(unlike=pause)
        window.press("Return")
        slot("thumb_01.jpg", line, "save menu slot")
        time.sleep(0.3)
        keep("linux-save-menu.png")
        window.press("Escape")
        window.press("Escape")
        window.settled()

        # On to the choice and into the next scene, where the auto-save runs.
        for _ in range(12):
            window.press("Down")  # highlights an answer; nothing on a line
            window.press("space")
            time.sleep(0.2)
            if (game / "auto.json").exists():
                break
        # The line types out and an achievement message goes away meanwhile.
        auto = Image.open(written("auto_thumb.jpg"))
        deadline = time.monotonic() + 8
        while compare(auto, window.picture())["far"] > 0.005 and time.monotonic() < deadline:
            time.sleep(0.2)
        slot("auto_thumb.jpg", window.picture(), "auto-save slot")
        keep("linux-auto-save-frame.png")
    except SystemExit:
        log.flush()
        print((data / "player.log").read_text()[-2000:], file=sys.stderr)
        raise
    finally:
        player.terminate()
        try:
            player.wait(timeout=5)
        except subprocess.TimeoutExpired:
            player.kill()
        log.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("player", type=Path, help="the player of an unpacked Linux export, next to its game.vnb")
    parser.add_argument("--shots", type=Path, help="also save pictures of the window here")
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vn-save-pictures-") as data:
        run(args.player.resolve(), Path(data), args.shots)
    print("save pictures: S, F5, the save menu and the auto-save show the game")


if __name__ == "__main__":
    main()
