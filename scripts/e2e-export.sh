#!/usr/bin/env bash
# End-to-end export check: demo project -> one-call export -> run the result.
#
#   scripts/e2e-export.sh                 # linux windows web (builds missing templates)
#   scripts/e2e-export.sh linux web       # only the given targets
#
# The exporter auto-discovers the full font cached by scripts/fetch-font.sh (or
# falls back to the committed placeholder), so run fetch-font.sh first for the
# real pipeline.
#
# Linux: unpacks `<Game>-linux.tar.gz`, checks the 0755 mode, runs the player
# `--headless` for both demo branches and in a window for the save pictures and
# the letters a font lacks (scripts/smoke-save-pictures.py, smoke-letters.py; on
# a non-Linux host the binary is only inspected). Windows: unpacks the zip and runs it natively or under Wine when
# available. macOS: needs a manually built `dist/templates/macos/vn-player.app`
# (CI no longer builds macOS templates); runs its binary on macOS, otherwise
# checks the .app layout. web: checks the zip
# layout and that `<title>` is the game title.
set -euo pipefail

cd "$(dirname "$0")/.."

OUT="dist/e2e-export"
TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
    TARGETS=(linux windows web)
fi

wants() { local t; for t in "${TARGETS[@]}"; do [ "$t" = "$1" ] && return 0; done; return 1; }

# A check left out for a missing package, repeated in the last lines.
SKIPPED=""

PY=python3
command -v python3 >/dev/null 2>&1 || PY=python

is_darwin=0; [ "$(uname -s)" = "Darwin" ] && is_darwin=1
is_windows=0; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) is_windows=1 ;; esac

template_for() {
    case "$1" in
        linux) echo "dist/templates/linux/vn-player" ;;
        web) echo "dist/templates/web/vn-player.wasm" ;;
        windows) echo "dist/templates/windows/vn-player.exe" ;;
        macos) echo "dist/templates/macos/vn-player.app/Contents/MacOS/vn-player" ;;
    esac
}

# Empty output means current; otherwise prints the specific stale reason.
template_problem() {
    local target="$1" template="$2"
    [ -f "$template" ] || { echo "player binary is missing"; return 1; }
    [ -f "dist/templates/$target/template.json" ] || { echo "template.json is missing"; return 1; }
    case "$target" in
        web)
            for file in index.html mq_js_bundle.js vn_localstorage.js vn_screenshot.js vn_preview.js vn_loader.js vn_bundle.js; do
                [ -f "dist/templates/web/$file" ] || { echo "web file $file is missing"; return 1; }
            done
            ;;
        macos)
            [ -f "dist/templates/macos/vn-player.app/Contents/Info.plist" ] || { echo "macOS Info.plist is missing"; return 1; }
            ;;
    esac
    "$PY" - "examples/demo/project.json" "examples/demo/theme.json" "dist/templates/$target/template.json" <<'PYEOF'
import json, os, sys
project = int(json.load(open(sys.argv[1])).get("format_version", 0))
theme = 0
if os.path.exists(sys.argv[2]):
    theme = int(json.load(open(sys.argv[2])).get("theme_version", 1))
template = json.load(open(sys.argv[3]))
format_version = int(template.get("format_version", 0))
if "theme_version" not in template:
    print("template.json has no theme_version")
    sys.exit(1)
if "animations_version" not in template:
    print("template.json has no animations_version")
    sys.exit(1)
if int(template["animations_version"]) < 1:
    print(f"template.json declares animations v{template['animations_version']}, expected 1 (player animation loader)")
    sys.exit(1)
if "screens_version" not in template:
    print("template.json has no screens_version")
    sys.exit(1)
if int(template["screens_version"]) != 1:
    print(f"template.json declares screens v{template['screens_version']}, expected 1 (full screens + jukebox)")
    sys.exit(1)
if "hotspots_version" not in template:
    print("template.json has no hotspots_version")
    sys.exit(1)
if int(template["hotspots_version"]) != 1:
    print(f"template.json declares hotspots v{template['hotspots_version']}, expected 1 (hotspots screen)")
    sys.exit(1)
if "achievements_version" not in template:
    print("template.json has no achievements_version")
    sys.exit(1)
if int(template["achievements_version"]) != 1:
    print(f"template.json declares achievements v{template['achievements_version']}, expected 1")
    sys.exit(1)
if "player_fonts_version" not in template:
    print("template.json has no player_fonts_version")
    sys.exit(1)
if int(template["player_fonts_version"]) != 1:
    print(f"template.json declares player fonts v{template['player_fonts_version']}, expected 1")
    sys.exit(1)
if "character_placement_version" not in template:
    print("template.json has no character_placement_version")
    sys.exit(1)
if int(template["character_placement_version"]) != 1:
    print(f"template.json declares character placement v{template['character_placement_version']}, expected 1")
    sys.exit(1)
if "sprite_layer_version" not in template:
    print("template.json has no sprite_layer_version")
    sys.exit(1)
if int(template["sprite_layer_version"]) != 1:
    print(f"template.json declares sprite layer v{template['sprite_layer_version']}, expected 1")
    sys.exit(1)
if "caption_styling_version" not in template:
    print("template.json has no caption_styling_version")
    sys.exit(1)
if int(template["caption_styling_version"]) != 1:
    print(f"template.json declares caption styling v{template['caption_styling_version']}, expected 1")
    sys.exit(1)
if "drawn_details_version" not in template:
    print("template.json has no drawn_details_version")
    sys.exit(1)
if int(template["drawn_details_version"]) != 1:
    print(f"template.json declares drawn details v{template['drawn_details_version']}, expected 1")
    sys.exit(1)
if "hotspot_styling_version" not in template:
    print("template.json has no hotspot_styling_version")
    sys.exit(1)
