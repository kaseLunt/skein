#!/usr/bin/env bash
# Per-scenario metrics summaries (spec §8.1), committed under docs/metrics/ so a pull request
# shows how a change moves custody, identity, NEES, error, age and message load.
#   bash tools/metrics/summaries.sh           rewrite docs/metrics/*.json and Cut Off's custody figure
#   bash tools/metrics/summaries.sh --check   fail if a committed summary or the figure is out of date
set -euo pipefail
cd "$(dirname "$0")/../.."
cargo build --release -p skein-cli
out=docs/metrics
if [ "${1:-}" = "--check" ]; then out=target/metrics; fi
mkdir -p "$out"
stale=0
cases=0
while read -r name scenario seed || [ -n "${name:-}" ]; do
  case "${name:-#}" in \#*) continue ;; esac
  ./target/release/skein run --scenario "$scenario" --seed "$seed" --out "$out/$name.json"
  cases=$((cases + 1))
  if [ "$out" != docs/metrics ] && ! cmp -s "$out/$name.json" "docs/metrics/$name.json"; then
    echo "docs/metrics/$name.json is out of date: run bash tools/metrics/summaries.sh and commit it" >&2
    diff "docs/metrics/$name.json" "$out/$name.json" | head -n 40 >&2 || true
    stale=1
  fi
done < tools/metrics/cases.txt
# The custody-over-time figure (M2 spec §13): Cut Off, ideal channel against radio with its cut.
./target/release/skein custody-series --scenario scenarios/cut-off.json --seed 1 --out "$out/cut-off-custody.json" --svg "$out/cut-off-custody.svg"
if [ "$out" != docs/metrics ]; then
  for f in cut-off-custody.json cut-off-custody.svg; do
    if ! cmp -s "$out/$f" "docs/metrics/$f"; then echo "docs/metrics/$f is out of date: run bash tools/metrics/summaries.sh and commit it" >&2; stale=1; fi
  done
fi
if [ "$cases" -eq 0 ]; then
  echo "metrics FAILED: tools/metrics/cases.txt lists no cases" >&2
  exit 1
fi
exit "$stale"
