#!/usr/bin/env bash
# Run from the repository root. Each CI worker owns its Vite and Xvfb processes.
set -euo pipefail
port=${WEBKIT_PORT:-1422}
url="http://127.0.0.1:$port"
export GDK_BACKEND=x11
mkdir -p test-output
log="test-output/vite-$port.log"
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$port" --strictPort >"$log" 2>&1 &
server=$!
cleanup() {
  local status=$?
  kill "$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
  if ((status)); then tail -40 "$log" >&2; fi
}
trap cleanup EXIT
ready=false
for attempt in {1..100}; do
  kill -0 "$server" 2>/dev/null || break
  if grep -q 'Local:' "$log" && curl --noproxy 127.0.0.1 --max-time 2 -fs "$url/" >/dev/null; then
    ready=true
    break
  fi
  sleep 0.25
done
if [[ $ready != true ]]; then echo "Vite failed to start at $url" >&2; exit 1; fi

if [[ ${1:-} == parity ]]; then
  /usr/bin/python3 scripts/render-parity.py "$url"
else
  xvfb-run -a -s '-screen 0 1920x1080x24 -nolisten tcp' /usr/bin/python3 \
    scripts/run-webkit-regressions.py "$url" "$@"
fi
