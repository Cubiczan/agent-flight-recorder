#!/bin/sh
# PreToolUse policy hook. stdout is goose's decision channel; diagnostics go to stderr.
set -eu
if command -v afr >/dev/null 2>&1; then
  exec afr hook policy
fi
ROOT="${PLUGIN_ROOT:-.}"
if [ -f "$ROOT/dist/cli.js" ]; then
  exec node "$ROOT/dist/cli.js" hook policy
fi
echo "agent-flight-recorder: afr is not on PATH and $ROOT/dist/cli.js is missing" >&2
exit 1
