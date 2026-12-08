#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
output="$(mktemp -d)"
trap 'rm -rf "$output"' EXIT

mkdir -p "$output/vendor" dist
rustc --edition 2024 --target wasm32-unknown-unknown --crate-type cdylib \
  -C opt-level=s -C panic=abort -C strip=symbols site/engine.rs -o "$output/engine.wasm"
cp site/index.html site/style.css site/*.mjs "$output/"
cp site/vendor/* "$output/vendor/"
cp docs/icon.png docs/example.csv data/UPSTREAM_LICENSE "$output/"
rsync -a --delete "$output/" dist/
