#!/usr/bin/env bash
# Builds laptop-gestures_VERSION_all.deb (Ubuntu 24.04, Mint 22, Debian 13 and newer). No sudo needed.
#   packaging/build-deb.sh [OUTPUT_FOLDER]      default: dist/
# The files go in unchanged, but for the version in metadata.json.
set -euo pipefail
umask 022
VERSION=1.1.0
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(dirname "$HERE")"
OUT="${1:-$SRC/dist}"; mkdir -p "$OUT"
ROOT="$(mktemp -d)"; trap 'rm -rf "$ROOT"' EXIT
chmod 755 "$ROOT"
UUID=laptop-gestures@hemanth
APP_ID=io.github.Htnameh50959.LaptopGestures
DIR=/usr/share/gnome-shell/extensions/$UUID
EXT="$ROOT$DIR"

install -D -m 644 -t "$EXT" "$SRC"/*.js "$SRC"/{metadata.json,stylesheet.css}
# The app compares this with what GNOME runs, to say when to log out after an update
python3 -I - "$EXT/metadata.json" "$VERSION" <<'PY'
import json, pathlib, sys
file = pathlib.Path(sys.argv[1])
file.write_text(json.dumps(json.loads(file.read_text()) | {"version-name": sys.argv[2]}, indent=2) + "\n")
PY
echo "$VERSION" >"$EXT/VERSION"
install -m 755 "$SRC/setup-touchpad.sh" "$SRC/data/laptop-gestures.sh" \
    "$HERE"/{extension-on.py,uninstall.sh,updates.py,install-update.sh} "$EXT/"
install -D -m 644 "$SRC/data/icon.svg" "$ROOT/usr/share/icons/hicolor/scalable/apps/$APP_ID.svg"
install -D -m 644 -t "$EXT/helper" "$SRC/helper/touchpad.py"
install -D -m 644 -t "$EXT/data" "$SRC/data/72-laptop-gestures.rules"
install -D -m 644 -t "$EXT/schemas" "$SRC"/schemas/*.gschema.xml
glib-compile-schemas --strict "$EXT/schemas"
# What setup-touchpad.sh does in the project folder: the person at the computer may read the touchpad
install -D -m 644 -t "$ROOT/usr/lib/udev/rules.d" "$SRC/data/72-laptop-gestures.rules"
install -D -m 644 -t "$ROOT/usr/share/doc/laptop-gestures" "$SRC/README.md"

mkdir -p "$ROOT/usr/bin" "$ROOT/usr/share/applications" "$ROOT/etc/xdg/autostart" "$ROOT/DEBIAN"
ln -s "$DIR/laptop-gestures.sh" "$ROOT/usr/bin/laptop-gestures"
cat >"$ROOT/usr/share/applications/$APP_ID.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Laptop Gestures
Comment=Settings for the touchpad gestures
Exec=/usr/bin/laptop-gestures
Icon=$APP_ID
Terminal=false
Categories=Settings;HardwareSettings;
Keywords=touchpad;gesture;swipe;edge;settings;uninstall;
StartupNotify=true
EOF
cat >"$ROOT/etc/xdg/autostart/laptop-gestures-extension.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Laptop Gestures extension
Comment=Turns the gestures on, once
Exec=$DIR/extension-on.py $UUID laptop-gestures
TryExec=$DIR/extension-on.py
OnlyShowIn=GNOME;
NoDisplay=true
EOF
# Ends by itself where GNOME Shell runs. No NotShowIn=GNOME: other desktops call themselves that too.
cat >"$ROOT/etc/xdg/autostart/laptop-gestures-desktop.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Laptop Gestures
Comment=The touchpad gestures, on desktops other than GNOME
Exec=/usr/bin/laptop-gestures --background
TryExec=/usr/bin/laptop-gestures
NoDisplay=true
EOF
printf '%s\n' /etc/xdg/autostart/laptop-gestures-{extension,desktop}.desktop >"$ROOT/DEBIAN/conffiles"
cat >"$ROOT/DEBIAN/control" <<EOF
Package: laptop-gestures
Version: $VERSION
Architecture: all
Maintainer: Htnameh50959 <Htnameh50959@users.noreply.github.com>
Installed-Size: $(du -sk --exclude=DEBIAN "$ROOT" | cut -f1)
Section: utils
Priority: optional
Homepage: https://github.com/Htnameh50959/LaptopGestures
Depends: python3, python3-gi, gjs, gir1.2-gtk-4.0, gir1.2-adw-1 (>= 1.5), libglib2.0-bin, dconf-gsettings-backend, udev
Recommends: pkexec, gir1.2-gtk-3.0, gir1.2-wnck-3.0, xdotool, x11-xserver-utils
Suggests: gnome-shell (>= 46), gnome-session, gnome-sushi
Description: touchpad edge, corner and multi-touch gestures
 Gives the touchpad's edges and corners, multi-touch gestures, long presses
 and pointer movements an action each. Comes with an app for its settings.
 .
 Does the most in GNOME 46 to 50. Cinnamon, KDE Plasma, Xfce and others have
 fewer actions; the app shows which. Lets the person logged in at the computer,
 and so the apps they run, read finger positions on the touchpad.
EOF
for when in "postinst configure" "postrm remove"; do
    set -- $when
    cat >"$ROOT/DEBIAN/$1" <<EOF
#!/bin/sh
set -e
if [ "\$1" = $2 ] && [ -d /run/udev ]; then
    udevadm control --reload || true
    udevadm trigger --subsystem-match=input --property-match=ID_INPUT_TOUCHPAD=1 --action=change || true
fi
EOF
    chmod 755 "$ROOT/DEBIAN/$1"
done
dpkg-deb --root-owner-group -Zxz --build "$ROOT" "$OUT/laptop-gestures_${VERSION}_all.deb"
