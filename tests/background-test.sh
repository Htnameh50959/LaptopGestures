#!/usr/bin/env bash
# desktop.js, for desktops other than GNOME: a saved change reaches the running gestures.
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="$(mktemp -d "${TMPDIR:-/tmp}/laptop-gestures.XXXXXX")"
trap 'kill $SYSTEM_BUS 2>/dev/null; rm -rf "$BASE"' EXIT
mkdir -p "$BASE"/{home,run,config,data,cache,app}; chmod 700 "$BASE/run"
export BASE HOME="$BASE/home" XDG_RUNTIME_DIR="$BASE/run" XDG_CONFIG_HOME="$BASE/config" XDG_DATA_HOME="$BASE/data" \
    XDG_CACHE_HOME="$BASE/cache" DBUS_SYSTEM_BUS_ADDRESS="unix:path=$BASE/system" XDG_CURRENT_DESKTOP=Test
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS XAUTHORITY SWAYSOCK HYPRLAND_INSTANCE_SIGNATURE
dbus-daemon --session --nofork --address="$DBUS_SYSTEM_BUS_ADDRESS" 2>/dev/null &
SYSTEM_BUS=$!
cp -r ./*.js metadata.json helper schemas "$BASE/app/"
glib-compile-schemas "$BASE/app/schemas"
# A touchpad whose top-left corner is tapped four times a second
cat >"$BASE/helper.py" <<'PY'
import json, time
print(json.dumps({"id": "ready"}), flush=True)
while True:
    print(json.dumps({"id": "T01", "detail": "top-left"}), flush=True)
    time.sleep(0.25)
PY
export LAPTOP_GESTURES_HELPER="$BASE/helper.py"
timeout 40 dbus-run-session -- bash -c '
    set_to() { gsettings --schemadir "$BASE/app/schemas" set org.gnome.shell.extensions.laptop-gestures bindings "$1"; }
    came() { for _ in $(seq 40); do [ -e "$BASE/$1" ] && return; sleep 0.1; done; echo "FAIL $1"; exit 1; }
    set_to "{\"T01\": \"cmd:touch $BASE/before\"}"
    gjs -m "$BASE/app/desktop.js" 2>"$BASE/log" & pid=$!
    came before
    set_to "{\"T01\": \"cmd:touch $BASE/after\"}"
    came after
    kill $pid; echo "all passed"'
CODE=$?
[ $CODE = 0 ] || cat "$BASE/log"
exit $CODE
