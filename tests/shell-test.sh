#!/usr/bin/env bash
# Runs the extension in a hidden GNOME Shell with its own settings and files.   tests/shell-test.sh [SCRIPT]
set -uo pipefail
cd "$(dirname "$0")/.."
export DRIVE="${1:-tests/drive.js}"
BASE="$(mktemp -d "${TMPDIR:-/tmp}/laptop-gestures.XXXXXX")"
trap 'kill $SYSTEM_BUS 2>/dev/null; rm -rf "$BASE"' EXIT
mkdir -p "$BASE"/{home/Documents,run,config,data,cache}; chmod 700 "$BASE/run"
export HOME="$BASE/home" XDG_RUNTIME_DIR="$BASE/run" XDG_CONFIG_HOME="$BASE/config" \
    XDG_DATA_HOME="$BASE/data" XDG_CACHE_HOME="$BASE/cache" BASE
# No way to the computer's real login session, screen lock or network
export DBUS_SYSTEM_BUS_ADDRESS="unix:path=$BASE/system"
dbus-daemon --session --nofork --address="$DBUS_SYSTEM_BUS_ADDRESS" 2>/dev/null &
SYSTEM_BUS=$!
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS GNOME_SETUP_DISPLAY XAUTHORITY
timeout 100 dbus-run-session -- bash tests/in-shell.sh
