#!/usr/bin/env python3
"""Measure native player frame rate at a chosen window size (default 1920x1080).

Run under a display; on a headless box use xvfb-run, for example:
    xvfb-run -a --server-args="-screen 0 1920x1080x24" \
        python3 scripts/perf/native_perf.py
The script compiles scripts/perf/swapshim.c with cc, resizes the player window,
counts glXSwapBuffers over a steady-state window and writes a JSON report.
Requires python-xlib (already used by the QA harness) and a C compiler.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--player", default="dist/templates/linux/vn-player",
                   help="player binary, relative to repo root (default: dist/templates/linux/vn-player)")
    p.add_argument("--bundle", default="dist/perf/game.vnb",
                   help="bundle path, relative to repo root (default: dist/perf/game.vnb)")
    p.add_argument("--out", default="dist/perf/native", help="output directory (default: dist/perf/native)")
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--seconds", type=float, default=5.0)
    p.add_argument("--scenes", default="perf_off,perf_blur12,perf_blur24")
    return p.parse_args()


def resolve(path):
    p = Path(path)
    return p if p.is_absolute() else ROOT / p


def main():
    args = parse_args()
    player = resolve(args.player)
    bundle = resolve(args.bundle)
    out = resolve(args.out)
    out.mkdir(parents=True, exist_ok=True)
    if not player.exists():
        print(f"missing player binary {player} — run scripts/build-player.sh linux web", file=sys.stderr)
        return 2
    if not bundle.exists():
        print(f"missing bundle {bundle} — see scripts/perf/README.md", file=sys.stderr)
        return 2
    if "DISPLAY" not in os.environ:
        print("DISPLAY is not set; run under xvfb-run (see scripts/perf/README.md)", file=sys.stderr)
        return 2
    try:
        from Xlib import X, display
    except ImportError:
        print("python-xlib is required (pip install python-xlib or use the QA box Python)", file=sys.stderr)
        return 2

    shim = out / "swapshim.so"
    cc = shutil.which("cc") or shutil.which("gcc")
    if not cc:
        print("a C compiler (cc/gcc) is required to build scripts/perf/swapshim.c", file=sys.stderr)
        return 2
    subprocess.run([cc, "-shared", "-fPIC", "-O2", str(ROOT / "scripts/perf/swapshim.c"), "-ldl", "-o", str(shim)], check=True)

    dpy = display.Display()
    root = dpy.screen().root

    def find_window():
        for _ in range(150):
            for w in root.query_tree().children:
                try:
                    a = w.get_attributes()
                    g = w.get_geometry()
                    if a.map_state == X.IsViewable and g.width > 320 and g.height > 240:
                        return w
                except Exception:
                    pass
            time.sleep(0.05)
        return None

    results = {
        "renderer_note": "native GL; on a headless box this is Xvfb + Mesa software (llvmpipe), not a GPU",
        "viewport": f"{args.width}x{args.height}",
        "scenes": {},
    }
    tmp = Path(tempfile.mkdtemp(prefix="vn-perf-", dir=out))
    try:
        for scene in [s for s in args.scenes.split(",") if s]:
            data = tmp / f"data-{scene}"
            os.makedirs(data / "vn-maker/perf_qa")
            with open(data / "vn-maker/perf_qa/persistent.json", "w") as f:
                json.dump({"format_version": 2, "settings": {"text_speed": 1000}}, f)
            log = tmp / f"swap-{scene}.log"
            env = dict(os.environ)
            env["XDG_DATA_HOME"] = str(data)
            env["VN_SWAP_LOG"] = str(log)
            env["LD_PRELOAD"] = str(shim)
            proc = subprocess.Popen(
                [str(player), "--bundle", str(bundle), "--start-scene", scene],
                cwd=str(player.parent),
                env=env,
                stdout=open(tmp / f"{scene}.log", "w"),
                stderr=subprocess.STDOUT,
            )
            try:
                win = find_window()
                if win is None:
                    print(f"{scene}: no player window found", file=sys.stderr)
                    continue
                win.configure(x=0, y=0, width=args.width, height=args.height)
                win.set_input_focus(X.RevertToParent, X.CurrentTime)
                dpy.sync()
                time.sleep(1.5)
                geo = win.get_geometry()
                t0 = time.monotonic()
                time.sleep(args.seconds)
                t1 = time.monotonic()
                if shutil.which("import"):
                    subprocess.run(["import", "-window", "root", str(out / f"{scene}.png")], check=False)
            finally:
                proc.terminate()
                try:
                    proc.wait(timeout=4)
                except Exception:
                    proc.kill()
            stamps = []
            if log.exists():
                stamps = [float(x) for x in log.read_text().split()]
            in_window = [t for t in stamps if t0 <= t <= t1]
            n = len(in_window)
            if n < 2:
                print(f"{scene}: no swaps recorded", file=sys.stderr)
                continue
            dur = in_window[-1] - in_window[0]
            deltas = sorted(in_window[i + 1] - in_window[i] for i in range(n - 1))
            stats = {
                "fps": round((n - 1) / dur, 1) if dur > 0 else 0.0,
                "swaps": n,
                "avg_ms": round(1000 * dur / (n - 1), 1) if dur > 0 else 0.0,
                "p50_ms": round(deltas[len(deltas) // 2] * 1000, 1),
                "p95_ms": round(deltas[int(len(deltas) * 0.95)] * 1000, 1),
                "max_ms": round(deltas[-1] * 1000, 1),
            }
            results["scenes"][scene] = stats
            print(f"{scene}: window={geo.width}x{geo.height} {json.dumps(stats)}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    results["timestamp"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    (out / "native-perf.json").write_text(json.dumps(results, indent=2))
    print(f"wrote {out / 'native-perf.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
