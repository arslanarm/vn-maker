#!/usr/bin/env python3
"""A click right after typing cuts nothing off, in the real editor on Linux.

    (cd vn-editor/ui && npm ci && npm run build)
    (cd vn-editor/src-tauri && ../ui/node_modules/.bin/tauri build --debug --no-bundle --config '{"build":{"beforeBuildCommand":""}}')
    python3 scripts/key-order.py [target/debug/vn-editor] [--runs 5] [--jobs 6] [--only NAME]

Types into a text field of the editor's window and clicks elsewhere at once,
while every key takes the page longer than usual (VN_EDITOR_SLOW_KEYS), then
saves and looks at what the project's file has. Every row is done twice: with
the window's input as WebKitGTK gives it (VN_EDITOR_ANY_KEY_ORDER, "before") and
in order ("after"). Both switches work in debug builds only, and the window is
empty in one made by plain cargo (scripts/check.sh leaves such a one in target/):
other editors than the one built above are refused. Fails when "after"
lost a letter, or when "before" lost none anywhere: then nothing was proved.

Needs Xvfb, setxkbmap, dbus-run-session, python3-xlib and the player templates
(scripts/build-player.sh linux web). Starts displays of its own. Takes about
five minutes; see vn-editor/src-tauri/tests/input_order_window.rs for the rest.
"""
import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from Xlib import XK, X, display
from Xlib.ext import xtest

ROOT = Path(__file__).resolve().parent.parent
# Places in the editor's window, 1280 x 800 with no window manager.
RECENT, SCENES, LIBRARY = (270, 178), (23, 66), (23, 192)
LINE, CARD_1, CARD_2 = (700, 439), (120, 665), (260, 665)
NAME, SECOND_SCENE, CHOICE, ANSWER = (1150, 548), (1150, 412), (495, 665), (530, 290)
ESC = "Escape"
# Displays opened at the same moment can fall on the same number.
OPENING = threading.Lock()

# name: field, where to go after typing, ms between keys, ms a key takes the page.
ROWS = {
    "line, then Library": ("line", LIBRARY, 45, 60),
    "line, then Library, 6 keys a second": ("line", LIBRARY, 160, 250),
    "line, then another moment": ("line", CARD_2, 45, 60),
    "line, then Esc": ("line", ESC, 45, 60),
    "scene name, then Library": ("name", LIBRARY, 45, 60),
    "answer, then Library": ("answer", LIBRARY, 45, 60),
}


class Editor:
    def __init__(self, binary, work, in_order, slow):
        self.work, self.children, self.turn = work, [], 0
        with OPENING:
            name = self.open_display()
        self.display = display.Display(name)
        self.project = work / "project"
        shutil.copytree(ROOT / "examples/tutorial/en", self.project)
        data = work / ".local/share/vn-maker-editor"
        data.mkdir(parents=True)
        recent = [{"path": str(self.project), "title": "Tutorial", "last_opened": 1798600000}]
        (data / "recent.json").write_text(json.dumps(recent), encoding="utf-8")
        env = {
            **{key: value for key, value in os.environ.items() if not key.startswith(("XDG_", "VN_", "WAYLAND"))},
            "HOME": str(work), "DISPLAY": name, "LANG": "en_US.UTF-8", "LC_ALL": "en_US.UTF-8", "LANGUAGE": "en",
            "GDK_BACKEND": "x11", "WEBKIT_DISABLE_COMPOSITING_MODE": "1",
            "VN_EDITOR_TEMPLATES": str(ROOT / "dist/templates"), "VN_EDITOR_SLOW_KEYS": str(slow),
            **({} if in_order else {"VN_EDITOR_ANY_KEY_ORDER": "1"}),
        }
        log = open(work / "editor.log", "w", encoding="utf-8")
        self.start(["dbus-run-session", "--", str(binary)], env=env, stdout=log, stderr=log)
        time.sleep(12)
        self.click(RECENT)
        time.sleep(8)

    def open_display(self):
        """A free display of its own: numbers taken by others are never touched."""
        read, write = os.pipe()
        self.start(["Xvfb", "-displayfd", str(write), "-screen", "0", "1440x900x24", "-noreset"],
                   pass_fds=(write,), stderr=subprocess.DEVNULL)
        os.close(write)
        with os.fdopen(read) as said:
            name = ":" + said.readline().strip()
        for _ in range(40):
            if subprocess.run(["setxkbmap", "-display", name, "us"], capture_output=True).returncode == 0:
                return name
            time.sleep(0.25)
        raise SystemExit(f"key order: display {name} does not answer")

    def start(self, command, **options):
        self.children.append(subprocess.Popen(command, start_new_session=True, **options))

    def close(self):
        self.display.close()
        for child in reversed(self.children):
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait()
        # The desktop's file portal mounts this in the scratch home.
        subprocess.run(["fusermount3", "-u", str(self.work / ".cache/doc")], capture_output=True)

    def key(self, name, *held):
        codes = [self.display.keysym_to_keycode(XK.string_to_keysym(key)) for key in (*held, name)]
        for code in codes:
            xtest.fake_input(self.display, X.KeyPress, code)
        for code in reversed(codes):
            xtest.fake_input(self.display, X.KeyRelease, code)
        self.display.sync()

    def click(self, place):
        xtest.fake_input(self.display, X.MotionNotify, x=place[0], y=place[1])
        xtest.fake_input(self.display, X.ButtonPress, 1)
        xtest.fake_input(self.display, X.ButtonRelease, 1)
        self.display.sync()

    def open_field(self, field):
        """The field with all its words selected: typing takes their place."""
        # Not twice on the same spot: that takes what lies under the line.
        self.turn += 1
        aside = 20 * (self.turn % 6)
        if field == "answer":
            # Once: with a choice open the panel has other things there.
            if self.turn == 1:
                self.click(SECOND_SCENE)
                time.sleep(3)
            self.click(CHOICE)
            time.sleep(3)
            self.click((ANSWER[0] + aside, ANSWER[1]))
        elif field == "name":
            self.click(NAME)
        else:
            self.click(CARD_1)
            time.sleep(3)
            self.click((LINE[0] - aside, LINE[1]))
        time.sleep(2.5)
        self.key("a", "Control_L")
        time.sleep(1)

    def save(self, field, before, seconds):
        """Ctrl+S; whether the file has other words than `before` now."""
        self.key("s", "Control_L")
        until = time.time() + seconds
        while self.words(field) == before:
            if time.time() > until:
                return False
            time.sleep(0.3)
        time.sleep(1)
        return True

    def leave(self):
        self.key(ESC)
        time.sleep(1)
        self.click(SCENES)
        time.sleep(3)

    def words(self, field):
        name, of = FIELDS[field]
        return of(json.loads((self.project / f"scenes/{name}.json").read_text(encoding="utf-8")))