if int(template["hotspot_styling_version"]) != 1:
    print(f"template.json declares hotspot styling v{template['hotspot_styling_version']}, expected 1")
    sys.exit(1)
if "credits_styling_version" not in template:
    print("template.json has no credits_styling_version")
    sys.exit(1)
if int(template["credits_styling_version"]) != 1:
    print(f"template.json declares credits styling v{template['credits_styling_version']}, expected 1")
    sys.exit(1)
if "credits_autoscroll_version" not in template:
    print("template.json has no credits_autoscroll_version")
    sys.exit(1)
if int(template["credits_autoscroll_version"]) != 1:
    print(f"template.json declares credits autoscroll v{template['credits_autoscroll_version']}, expected 1")
    sys.exit(1)
if "control_sounds_version" not in template:
    print("template.json has no control_sounds_version")
    sys.exit(1)
if int(template["control_sounds_version"]) != 1:
    print(f"template.json declares control sounds v{template['control_sounds_version']}, expected 1")
    sys.exit(1)
if "title_divider_version" not in template:
    print("template.json has no title_divider_version")
    sys.exit(1)
if int(template["title_divider_version"]) != 1:
    print(f"template.json declares title divider v{template['title_divider_version']}, expected 1")
    sys.exit(1)
if "asset_credits_screen_version" not in template:
    print("template.json has no asset_credits_screen_version")
    sys.exit(1)
if int(template["asset_credits_screen_version"]) != 1:
    print(f"template.json declares asset credits screen v{template['asset_credits_screen_version']}, expected 1")
    sys.exit(1)
if "quick_tooltip_strings_version" not in template:
    print("template.json has no quick_tooltip_strings_version")
    sys.exit(1)
if int(template["quick_tooltip_strings_version"]) != 1:
    print(f"template.json declares quick tooltip strings v{template['quick_tooltip_strings_version']}, expected 1")
    sys.exit(1)
if "empty_slot_align_version" not in template:
    print("template.json has no empty_slot_align_version")
    sys.exit(1)
if int(template["empty_slot_align_version"]) != 1:
    print(f"template.json declares empty slot align v{template['empty_slot_align_version']}, expected 1")
    sys.exit(1)
if "text_colors_version" not in template:
    print("template.json has no text_colors_version")
    sys.exit(1)
if int(template["text_colors_version"]) != 1:
    print(f"template.json declares text colors v{template['text_colors_version']}, expected 1")
    sys.exit(1)
if "save_back_button_version" not in template:
    print("template.json has no save_back_button_version")
    sys.exit(1)
if int(template["save_back_button_version"]) != 1:
    print(f"template.json declares save back button v{template['save_back_button_version']}, expected 1")
    sys.exit(1)
if "menu_line_color_version" not in template:
    print("template.json has no menu_line_color_version")
    sys.exit(1)
if int(template["menu_line_color_version"]) != 1:
    print(f"template.json declares menu line color v{template['menu_line_color_version']}, expected 1")
    sys.exit(1)
if "choice_hint_version" not in template:
    print("template.json has no choice_hint_version")
    sys.exit(1)
if int(template["choice_hint_version"]) != 1:
    print(f"template.json declares choice hint v{template['choice_hint_version']}, expected 1")
    sys.exit(1)
if "quick_word_margin_version" not in template:
    print("template.json has no quick_word_margin_version")
    sys.exit(1)
if int(template["quick_word_margin_version"]) != 1:
    print(f"template.json declares quick word margin v{template['quick_word_margin_version']}, expected 1")
    sys.exit(1)
if "choice_last_line_version" not in template:
    print("template.json has no choice_last_line_version")
    sys.exit(1)
if int(template["choice_last_line_version"]) != 1:
    print(f"template.json declares choice last line v{template['choice_last_line_version']}, expected 1")
    sys.exit(1)
if "letter_fallback_version" not in template:
    print("template.json has no letter_fallback_version")
    sys.exit(1)
if int(template["letter_fallback_version"]) != 1:
    print(f"template.json declares letter fallback v{template['letter_fallback_version']}, expected 1")
    sys.exit(1)
if "effect_scrub_version" not in template:
    print("template.json has no effect_scrub_version")
    sys.exit(1)
if int(template["effect_scrub_version"]) != 1:
    print(f"template.json declares effect scrub v{template['effect_scrub_version']}, expected 1")
    sys.exit(1)
if "scene_transition_scrub_version" not in template:
    print("template.json has no scene_transition_scrub_version")
    sys.exit(1)
if int(template["scene_transition_scrub_version"]) != 1:
    print(f"template.json declares scene transition scrub v{template['scene_transition_scrub_version']}, expected 1")
    sys.exit(1)
if "still_lead_in_version" not in template:
    print("template.json has no still_lead_in_version")
    sys.exit(1)
if int(template["still_lead_in_version"]) != 2:
    print(f"template.json declares still lead-in v{template['still_lead_in_version']}, expected 2")
    sys.exit(1)
if "swap_keeps_stage_version" not in template:
    print("template.json has no swap_keeps_stage_version")
    sys.exit(1)
if int(template["swap_keeps_stage_version"]) != 1:
    print(f"template.json declares swap keeps stage v{template['swap_keeps_stage_version']}, expected 1")
    sys.exit(1)
if "caption_text_version" not in template:
    print("template.json has no caption_text_version")
    sys.exit(1)
if int(template["caption_text_version"]) != 1:
    print(f"template.json declares caption text v{template['caption_text_version']}, expected 1")
    sys.exit(1)
theme_version = int(template["theme_version"])
if format_version < project:
    print(f"template.json supports format v{format_version}, project is v{project}")
    sys.exit(1)
if theme_version < theme:
    print(f"template.json supports theme v{theme_version}, project theme is v{theme}")
    sys.exit(1)
