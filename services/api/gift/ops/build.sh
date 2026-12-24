#!/bin/bash
# Run in the fresh server release directory populated by git archive.
set -euo pipefail
test "$(id -u)" = 0
case "$PWD" in
  /opt/icao/testing/gift/releases/*) base=icao-testing-api;;
  /opt/icao/production/gift/releases/*) base=icao-api;;
  *) exit 2;;
esac
sha=${PWD##*/}
[[ $sha =~ ^[a-f0-9]{40}$ ]]
docker inspect --format '{{.Image}}' "$base" > image-id
mkdir -p compiled
docker run --rm --network none --memory=2200m --cpus=1.5 --entrypoint sh \
  -v "$PWD:/source:ro" -v "$PWD/compiled:/target" "$(cat image-id)" -ec '
    cd /app
    cp -R /source/services/api/. services/api/
    cp -R /source/packages/contracts/. packages/contracts/
    mkdir -p src/vendor
    cp /source/src/vendor/qrcodegen.ts src/vendor/
    cd services/api
    ./node_modules/.bin/tsc -p gift/tsconfig.json
    node gift/build.mjs
    node -e "require(\"./dist/gift-build/gift/server.js\")"
    cp -R dist/gift-build/. /target/
    cp -R ../../packages/contracts/src /target/contracts
    chmod -R a+rX /target
  '
