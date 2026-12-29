#!/bin/sh
# Observation hook: record the goose event. stdout must stay empty.
set -eu
if command -v afr >/dev/null 2>&1; then
  exec afr hook record
fi
ROOT="${PLUGIN_ROOT:-.}"
if [ -f "$ROOT/dist/cli.js" ]; then
  exec node "$ROOT/dist/cli.js" hook record
fi
echo "agent-flight-recorder: afr is not on PATH and $ROOT/dist/cli.js is missing" >&2
exit 1
