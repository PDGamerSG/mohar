#!/bin/sh
# Compiles the sketch. Needs arduino-cli with the esp32 core and the PubSubClient library, and provision.h.
set -e
cd "$(dirname "$0")"
mkdir -p mohar_pack/src
cp ../src/mohar_agent.[ch] ../vendor/monocypher/*.[ch] mohar_pack/src/
arduino-cli compile --fqbn esp32:esp32:esp32 --warnings default --output-dir build mohar_pack
