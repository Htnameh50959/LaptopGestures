#!/usr/bin/env bash
# desktop.js, for desktops other than GNOME: a saved change reaches the running gestures. Also in
# GleamOS, where programs opened from Spotlight aren't told where settings are kept.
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
cp -r ./*.js metadata.json helper schemas data/laptop-gestures.sh "$BASE/app/"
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
timeout 50 dbus-run-session -- bash -c '
    set_to() { gsettings --schemadir "$BASE/app/schemas" set org.gnome.shell.extensions.laptop-gestures bindings "$1"; }
    came() { for _ in $(seq 40); do [ -e "$BASE/$1" ] && return; sleep 0.1; done; echo "FAIL $1"; exit 1; }
    set_to "{\"T01\": \"cmd:touch $BASE/before\"}"
    gjs -m "$BASE/app/desktop.js" 2>"$BASE/log" & pid=$!
    came before
    set_to "{\"T01\": \"cmd:touch $BASE/after\"}"
    came after
    kill $pid; wait $pid 2>/dev/null

    # GleamOS: the gestures start with GSETTINGS_BACKEND=keyfile, the app without it
    export XDG_CURRENT_DESKTOP=Cutefish
    printf "const {Gio, GLib} = imports.gi; %s" "
        const s = new Gio.Settings({settings_schema: Gio.SettingsSchemaSource.new_from_directory(
            \"$BASE/app/schemas\", null, false).lookup(\"org.gnome.shell.extensions.laptop-gestures\", true)});
        print(s.get_value(\"bindings\").print(false));
        s.set_value(\"bindings\", new GLib.Variant(\"a{ss}\", {T01: \"cmd:touch $BASE/spotlight\"}));
        Gio.Settings.sync();" >"$BASE/writer.js"
    mkdir "$BASE/gleam"; cp -r "$BASE"/app/{schemas,laptop-gestures.sh} "$BASE/gleam/"
    sed -i "s|exec gjs -m .*app.js.*|exec gjs \"$BASE/writer.js\"|" "$BASE/gleam/laptop-gestures.sh"   # in place of the app
    set_to "{\"T01\": \"cmd:touch $BASE/moved\"}"            # saved in the wrong place by an older version
    GSETTINGS_BACKEND=keyfile bash "$BASE/app/laptop-gestures.sh" --background 2>>"$BASE/log" & pid=$!
    came moved
    bash "$BASE/gleam/laptop-gestures.sh" | grep -q moved || { echo "FAIL the app shows what was saved"; exit 1; }
    came spotlight
    kill $pid; echo "all passed"'
CODE=$?
[ $CODE = 0 ] || cat "$BASE/log"
exit $CODE
