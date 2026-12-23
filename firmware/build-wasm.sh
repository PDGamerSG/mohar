#!/bin/sh
# Builds the battery agent to WebAssembly. Needs zig (or: pip install ziglang, then ZIG="python3 -m ziglang").
set -e
cd "$(dirname "$0")"
V=vendor/monocypher
${ZIG:-zig} cc -target wasm32-wasi -mexec-model=reactor -Os -std=c11 -Wall -Wextra -Werror -s \
  -Isrc -I$V src/mohar_agent.c src/mohar_login.c src/mohar_charter.c src/mohar_wasm.c $V/monocypher.c $V/monocypher-ed25519.c -o mohar_agent.wasm
ls -l mohar_agent.wasm