PYEOF
}

# Build templates that this machine can build when missing or stale. macOS
# templates come from CI.
for target in "${TARGETS[@]}"; do
    template=$(template_for "$target")
    [ -n "$template" ] || { echo "unknown target: $target" >&2; exit 2; }
    reason=$(template_problem "$target" "$template") || {
        case "$target" in
            linux|web|windows)
                echo "==> rebuilding $target template ($reason)"
                scripts/build-player.sh "$target" ;;
            macos)
                echo "error: macOS template is stale ($reason); rebuild it in CI" >&2
                exit 1
                ;;
        esac
    }
done

echo "==> building vn-export-cli"
cargo build -q -p vn-export --bin vn-export-cli
CLI="target/debug/vn-export-cli"
export VN_EXPORT_ROOT="$(pwd)"

rm -rf "$OUT"
mkdir -p "$OUT"

for target in "${TARGETS[@]}"; do
    echo "==> export: $target"
    "$CLI" examples/demo --target "$target" --templates dist/templates --out "$OUT"
done

GAME=$(find "$OUT" -maxdepth 1 \( -name '*-linux.tar.gz' -o -name '*-windows.zip' \
    -o -name '*-web.zip' -o -name '*-macos.zip' \) | head -n 1)
[ -n "$GAME" ] || { echo "no export outputs found" >&2; exit 1; }
BASE=$(basename "$GAME")
BASE=${BASE%-linux.tar.gz}; BASE=${BASE%-windows.zip}; BASE=${BASE%-web.zip}; BASE=${BASE%-macos.zip}
echo "game name: $BASE"

check_licenses() {
    local dir="$1"
    [ -f "$dir/OFL-player-font.txt" ] || { echo "missing $dir/OFL-player-font.txt" >&2; exit 1; }
    [ -f "$dir/OFL-game-font.txt" ] || { echo "missing $dir/OFL-game-font.txt" >&2; exit 1; }
    [ -f "$dir/THIRD_PARTY.txt" ] || { echo "missing $dir/THIRD_PARTY.txt" >&2; exit 1; }
}

run_headless() {
    local label="$1"
    shift
    local out status choice
    for choice in 0 1; do
        echo "==> run $label --headless --choices $choice"
        status=0
        out=$("$@" --headless --choices "$choice" 2>&1) || status=$?
        if [ "$status" -ne 0 ]; then
            echo "---- $label --choices $choice failed (exit $status); output: ----" >&2
            printf '%s\n' "$out" | tail -n 25 >&2
            return 1
        fi
        # A GUI-subsystem build may have no stdout on Windows; exit 0 is the
        # authoritative success signal.
        if [ -n "$out" ] && ! printf '%s\n' "$out" | grep -q "ok: reached the end"; then
            echo "---- $label --choices $choice unexpected output: ----" >&2
            printf '%s\n' "$out" | tail -n 25 >&2
            return 1
        fi
    done
    echo "$label: both choices reached the end"
}

