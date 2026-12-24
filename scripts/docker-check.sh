#!/bin/sh
# Builds the image, starts it with the values in .env.example, and waits until /api/health answers.
set -eu
cd "$(dirname "$0")/.."
docker build -q -t mohar:check . >/dev/null
id=$(docker run -d --env-file .env.example -p 127.0.0.1::8787 mohar:check)
trap 'docker rm -f "$id" >/dev/null 2>&1' EXIT
at=$(docker port "$id" 8787/tcp | head -n 1)
for _ in $(seq 1 30); do
  if curl -sf "http://$at/api/health"; then echo; echo "PASS  the image serves /api/health"; exit 0; fi
  sleep 1
done
docker logs "$id"
echo "FAIL  /api/health did not answer within 30 seconds"
exit 1
