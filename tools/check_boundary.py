#!/usr/bin/env python3
"""Fail if the crate-level information boundary is broken.

skein-autonomy may depend only on skein-model among workspace crates, because skein-engine is
where world truth lives. skein-model depends on no workspace crate.
"""
import json
import subprocess
import sys

FORBIDDEN = {
    "skein-model": {"skein-autonomy", "skein-engine", "skein-wasm", "skein-cli"},
    "skein-autonomy": {"skein-engine", "skein-wasm", "skein-cli"},
}


def main() -> int:
    meta = json.loads(subprocess.run(
        ["cargo", "metadata", "--format-version", "1"],
        check=True, capture_output=True, text=True,
    ).stdout)
    name_of = {p["id"]: p["name"] for p in meta["packages"]}
    id_of = {p["name"]: p["id"] for p in meta["packages"] if p["source"] is None}
    deps = {n["id"]: n["deps"] for n in meta["resolve"]["nodes"]}

    def closure(root: str) -> set[str]:
        seen, stack = set(), [root]
        while stack:
            for dep in deps[stack.pop()]:
                if not any(k["kind"] in (None, "build") for k in dep["dep_kinds"]):
                    continue
                if dep["pkg"] not in seen:
                    seen.add(dep["pkg"])
                    stack.append(dep["pkg"])
        return {name_of[p] for p in seen}

    failures = []
    for crate, forbidden in FORBIDDEN.items():
        bad = closure(id_of[crate]) & forbidden
        if bad:
            failures.append(f"{crate} depends on {sorted(bad)}")
    if failures:
        print("information boundary broken: " + "; ".join(failures))
        return 1
    print("information boundary ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
