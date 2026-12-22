#!/usr/bin/env bash
# Copies the extension into GNOME Shell's folder and turns it on.
set -euo pipefail
cd "$(dirname "$0")"
UUID="laptop-gestures@hemanth"
RIVAL="touchpad-gestures@alpha.com"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
mkdir -p "$DEST"/{helper,schemas,data}
cp metadata.json stylesheet.css ./*.js setup-touchpad.sh "$DEST"/
cp helper/touchpad.py "$DEST/helper/"
cp data/72-laptop-gestures.rules "$DEST/data/"
cp schemas/*.gschema.xml "$DEST/schemas/"
glib-compile-schemas "$DEST/schemas"
echo "Installed to $DEST"

# GNOME only finds new extensions at login, so put it on the list directly
python3 - "$UUID" <<'PY'
import ast, subprocess, sys
get = ["gsettings", "get", "org.gnome.shell", "enabled-extensions"]
on = ast.literal_eval(subprocess.check_output(get, text=True).replace("@as ", "").strip())
if sys.argv[1] not in on:
    subprocess.check_call(["gsettings", "set", "org.gnome.shell", "enabled-extensions", str(on + [sys.argv[1]])])
PY
if gnome-extensions list --enabled 2>/dev/null | grep -qx "$RIVAL"; then
    echo
    echo "Custom Touchpad Gestures is on and takes every 3- and 4-finger gesture."
    echo "To let Laptop Gestures have them:   gnome-extensions disable $RIVAL"
fi
if ! /usr/bin/python3 -I "$DEST/helper/touchpad.py" --check 2>/dev/null; then
    echo
    echo "For the touchpad's edges, run this once:   sudo $(printf %q "$PWD")/setup-touchpad.sh"
fi
echo
echo "Then log out and back in."
