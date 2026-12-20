#!/usr/bin/env bash
# Run from the repository root. Each CI worker owns its Vite and Xvfb processes.
set -euo pipefail
port=${WEBKIT_PORT:-1422}
[[ $port =~ ^[1-9][0-9]{0,4}$ && $port -le 65535 ]] || { echo "Invalid WEBKIT_PORT" >&2; exit 2; }
url="http://127.0.0.1:$port"
export GDK_BACKEND=x11
mkdir -p test-output
log="test-output/vite-$port.log"
# Do not attach to an unrelated server while --strictPort is still starting.
if curl --noproxy 127.0.0.1 --max-time 1 -s "$url/" >/dev/null; then
  echo "Port $port already serves HTTP. Choose another WEBKIT_PORT." >&2
  exit 1
fi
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
  if curl --noproxy 127.0.0.1 --max-time 2 -fs "$url/" >/dev/null && kill -0 "$server" 2>/dev/null; then
    ready=true
    break
  fi
  sleep 0.25
done
if [[ $ready != true ]]; then echo "Vite failed to start at $url" >&2; exit 1; fi

if [[ ${1:-} == parity ]]; then
  # Keep both parity browser passes on one display. Starting a second nested
  # xvfb-run after the fixture pass can race the first X server cleanup on CI.
  xvfb-run -a -s '-screen 0 1920x1080x24 -nolisten tcp' /usr/bin/python3 \
    scripts/render-parity.py "$url"
else
  xvfb-run -a -s '-screen 0 1920x1080x24 -nolisten tcp' /usr/bin/python3 \
    scripts/run-webkit-regressions.py "$url" "$@"
fi
