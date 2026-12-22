#!/bin/sh
# Compiles the native test suite for the ESP32 and runs it in Espressif's emulator.
# Needs arduino-cli with the esp32 core, and qemu-system-xtensa (github.com/espressif/qemu) on the path.
set -e
cd "$(dirname "$0")"
S=board_test/src
rm -rf "$S" && mkdir -p "$S/src" "$S/test"
cp ../src/mohar_agent.[ch] ../vendor/monocypher/*.[ch] "$S/src/"
cp ../vendor/monocypher/*.h "$S/test/"
cp ../test/agent_test.c "$S/test/agent_test.inc"
arduino-cli compile --fqbn esp32:esp32:esp32:FlashMode=dio,FlashFreq=40 --output-dir build/test board_test
IMAGE=build/test/board_test.ino.merged.bin
: > build/test/out.txt
qemu-system-xtensa -nographic -machine esp32 -drive "file=$IMAGE,if=mtd,format=raw" \
  -global driver=timer.esp32.timg,property=wdt_disable,value=true > build/test/out.txt 2>&1 < /dev/null &
Q=$!
trap 'kill $Q 2>/dev/null || true' EXIT
i=0
while [ $i -lt "${LIMIT:-900}" ] && kill -0 $Q 2>/dev/null; do
  grep -q "MOHAR BOARD TEST \(PASSED\|FAILED\)\|abort()\|Guru Meditation" build/test/out.txt && break
  sleep 2; i=$((i + 2))
done
sleep 1
cat build/test/out.txt
grep -q "MOHAR BOARD TEST PASSED" build/test/out.txt