if wants linux; then
    TARBALL="$OUT/$BASE-linux.tar.gz"
    [ -f "$TARBALL" ] || { echo "missing $TARBALL" >&2; exit 1; }
    LINUX_UNPACK="$OUT/linux-unpacked"
    rm -rf "$LINUX_UNPACK"; mkdir -p "$LINUX_UNPACK"
    PYTHONWARNINGS=ignore::DeprecationWarning "$PY" -m tarfile -e "$TARBALL" "$LINUX_UNPACK"
    GAME_DIR="$LINUX_UNPACK/$BASE-linux"
    game_vnb="$GAME_DIR/game.vnb"
    check_licenses "$GAME_DIR/licenses"
    [ -f "$game_vnb" ] || { echo "missing game.vnb in $GAME_DIR" >&2; exit 1; }
    mode=$(stat -c '%a' "$GAME_DIR/$BASE" 2>/dev/null || stat -f '%Lp' "$GAME_DIR/$BASE")
    echo "==> linux player mode: $mode"
    [ "$mode" = "755" ] || { echo "player is not 0755" >&2; exit 1; }
    if [ "$(uname -s)" = "Linux" ]; then
        run_headless "linux" "$GAME_DIR/$BASE"
        # In a window: the pictures in the save slots and the S screenshot.
        # Skipped only when a package is not installed; anything else is a failure.
        missing=$(python3 -c '
from importlib.util import find_spec
print(*[package for module, package in (("Xlib", "python3-xlib"), ("PIL", "python3-pil")) if not find_spec(module)])')
        command -v xvfb-run >/dev/null 2>&1 || missing="xvfb $missing"
        if [ -z "$missing" ]; then
            echo "==> run linux in a window: save pictures"
            xvfb-run -a --server-args="-screen 0 1280x720x24" \
                python3 scripts/smoke-save-pictures.py "$GAME_DIR/$BASE"
            if [ -f assets-cache/fonts/NotoSans-Regular.ttf ]; then
                echo "==> run linux in a window: letters the font lacks"
                xvfb-run -a --server-args="-screen 0 1280x720x24" \
                    python3 scripts/smoke-letters.py "$CLI"
            else
                SKIPPED="SKIPPED: the Linux letters check, no fonts: run scripts/fetch-font.sh"
                echo "$SKIPPED"
            fi
        else
            SKIPPED="SKIPPED: the Linux save pictures and letters checks, not installed: $missing"
            echo "$SKIPPED"
        fi
    else
        echo "not on Linux: skipping the Linux binary run (mode/structure checked)"
    fi
fi

if wants windows; then
    WIN_DIR="$OUT/win-unpacked"
    rm -rf "$WIN_DIR"; mkdir -p "$WIN_DIR"
    "$PY" -m zipfile -e "$OUT/$BASE-windows.zip" "$WIN_DIR"
    [ -f "$WIN_DIR/$BASE.exe" ] || { echo "missing $BASE.exe in windows zip" >&2; exit 1; }
    [ -f "$WIN_DIR/game.vnb" ] || { echo "missing game.vnb in windows zip" >&2; exit 1; }
    check_licenses "$WIN_DIR/licenses"
    if [ "$is_windows" = 1 ]; then
        run_headless "windows" "$WIN_DIR/$BASE.exe"
    elif command -v wine >/dev/null 2>&1; then
        run_headless "windows (wine)" env WINEDEBUG=-all wine "$WIN_DIR/$BASE.exe"
    else
        echo "wine not installed: skipping the windows run (structure checked)"
    fi
fi

if wants macos; then
    MAC_ZIP="$OUT/$BASE-macos.zip"
    [ -f "$MAC_ZIP" ] || { echo "missing $MAC_ZIP" >&2; exit 1; }
    MAC_DIR="$OUT/macos-unpacked"
    rm -rf "$MAC_DIR"; mkdir -p "$MAC_DIR"
    if [ "$is_darwin" = 1 ]; then
        ditto -x -k "$MAC_ZIP" "$MAC_DIR"
    elif command -v unzip >/dev/null 2>&1; then
        unzip -q "$MAC_ZIP" -d "$MAC_DIR"
    else
        echo "need ditto or unzip to unpack the macOS zip" >&2
        exit 1
    fi
    APP="$MAC_DIR/$BASE.app"
    EXE="$APP/Contents/MacOS/$BASE"
    [ -x "$EXE" ] || { echo "macOS app executable is missing or not 0755: $EXE" >&2; exit 1; }
    [ -f "$APP/Contents/Resources/game.vnb" ] || { echo "missing Resources/game.vnb" >&2; exit 1; }
    check_licenses "$APP/Contents/Resources/licenses"
    if [ "$is_darwin" = 1 ]; then
        run_headless "macos" "$EXE"
    else
        echo "not on macOS: skipping the .app run (mode/structure checked)"
    fi
fi

if wants web; then
    echo "==> check web zip"
    "$PY" - "$OUT/$BASE-web.zip" examples/demo/project.json <<'PYEOF'
import json, sys, zipfile
archive, project_json = sys.argv[1], sys.argv[2]
title = json.load(open(project_json, encoding="utf-8"))["title"]
with zipfile.ZipFile(archive) as z:
    names = set(z.namelist())
    for required in ["index.html", "mq_js_bundle.js", "vn_localstorage.js",
                     "vn_screenshot.js", "vn_preview.js", "vn_loader.js", "vn_bundle.js", "vn-player.wasm", "game.vnb",
                     "licenses/OFL-player-font.txt",
                     "licenses/OFL-game-font.txt", "licenses/THIRD_PARTY.txt"]:
        assert required in names, f"web zip missing {required}"
    html = z.read("index.html").decode("utf-8")
    assert f"<title>{title}</title>" in html, "web page title is not the game title"
    assert '<html lang="en">' in html, "web page does not say the language of the story"
print("web zip structure and title: ok")
PYEOF
fi

# The editor's scrub bar and stage caption typing are preview-only
# (`effect_scrub_version`, `scene_transition_scrub_version`,
# `still_lead_in_version`, `caption_text_version`, `swap_keeps_stage_version`): a real player template
# from before them must still export, not be refused.
OLD_TARGET=""
for candidate in web linux; do
    if wants "$candidate"; then OLD_TARGET="$candidate"; break; fi
done
if [ -n "$OLD_TARGET" ]; then
    echo "==> export with a $OLD_TARGET template from before effect_scrub_version, scene_transition_scrub_version, still_lead_in_version, caption_text_version and swap_keeps_stage_version"
    OLD_TEMPLATES="$OUT/old-scrub-templates"
    OLD_OUT="$OUT/old-scrub-out"
    rm -rf "$OLD_TEMPLATES" "$OLD_OUT"
    mkdir -p "$OLD_TEMPLATES" "$OLD_OUT"
    cp -R "dist/templates/$OLD_TARGET" "$OLD_TEMPLATES/$OLD_TARGET"
    "$PY" - "$OLD_TEMPLATES/$OLD_TARGET/template.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("effect_scrub_version", None) == 1, "built template should declare effect_scrub_version 1"
assert meta.pop("scene_transition_scrub_version", None) == 1, "built template should declare scene_transition_scrub_version 1"
assert meta.pop("still_lead_in_version", None) == 2, "built template should declare still_lead_in_version 2"
assert meta.pop("caption_text_version", None) == 1, "built template should declare caption_text_version 1"
assert meta.pop("swap_keeps_stage_version", None) == 1, "built template should declare swap_keeps_stage_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
PYEOF
    "$CLI" examples/demo --target "$OLD_TARGET" --templates "$OLD_TEMPLATES" --out "$OLD_OUT"
    OLD_GAME=$(find "$OLD_OUT" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    [ -n "$OLD_GAME" ] || { echo "export with a template without effect_scrub_version produced nothing" >&2; exit 1; }
    echo "old template without effect_scrub_version, scene_transition_scrub_version, still_lead_in_version, caption_text_version and swap_keeps_stage_version: export ok ($(basename "$OLD_GAME"))"
    rm -rf "$OLD_TEMPLATES" "$OLD_OUT"
fi

# The asset authors page (`asset_credits_screen_version`): needed only when the
# theme turns it on and some file has a credit it lists. A copy of the demo
# with per-file credits: an older template refuses it in plain words, the
# built one packs asset_credits.json, which also names the theme's own font by its
# licence file (#9efjegsa); with only CC0 credits and no font of its own the
# older template still exports and the bundle has no such file.
if [ -n "$OLD_TARGET" ]; then
    echo "==> asset authors page with a $OLD_TARGET template from before asset_credits_screen_version"
    AC_DIR="$OUT/asset-credits"
    rm -rf "$AC_DIR"
    mkdir -p "$AC_DIR/templates" "$AC_DIR/out-old" "$AC_DIR/out-new" "$AC_DIR/out-free"
    cp -R examples/demo "$AC_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$AC_DIR/templates/$OLD_TARGET"
    "$PY" - "$AC_DIR/templates/$OLD_TARGET/template.json" "$AC_DIR/project" cc_by <<'PYEOF'
import json, sys
template, project, licence = sys.argv[1], sys.argv[2], sys.argv[3]
meta = json.load(open(template, encoding="utf-8"))
assert meta.pop("asset_credits_screen_version", None) == 1, "built template should declare asset_credits_screen_version 1"
json.dump(meta, open(template, "w", encoding="utf-8"))
data = json.load(open(f"{project}/project.json", encoding="utf-8"))
data["format_version"] = 10
data["assets"] = {"assets/images/bg_rooftop.png": {"licence": licence, "author": "Jane Doe", "source": "https://example.org/rooftop"}}
json.dump(data, open(f"{project}/project.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
theme = json.load(open(f"{project}/theme.json", encoding="utf-8"))
theme.setdefault("extras", {}).setdefault("credits", {})["asset_credits"] = True
json.dump(theme, open(f"{project}/theme.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
    if "$CLI" "$AC_DIR/project" --target "$OLD_TARGET" --templates "$AC_DIR/templates" --out "$AC_DIR/out-old" >"$AC_DIR/old.log" 2>&1; then
        echo "an older template exported a game with the asset authors page" >&2; exit 1
    fi
    grep -q "asset authors page" "$AC_DIR/old.log" || { echo "older template refused without the plain message:" >&2; cat "$AC_DIR/old.log" >&2; exit 1; }
    echo "older template refused: $(grep -o 'it cannot show the asset authors page[^;]*' "$AC_DIR/old.log" | head -n 1)"
    "$CLI" "$AC_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$AC_DIR/out-new"
    check_asset_credits() {
        "$PY" - "$1" "$2" <<'PYEOF'
import io, sys, tarfile, zipfile
archive, want = sys.argv[1], sys.argv[2] == "yes"
if archive.endswith(".zip"):
    with zipfile.ZipFile(archive) as z:
        name = next(n for n in z.namelist() if n.endswith("game.vnb"))
        bundle = z.read(name)
else:
    with tarfile.open(archive) as t:
        member = next(m for m in t.getmembers() if m.name.endswith("game.vnb"))
        bundle = t.extractfile(member).read()
names = zipfile.ZipFile(io.BytesIO(bundle)).namelist()
has = "asset_credits.json" in names
assert has == want, f"asset_credits.json in game.vnb: {has}, expected {want}"
if want:
    text = zipfile.ZipFile(io.BytesIO(bundle)).read("asset_credits.json").decode("utf-8")
    assert '"author": "Jane Doe"' in text and '"licence": "cc_by"' in text, text
    assert "Red Hat" in text and '"licence": "ofl"' in text, text
    assert "assets/" not in text, "asset_credits.json must not carry paths"
print(f"game.vnb asset_credits.json present={has}: ok")
PYEOF
    }
    NEW_GAME=$(find "$AC_DIR/out-new" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    check_asset_credits "$NEW_GAME" yes
    "$PY" - "$AC_DIR/project/project.json" "$AC_DIR/project/theme.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
theme = json.load(open(sys.argv[2], encoding="utf-8"))
del theme["fonts"]
json.dump(theme, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
data = json.load(open(path, encoding="utf-8"))
data["assets"]["assets/images/bg_rooftop.png"]["licence"] = "cc0"
json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
    "$CLI" "$AC_DIR/project" --target "$OLD_TARGET" --templates "$AC_DIR/templates" --out "$AC_DIR/out-free"
    FREE_GAME=$(find "$AC_DIR/out-free" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    check_asset_credits "$FREE_GAME" no
    echo "asset authors page: older template refused with lines, exports without them; built template packs the page"
    rm -rf "$AC_DIR"
fi

# The title divider is a narrow gate: a template from before
# `title_divider_version` still exports the demo (its line is the old one) and
# refuses, with a plain message, a project whose line was changed.
if [ -n "$OLD_TARGET" ]; then
    echo "==> export with a $OLD_TARGET template from before title_divider_version"
    OLD_TEMPLATES="$OUT/old-divider-templates"
    OLD_OUT="$OUT/old-divider-out"
    OLD_PROJECT="$OUT/old-divider-project"
    rm -rf "$OLD_TEMPLATES" "$OLD_OUT" "$OLD_PROJECT"
    mkdir -p "$OLD_TEMPLATES" "$OLD_OUT"
    cp -R "dist/templates/$OLD_TARGET" "$OLD_TEMPLATES/$OLD_TARGET"
    "$PY" - "$OLD_TEMPLATES/$OLD_TARGET/template.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("title_divider_version", None) == 1, "built template should declare title_divider_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
PYEOF
    "$CLI" examples/demo --target "$OLD_TARGET" --templates "$OLD_TEMPLATES" --out "$OLD_OUT"
    cp -R examples/demo "$OLD_PROJECT"
    "$PY" - "$OLD_PROJECT/theme.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
theme = json.load(open(path, encoding="utf-8"))
theme.setdefault("title", {})["divider"] = {"enabled": False}
json.dump(theme, open(path, "w", encoding="utf-8"), indent=2)
PYEOF
    if "$CLI" "$OLD_PROJECT" --target "$OLD_TARGET" --templates "$OLD_TEMPLATES" --out "$OLD_OUT/changed" > "$OUT/old-divider.log" 2>&1; then
        echo "a template without title_divider_version exported a changed title divider" >&2
        exit 1
    fi
    grep -q "title divider v1" "$OUT/old-divider.log" || { cat "$OUT/old-divider.log" >&2; echo "no plain title divider message" >&2; exit 1; }
    echo "old template without title_divider_version: demo exports, changed divider refused"
    rm -rf "$OLD_TEMPLATES" "$OLD_OUT" "$OLD_PROJECT" "$OUT/old-divider.log"
fi

# Quick menu tooltip words (`quick_tooltip_strings_version`): needed only when
# the theme changes a tooltip from the built-in English. An older template
# refuses Russian tooltips in plain words and still exports the default ones;
# the built template packs the changed words into game.vnb.
if [ -n "$OLD_TARGET" ]; then
    echo "==> quick menu tooltips with a $OLD_TARGET template from before quick_tooltip_strings_version"
    QT_DIR="$OUT/quick-tooltips"
    rm -rf "$QT_DIR"
    mkdir -p "$QT_DIR/templates" "$QT_DIR/out-old" "$QT_DIR/out-new" "$QT_DIR/out-default"
    cp -R examples/demo "$QT_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$QT_DIR/templates/$OLD_TARGET"
    "$PY" - "$QT_DIR/templates/$OLD_TARGET/template.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("quick_tooltip_strings_version", None) == 1, "built template should declare quick_tooltip_strings_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
PYEOF
    "$CLI" "$QT_DIR/project" --target "$OLD_TARGET" --templates "$QT_DIR/templates" --out "$QT_DIR/out-default"
    echo "older template with the built-in English tooltips: export ok"
    "$PY" - "$QT_DIR/project/theme.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
theme = json.load(open(path, encoding="utf-8"))
quick = theme.setdefault("strings", {}).setdefault("quick", {})
quick["quicksave_tooltip"] = "Быстрое сохранение (F5)"
quick["skip_tooltip"] = "Пропустить прочитанное (удерживайте Ctrl)"
json.dump(theme, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
    if "$CLI" "$QT_DIR/project" --target "$OLD_TARGET" --templates "$QT_DIR/templates" --out "$QT_DIR/out-old" >"$QT_DIR/old.log" 2>&1; then
        echo "an older template exported a game with changed quick menu tooltips" >&2; exit 1
    fi
    grep -q "quick menu tooltips" "$QT_DIR/old.log" || { echo "older template refused without the plain message:" >&2; cat "$QT_DIR/old.log" >&2; exit 1; }
    echo "older template refused: $(grep -o 'it shows the quick menu tooltips[^;]*' "$QT_DIR/old.log" | head -n 1)"
    "$CLI" "$QT_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$QT_DIR/out-new"
    QT_GAME=$(find "$QT_DIR/out-new" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    "$PY" - "$QT_GAME" <<'PYEOF'
import io, json, sys, tarfile, zipfile
archive = sys.argv[1]
if archive.endswith(".zip"):
    with zipfile.ZipFile(archive) as z:
        bundle = z.read(next(n for n in z.namelist() if n.endswith("game.vnb")))
else:
    with tarfile.open(archive) as t:
        bundle = t.extractfile(next(m for m in t.getmembers() if m.name.endswith("game.vnb"))).read()
theme = json.loads(zipfile.ZipFile(io.BytesIO(bundle)).read("theme.json").decode("utf-8"))
quick = theme["strings"]["quick"]
assert quick["quicksave_tooltip"] == "Быстрое сохранение (F5)", quick
assert quick["skip_tooltip"] == "Пропустить прочитанное (удерживайте Ctrl)", quick
print("game.vnb theme carries the Russian quick menu tooltips: ok")
PYEOF
    echo "quick menu tooltips: older template refuses changed words, exports defaults; built template packs them"
    rm -rf "$QT_DIR"
fi

# The left edge of a save list (`empty_slot_align_version`): needed only when
# the theme sets it. An older template refuses it in plain words and still
# exports a theme without the field; the built template packs the field.
if [ -n "$OLD_TARGET" ]; then
    echo "==> save list edge with a $OLD_TARGET template from before empty_slot_align_version"
    SA_DIR="$OUT/slot-align"
    rm -rf "$SA_DIR"
    mkdir -p "$SA_DIR/templates" "$SA_DIR/out-old" "$SA_DIR/out-new" "$SA_DIR/out-default"
    cp -R examples/demo "$SA_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$SA_DIR/templates/$OLD_TARGET"
    "$PY" - "$SA_DIR/templates/$OLD_TARGET/template.json" "$SA_DIR/project/theme.json" <<'PYEOF'
import json, sys
path, theme = sys.argv[1:]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("empty_slot_align_version", None) == 1, "built template should declare empty_slot_align_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
assert "empty_align" not in open(theme, encoding="utf-8").read(), "the demo should not set empty_align"
PYEOF
    "$CLI" "$SA_DIR/project" --target "$OLD_TARGET" --templates "$SA_DIR/templates" --out "$SA_DIR/out-default"
    echo "older template without save_slots.empty_align: export ok"
    "$PY" - "$SA_DIR/project/theme.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
theme = json.load(open(path, encoding="utf-8"))
theme.setdefault("save_slots", {})["empty_align"] = "left"
json.dump(theme, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
    if "$CLI" "$SA_DIR/project" --target "$OLD_TARGET" --templates "$SA_DIR/templates" --out "$SA_DIR/out-old" >"$SA_DIR/old.log" 2>&1; then
        echo "an older template exported a game with save_slots.empty_align" >&2; exit 1
    fi
    grep -q "empty save slots" "$SA_DIR/old.log" || { echo "older template refused without the plain message:" >&2; cat "$SA_DIR/old.log" >&2; exit 1; }
    echo "older template refused: $(grep -o 'it cannot line up the empty save slots[^;]*' "$SA_DIR/old.log" | head -n 1)"
    "$CLI" "$SA_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$SA_DIR/out-new"
    SA_GAME=$(find "$SA_DIR/out-new" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    "$PY" - "$SA_GAME" <<'PYEOF'
import io, json, sys, tarfile, zipfile
archive = sys.argv[1]
if archive.endswith(".zip"):
    with zipfile.ZipFile(archive) as z:
        bundle = z.read(next(n for n in z.namelist() if n.endswith("game.vnb")))
else:
    with tarfile.open(archive) as t:
        bundle = t.extractfile(next(m for m in t.getmembers() if m.name.endswith("game.vnb"))).read()
theme = json.loads(zipfile.ZipFile(io.BytesIO(bundle)).read("theme.json").decode("utf-8"))
assert theme["save_slots"]["empty_align"] == "left", theme["save_slots"]
PYEOF
    echo "save list edge: older template refuses it, exports themes without it; built template packs it"
    rm -rf "$SA_DIR"
fi

# Words of a button's state and the values in Settings in colours of their own
# (`text_colors_version`): needed only when the theme sets one. An older template refuses it in plain words and still
# exports a theme without the field; the built template packs the field.
if [ -n "$OLD_TARGET" ]; then
    echo "==> text colours with a $OLD_TARGET template from before text_colors_version"
    TC_DIR="$OUT/text-colors"
    rm -rf "$TC_DIR"
    mkdir -p "$TC_DIR/templates" "$TC_DIR/out-old" "$TC_DIR/out-new" "$TC_DIR/out-default"
    cp -R examples/demo "$TC_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$TC_DIR/templates/$OLD_TARGET"
    "$PY" - "$TC_DIR/templates/$OLD_TARGET/template.json" "$TC_DIR/project/theme.json" <<'PYEOF'
import json, sys
path, theme = sys.argv[1:]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("text_colors_version", None) == 1, "built template should declare text_colors_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
text = open(theme, encoding="utf-8").read()
assert "text_color" not in text and "value_color" not in text, "the demo should not set text colours"
PYEOF
    "$CLI" "$TC_DIR/project" --target "$OLD_TARGET" --templates "$TC_DIR/templates" --out "$TC_DIR/out-default"
    echo "older template without text colours: export ok"
    "$PY" - "$TC_DIR/project/theme.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
theme = json.load(open(path, encoding="utf-8"))
theme.setdefault("menus", {}).setdefault("slider", {})["value_color"] = "#2b241d"
theme["menus"].setdefault("button", {})["text_colors"] = {"pressed": "#000000"}
json.dump(theme, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
    if "$CLI" "$TC_DIR/project" --target "$OLD_TARGET" --templates "$TC_DIR/templates" --out "$TC_DIR/out-old" >"$TC_DIR/old.log" 2>&1; then
        echo "an older template exported a game with text colours of its own" >&2; exit 1
    fi
    grep -q "a colour of their own" "$TC_DIR/old.log" || { echo "older template refused without the plain message:" >&2; cat "$TC_DIR/old.log" >&2; exit 1; }
    echo "older template refused: $(grep -o 'it cannot give the words[^;]*' "$TC_DIR/old.log" | head -n 1)"
    "$CLI" "$TC_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$TC_DIR/out-new"
    TC_GAME=$(find "$TC_DIR/out-new" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    "$PY" - "$TC_GAME" <<'PYEOF'
import io, json, sys, tarfile, zipfile
archive = sys.argv[1]
if archive.endswith(".zip"):
    with zipfile.ZipFile(archive) as z:
        bundle = z.read(next(n for n in z.namelist() if n.endswith("game.vnb")))
else:
    with tarfile.open(archive) as t:
        bundle = t.extractfile(next(m for m in t.getmembers() if m.name.endswith("game.vnb"))).read()
theme = json.loads(zipfile.ZipFile(io.BytesIO(bundle)).read("theme.json").decode("utf-8"))
assert theme["menus"]["slider"]["value_color"] == "#2b241d", theme["menus"]["slider"]
assert theme["menus"]["button"]["text_colors"] == {"pressed": "#000000"}, theme["menus"]["button"]
PYEOF
    echo "text colours: older template refuses them, exports themes without them; built template packs them"
    rm -rf "$TC_DIR"
fi

# The Back button of the save screens, the colour of the menus' lines, the hint
# of a choice, the space beside quick menu words and the line kept on screen during
# a choice: a gate each, needed only when the theme sets the field. An
# older template refuses each in plain words; the built template packs them.
if [ -n "$OLD_TARGET" ]; then
    echo "==> screen words with a $OLD_TARGET template from before their gates"
    SW_DIR="$OUT/screen-words"
    rm -rf "$SW_DIR"
    mkdir -p "$SW_DIR/templates" "$SW_DIR/out-old" "$SW_DIR/out-new" "$SW_DIR/out-default"
    cp -R examples/demo "$SW_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$SW_DIR/templates/$OLD_TARGET"
    "$PY" - "$SW_DIR/templates/$OLD_TARGET/template.json" "$SW_DIR/project/theme.json" <<'PYEOF'
import json, sys
path, theme = sys.argv[1:]
meta = json.load(open(path, encoding="utf-8"))
for key in ["save_back_button_version", "menu_line_color_version", "choice_hint_version", "quick_word_margin_version", "choice_last_line_version"]:
    assert meta.pop(key, None) == 1, f"built template should declare {key} 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
text = open(theme, encoding="utf-8").read()
assert "back_button" not in text and "line_color" not in text and "word_margin" not in text and "keep_last_line" not in text, "the demo should not set these fields"
PYEOF
    "$CLI" "$SW_DIR/project" --target "$OLD_TARGET" --templates "$SW_DIR/templates" --out "$SW_DIR/out-default"
    echo "older template without the fields: export ok"
    cp "$SW_DIR/project/theme.json" "$SW_DIR/theme.json"
    for case in \
        'save_slots|back_button|true|no Back button on the Save and Load screens' \
        'menus|line_color|"#b9a98a"|only in blue' \
        'strings.hints|choice|"Pick one"|no hint about the keys of a choice' \
        'quick_bar|word_margin|7|no space beside the words of the quick menu' \
        'choices|keep_last_line|true|hides the line while the player picks'; do
        IFS='|' read -r SW_AT SW_KEY SW_VALUE SW_WORDS <<<"$case"
        "$PY" - "$SW_DIR/theme.json" "$SW_DIR/project/theme.json" "$SW_AT" "$SW_KEY" "$SW_VALUE" <<'PYEOF'
import json, sys
source, path, at, key, value = sys.argv[1:]
theme = json.load(open(source, encoding="utf-8"))
part = theme
for name in at.split("."):
    part = part.setdefault(name, {})
part[key] = json.loads(value)
json.dump(theme, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
        if "$CLI" "$SW_DIR/project" --target "$OLD_TARGET" --templates "$SW_DIR/templates" --out "$SW_DIR/out-old" >"$SW_DIR/old.log" 2>&1; then
            echo "an older template exported a game with $SW_AT.$SW_KEY" >&2; exit 1
        fi
        grep -q "$SW_WORDS" "$SW_DIR/old.log" || { echo "older template refused $SW_AT.$SW_KEY without the plain message:" >&2; cat "$SW_DIR/old.log" >&2; exit 1; }
        echo "older template refused $SW_AT.$SW_KEY"
        "$CLI" "$SW_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$SW_DIR/out-new"
    done
    echo "screen words: older template refuses them, exports themes without them; built template packs them"
    rm -rf "$SW_DIR"
fi

# Letters a font lacks (`letter_fallback_version`): needed only when the game
# has such letters. An older template refuses them in plain words and still
# exports the demo without them; the built template packs the second font.
if [ -n "$OLD_TARGET" ] && [ -f assets-cache/fonts/NotoSans-Regular.ttf ]; then
    echo "==> letters a font lacks with a $OLD_TARGET template from before letter_fallback_version"
    LF_DIR="$OUT/letter-fallback"
    rm -rf "$LF_DIR"
    mkdir -p "$LF_DIR/templates" "$LF_DIR/out-old" "$LF_DIR/out-new" "$LF_DIR/out-default"
    cp -R examples/demo "$LF_DIR/project"
    cp -R "dist/templates/$OLD_TARGET" "$LF_DIR/templates/$OLD_TARGET"
    "$PY" - "$LF_DIR/templates/$OLD_TARGET/template.json" <<'PYEOF'
import json, sys
path = sys.argv[1]
meta = json.load(open(path, encoding="utf-8"))
assert meta.pop("letter_fallback_version", None) == 1, "built template should declare letter_fallback_version 1"
json.dump(meta, open(path, "w", encoding="utf-8"))
PYEOF
    "$CLI" "$LF_DIR/project" --target "$OLD_TARGET" --templates "$LF_DIR/templates" --out "$LF_DIR/out-default"
    echo "older template without such letters: export ok"
    "$PY" - "$LF_DIR/project" <<'PYEOF'
import json, sys
root = sys.argv[1]
def edit(name, change):
    path = f"{root}/{name}"
    data = json.load(open(path, encoding="utf-8"))
    change(data)
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
edit("theme.json", lambda theme: theme.update(fonts={}))
def line(scene):
    next(step for step in scene["steps"] if step["type"] == "line")["text"] = "\u0490\u0430\u043d\u043e\u043a"
edit("scenes/rooftop.json", line)
PYEOF
    if "$CLI" "$LF_DIR/project" --target "$OLD_TARGET" --templates "$LF_DIR/templates" --out "$LF_DIR/out-old" >"$LF_DIR/old.log" 2>&1; then
        echo "an older template exported a game with letters it can't draw" >&2; exit 1
    fi
    grep -q "leaves a blank spot" "$LF_DIR/old.log" || { echo "older template refused without the plain message:" >&2; cat "$LF_DIR/old.log" >&2; exit 1; }
    echo "older template refused: $(grep -o 'it leaves a blank spot[^;]*' "$LF_DIR/old.log" | head -n 1)"
    "$CLI" "$LF_DIR/project" --target "$OLD_TARGET" --templates dist/templates --out "$LF_DIR/out-new"
    LF_GAME=$(find "$LF_DIR/out-new" -maxdepth 1 \( -name "*-$OLD_TARGET.zip" -o -name "*-$OLD_TARGET.tar.gz" \) | head -n 1)
    "$PY" - "$LF_GAME" <<'PYEOF'
import io, sys, tarfile, zipfile
archive = sys.argv[1]
if archive.endswith(".zip"):
    with zipfile.ZipFile(archive) as z:
        names = z.namelist()
        bundle = z.read(next(n for n in names if n.endswith("game.vnb")))
else:
    with tarfile.open(archive) as t:
        names = t.getnames()
        bundle = t.extractfile(next(m for m in t.getmembers() if m.name.endswith("game.vnb"))).read()
packed = zipfile.ZipFile(io.BytesIO(bundle))
size = len(packed.read("assets/fonts/game-letters.ttf"))
assert 0 < size < 20000, size
assert any(name.endswith("licenses/OFL-game-letters-font.txt") for name in names), names
print(f"second font in the game: {size} bytes, with its licence")
PYEOF
    rm -rf "$LF_DIR"
fi

echo "==> e2e export passed: ${TARGETS[*]}"
[ -z "$SKIPPED" ] || echo "$SKIPPED"
