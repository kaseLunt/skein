#!/usr/bin/env bash
# Native vs WASM determinism check: every case must produce identical per-tick digests.
set -euo pipefail
cd "$(dirname "$0")/../.."
wasm-pack build crates/skein-wasm --release --target nodejs --out-dir pkg-node --out-name skein_wasm
cargo build --release -p skein-cli
mkdir -p target/parity
while read -r name scenario seed ticks inputs || [ -n "${name:-}" ]; do
  case "${name:-#}" in \#*) continue ;; esac
  ./target/release/skein digest --scenario "$scenario" --seed "$seed" --ticks "$ticks" --inputs "$inputs" --out "target/parity/$name-native.json"
  node tools/parity/run-wasm.mjs --scenario "$scenario" --seed "$seed" --ticks "$ticks" --inputs "$inputs" --out "target/parity/$name-wasm.json"
  node tools/parity/compare.mjs "target/parity/$name-native.json" "target/parity/$name-wasm.json"
done < tools/parity/cases.txt
