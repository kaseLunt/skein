#!/usr/bin/env bash
# Per-scenario metrics summaries (spec §8.1), committed under docs/metrics/ so a pull request
# shows how a change moves custody, identity, NEES, error, age and message load.
#   bash tools/metrics/summaries.sh           rewrite docs/metrics/*.json
#   bash tools/metrics/summaries.sh --check   fail if a committed summary is out of date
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
if [ "$cases" -eq 0 ]; then
  echo "metrics FAILED: tools/metrics/cases.txt lists no cases" >&2
  exit 1
fi
exit "$stale"
