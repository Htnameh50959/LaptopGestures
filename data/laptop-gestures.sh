#!/bin/sh
# The laptop-gestures command: opens the app.   --background: only the gestures (not needed in GNOME)
HERE="$(dirname "$(readlink -f "$0")")"
if [ "$1" = --background ]; then
    exec gjs -m "$HERE/desktop.js"
fi
[ ! -x "$HERE/extension-on.py" ] || "$HERE/extension-on.py" laptop-gestures@hemanth laptop-gestures || true
exec gjs -m "$HERE/app.js" "$@"
