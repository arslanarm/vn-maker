#!/usr/bin/env python3
"""Fail if a package's normal+build dependency tree has a non-permissive licence.

Usage: check-licenses.py <package> [--features f1,f2] [--allow-mpl]

Licences are SPDX expressions: an `OR` is satisfied by any acceptable branch,
an `AND` needs every branch. Empty/missing licence metadata is an error.
vn-player (ships in games) never allows MPL; vn-export may pass --allow-mpl.
"""
import json
import re
import subprocess
import sys

ALLOWED = {
    "0bsd", "apache-2.0", "bsd-2-clause", "bsd-3-clause", "bsd-3-clause-clear",
    "cc0-1.0", "cc-by-3.0", "cc-by-4.0", "isc", "mit", "mit-0", "ncsa",
    "ofl-1.1", "postgresql", "unicode-3.0", "unicode-dfs-2016", "unlicense",
    "wtfpl", "zlib", "zlib-acknowledgement", "blessing", "bsl-1.0",
}


def tokenize(expression: str):
    # Crates commonly write "MIT/Apache-2.0"; treat "/" as SPDX OR.
    return re.findall(r"\(|\)|AND|OR|WITH|/|[A-Za-z0-9.+\-]+", expression)


def allowed(expression: str, allow_mpl: bool) -> bool:
    tokens = tokenize(expression)
    if not tokens:
        return False
    position = 0

    def parse_or() -> bool:
        nonlocal position
        value = parse_and()
        while position < len(tokens) and tokens[position] in ("OR", "/"):
            position += 1
            value = parse_and() or value
        return value

    def parse_and() -> bool:
        nonlocal position
        value = parse_atom()
        while position < len(tokens) and tokens[position] == "AND":
            position += 1
            value = parse_atom() and value
        return value

    def parse_atom() -> bool:
        nonlocal position
        if position >= len(tokens):
            return False
        token = tokens[position]
        position += 1
        if token == "(":
            value = parse_or()
            if position < len(tokens) and tokens[position] == ")":
                position += 1
            return value
        if token == ")":
            return False
        if token.upper() == "WITH":
            # A dangling WITH is malformed; the exception itself is not a licence.
            return False
        identifier = token.lower()
        if position < len(tokens) and tokens[position].upper() == "WITH":
            # Apache-2.0 WITH LLVM-exception: the exception does not change the
            # base licence requirements.
            position += 1
            if position < len(tokens):
                position += 1
        if identifier == "mpl-2.0":
            return allow_mpl
        return identifier in ALLOWED

    result = parse_or()
    return result and position == len(tokens)


def main() -> int:
    args = sys.argv[1:]
    if not args:
        print("usage: check-licenses.py <package> [--features f] [--allow-mpl]", file=sys.stderr)
        return 2
    package = args[0]
    features = None
    allow_mpl = False
    index = 1
    while index < len(args):
        if args[index] == "--features":
            index += 1
            features = args[index]
        elif args[index] == "--allow-mpl":
            allow_mpl = True
        else:
            print(f"unknown argument {args[index]}", file=sys.stderr)
            return 2
        index += 1

    tree_args = [
        "cargo", "tree", "-p", package,
        "--target", "all", "-e", "normal,build", "--prefix", "none",
        "--format", "{p}|{l}",
    ]
    if features:
        tree_args += ["--features", features]
    try:
        tree = subprocess.run(tree_args, check=True, capture_output=True, text=True).stdout
    except subprocess.CalledProcessError as error:
        print(error.stderr, file=sys.stderr)
        return 2

    # Cargo may colour `{l}` on CI even when piped; strip ANSI first.
    tree = re.sub(r"\x1b\[[0-9;]*m", "", tree)
    packages = []
    for line in tree.splitlines():
        if "|" not in line or line.startswith("["):
            continue
        package_part, license_part = line.rsplit("|", 1)
        license_part = re.sub(r"\s*\(\*\)\s*$", "", license_part).strip()
        parts = package_part.replace(" (*)", "").split()
        if len(parts) < 2:
            continue
        name = parts[0]
        version = parts[1].lstrip("v").split("(")[0]
        if name.startswith("vn-"):
            continue
        packages.append((name, version, license_part))

    packages = sorted(set(packages))
    violations = []
    for name, version, expression in sorted(packages):
        if not expression:
            violations.append((name, version, "no licence metadata"))
        elif not allowed(expression, allow_mpl):
            violations.append((name, version, expression))

    if violations:
        print(f"{package}: non-permissive licences:", file=sys.stderr)
        for name, version, expression in violations:
            print(f"  {name} {version} — {expression}", file=sys.stderr)
        return 1
    suffix = " (MPL allowed)" if allow_mpl else ""
    print(f"{package}: no forbidden licences{suffix}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
