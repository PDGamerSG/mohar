#!/bin/sh
# Native tests with address and undefined-behaviour checks on.
set -e
cd "$(dirname "$0")/.."
V=vendor/monocypher
${CC:-cc} -std=c99 -O1 -g -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all \
  -Isrc -I$V test/agent_test.c src/mohar_agent.c $V/monocypher.c $V/monocypher-ed25519.c -o test/agent_test
./test/agent_test
${CC:-cc} -std=c99 -O1 -g -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all \
  -Isrc -I$V ../examples/minimal_host.c src/mohar_agent.c $V/monocypher.c $V/monocypher-ed25519.c -o test/minimal_host
./test/minimal_host
${CC:-cc} -std=c99 -O1 -g -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all \
  -Isrc -I$V test/login_test.c src/mohar_login.c src/mohar_agent.c $V/monocypher.c $V/monocypher-ed25519.c -o test/login_test
./test/login_test
${CC:-cc} -std=c99 -O1 -g -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all \
  -Isrc -I$V test/charter_test.c src/mohar_charter.c $V/monocypher.c $V/monocypher-ed25519.c -o test/charter_test
./test/charter_test
# The ESP32 sketch itself, on a stand-in board. The folder is a copy, laid out the way the Arduino builder wants it.
S=test/sketch
rm -rf $S && mkdir -p $S/src && cp esp32/mohar_pack/mohar_pack.ino test/board/provision.h $S/ && cp src/mohar_agent.[ch] $V/*.[ch] $S/src/
for f in mohar_agent monocypher monocypher-ed25519; do ${CC:-cc} -std=c99 -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all -c $S/src/$f.c -o $S/$f.o; done
${CXX:-c++} -std=c++17 -O1 -g -Wall -Wextra -Werror -Wno-missing-field-initializers -fsanitize=address,undefined -fno-sanitize-recover=all \
  -I$S -I$S/src -Itest/board test/sketch_test.cpp $S/*.o -o test/sketch_test
./test/sketch_test
