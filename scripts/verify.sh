#!/bin/sh
# Runs the checks of .github/workflows/test.yml on your own computer, from a clean checkout, with no key and no account.
#   scripts/verify.sh
#   SKIP_DOCKER=1 scripts/verify.sh
# Needs Node 24 or newer, a C and C++ compiler (cc, c++), and Docker unless it is skipped.
# On GitHub the server tests also use a real Postgres and Neo4j. Here they use the embedded Postgres, and one Neo4j test is skipped.
# The Android app and the emulated ESP32 have workflows of their own: android.yml and esp32.yml.
set -eu
cd "$(dirname "$0")/.."
step() { printf '\n==> %s\n' "$1"; }

step "Install locked packages"
npm ci --no-audit --no-fund
step "Battery program in C, and the ESP32 sketch on a stand-in board"
npm run test:c
step "Types"
npm run check
step "Server tests"
npm test
step "Attack the battery program"
npm run attack
if [ "${SKIP_DOCKER:-0}" = 1 ]; then
  printf '\nAll checks passed. Docker was skipped.\n'
else
  step "Docker image"
  scripts/docker-check.sh
  printf '\nAll checks passed.\n'
fi
