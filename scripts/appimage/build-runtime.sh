#!/bin/bash
set -euo pipefail
case "${1:-}" in
  ''|--check) ;;
  *) echo 'Usage: build-runtime.sh [--check]' >&2; exit 2 ;;
esac
revision=8f39b89e2ac31e1640b3d3f7e9a5108e6ce805fa
output="$(pwd)/test-output/appimage-runtime"
if [[ "${1:-}" == --check ]]; then
  mkdir -p test-output
  output=$(mktemp -d "$PWD/test-output/runtime-check.XXXXXX")
  echo "Runtime verification directory: $output"
fi
context="$(mktemp -d)"
trap 'rm -rf "$context"' EXIT
mkdir -p "$output"
curl -q --config scripts/appimage/runtime.curlrc -fLsS "https://codeload.github.com/AppImage/type2-runtime/tar.gz/$revision" -o "$context/upstream.tar.gz"
echo "c449eb42c2190820872631f5e22f8e15b1e985a36dc4a9e2de3585bb7536c785  $context/upstream.tar.gz" | sha256sum -c -
docker pull alpine:3.21
base=$(docker image inspect alpine:3.21 --format '{{index .RepoDigests 0}}')
cp scripts/appimage/runtime.Dockerfile "$context/Dockerfile"
cp scripts/appimage/runtime-build.sh scripts/appimage/runtime-sources.py scripts/appimage/runtime.curlrc "$context/"
docker build --build-arg "ALPINE_IMAGE=$base" -t yingkuang-appimage-runtime "$context"
options=()
if [[ "${1:-}" == --check ]]; then
  docker run --rm --network none --entrypoint python3 \
    --volume "$PWD/scripts:/qa:ro" yingkuang-appimage-runtime /qa/test_appimage_sources.py -v
  # Reproduce the release outage without changing host DNS or production builds.
  options+=(--add-host musl.libc.org:127.0.0.1)
fi
docker run --rm "${options[@]}" --volume "$output:/out" yingkuang-appimage-runtime
printf '%s\n' "$base" > "$output/ALPINE-IMAGE.txt"
cp scripts/appimage/runtime.Dockerfile scripts/appimage/runtime-build.sh scripts/appimage/runtime-sources.py scripts/appimage/runtime.curlrc scripts/appimage/build-runtime.sh "$output/"
# Dynamic dependencies would invalidate the static runtime source inventory.
if readelf -l "$output/runtime-x86_64" | grep -q INTERP; then
    echo 'Runtime unexpectedly depends on a host ELF interpreter' >&2
    exit 1
fi
"$output/runtime-x86_64" --appimage-version