FIELDS = {
    "line": ("welcome", lambda scene: next(step for step in scene["steps"] if step["type"] == "line")["text"]),
    "name": ("welcome", lambda scene: scene["title"]),
    "answer": ("workshop", lambda scene: next(step for step in scene["steps"] if step["type"] == "choice")["options"][0]["label"]),
}


def measure(binary, row, in_order, runs):
    """What each run left in the file, and what was typed."""
    field, target, gap, slow = ROWS[row]
    results = []
    with tempfile.TemporaryDirectory(prefix="vn-key-order-", ignore_cleanup_errors=True) as work:
        editor = Editor(binary, Path(work), in_order, slow)
        try:
            # The project is open once words typed slowly reach its file.
            for _ in range(6):
                before = editor.words(field)
                editor.open_field(field)
                for letter in "ready":
                    editor.key(letter)
                    time.sleep(0.5)
                if editor.save(field, before, 8):
                    break
            else:
                raise SystemExit(f"key order: the editor takes no words ({row})")
            editor.leave()
            again = 0
            while len(results) < runs:
                before = editor.words(field)
                editor.open_field(field)
                text = f"run {'abcdefghij'[editor.turn % 10]} one two three four five six"
                for letter in text:
                    editor.key("space" if letter == " " else letter)
                    time.sleep(gap / 1000)
                (editor.key if target == ESC else editor.click)(target)
                # After all the keys above, in the same queue.
                time.sleep(0.3)
                if editor.save(field, before, 45):
                    results.append((editor.words(field), text))
                else:
                    # Not one letter: the click did not open the field. Not a run.
                    again += 1
                    print(f"key order: the field did not open, once more ({row})", file=sys.stderr)
                    if again > 5:
                        raise SystemExit(f"key order: the field does not open ({row})")
                editor.leave()
        finally:
            editor.close()
    return results


def unfit(binary):
    """Why this editor can't be measured; None when it can."""
    if not binary.is_file():
        return f"no editor at {binary}"
    page = ROOT / "vn-editor/ui/dist/index.html"
    if not page.is_file():
        return "vn-editor/ui is not built"
    made = binary.read_bytes()
    # Printed by debug builds only (src-tauri/src/lib.rs).
    if b"[vn-editor] player templates: " not in made:
        return "not a debug build"
    script = re.search(r"assets/index-[\w-]+\.js", page.read_text(encoding="utf-8")).group()
    if script.encode() not in made:
        return "the editor does not have the interface in vn-editor/ui/dist: made by plain cargo, or older"
    sources = subprocess.run(["git", "ls-files", "-z", "Cargo.lock", "vn-core", "vn-export", "vn-editor/src-tauri", "vn-editor/ui/src"],
                             cwd=ROOT, capture_output=True, check=True, text=True).stdout.split("\0")
    for name in filter(None, sources):
        source = ROOT / name
        if source.is_file() and source.stat().st_mtime > binary.stat().st_mtime:
            return f"the editor is older than {name}"
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("editor", nargs="?", default=ROOT / "target/debug/vn-editor", type=Path)
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--jobs", type=int, default=6, help="editors open at the same time")
    parser.add_argument("--only", help="rows with this in their name")
    args = parser.parse_args()
    reason = unfit(args.editor)
    if reason:
        sys.exit(f"key order: {reason}.\nBuild it as the top of scripts/key-order.py says.")
    rows = [row for row in ROWS if not args.only or args.only in row]
    with ThreadPoolExecutor(args.jobs) as pool:
        made = {(row, in_order): pool.submit(measure, args.editor.resolve(), row, in_order, args.runs)
                for row in rows for in_order in (False, True)}
    lost = {False: 0, True: 0}
    print("| field, then | keys, a second | a key takes the page | before: kept | after: kept |")
    print("|---|---|---|---|---|")
    for row in rows:
        kept = {}
        for in_order in (False, True):
            results = made[row, in_order].result()
            lost[in_order] += sum(got != text for got, text in results)
            kept[in_order] = ", ".join(str(len(got)) if text.startswith(got) else f"{got!r}" for got, text in results)
        _, _, gap, slow = ROWS[row]
        print(f"| {row} | {1000 // gap} | +{slow} ms | {kept[False]} | {kept[True]} of {len(results[0][1])} |")
    if lost[True]:
        sys.exit(f"key order: {lost[True]} runs lost letters")
    if not lost[False]:
        sys.exit("key order: nothing was lost before the fix either: the page is not slow enough")
    print("key order: ok")


if __name__ == "__main__":
    main()
