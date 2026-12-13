#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
app="BOILER ROOM STUDIO 3.3.1.app"
launcher="$app/Contents/MacOS/boiler-room-studio"
if [[ ! -x "$launcher" ]]; then
  printf 'В этой папке нет собранного приложения BOILER ROOM STUDIO 3.3.1.\n' >&2
  exit 1
fi
exec "$launcher"
