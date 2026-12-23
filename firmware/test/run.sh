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
