#!/usr/bin/env python3
"""Fail if a package's normal dependency tree contains forbidden licences.

Usage: check-licenses.py <package> [feature]... -- <forbidden substring>...
The package's own crates (vn-*) are ignored. MPL-2.0 is allowed for the editor
(via Tauri notices) but not in vn-player; pass the forbidden list accordingly.
"""
import json
import subprocess
import sys

args = sys.argv[1:]
if "--" not in args:
    sys.exit("usage: check-licenses.py <package> [features] -- <forbidden>")
split = args.index("--")
package, features = args[0], args[1:split]
forbidden = [value.lower() for value in args[split + 1:]]
if not forbidden:
    sys.exit("no forbidden licence substrings given")

tree_args = ["cargo", "tree", "-p", package, "-e", "normal", "--prefix", "none"]
if features:
    tree_args += ["--features", ",".join(features)]
tree = subprocess.run(tree_args, check=True, capture_output=True, text=True).stdout

wanted = set()
for line in tree.splitlines():
    parts = line.split()
    if len(parts) >= 2 and not parts[0].startswith("["):
        version = parts[1].lstrip("v")
        if not parts[0].startswith("vn-"):
            wanted.add((parts[0], version))

metadata = json.loads(
    subprocess.run(
        ["cargo", "metadata", "--format-version", "1"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
)
licenses = {}
for pkg in metadata["packages"]:
    licenses[(pkg["name"], pkg["version"])] = pkg.get("license") or ""

violations = []
for name, version in sorted(wanted):
    license_text = licenses.get((name, version), "")
    lowered = license_text.lower()
    if any(term in lowered for term in forbidden):
        violations.append((name, version, license_text))

if violations:
    print(f"{package}: forbidden licences in the dependency tree:", file=sys.stderr)
    for name, version, license_text in violations:
        print(f"  {name} {version} — {license_text}", file=sys.stderr)
    sys.exit(1)
print(f"{package}: no forbidden licences ({', '.join(forbidden)})")
