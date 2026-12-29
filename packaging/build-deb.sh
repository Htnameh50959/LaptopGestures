#!/usr/bin/env bash
# Builds laptop-gestures_VERSION_all.deb (GNOME 46: Ubuntu 24.04, Mint 22). No sudo needed.
#   packaging/build-deb.sh [OUTPUT_FOLDER]      default: dist/
# The extension's own files go in unchanged; the app (app.js) shows the same settings pages.
set -euo pipefail
umask 022
VERSION=1.0.0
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
install -m 755 "$SRC/setup-touchpad.sh" "$HERE"/{extension-on.py,uninstall.sh} "$EXT/"
install -m 644 "$HERE/app.js" "$EXT/"
install -D -m 644 "$HERE/icon.svg" "$ROOT/usr/share/icons/hicolor/scalable/apps/$APP_ID.svg"
install -D -m 644 -t "$EXT/helper" "$SRC/helper/touchpad.py"
install -D -m 644 -t "$EXT/data" "$SRC/data/72-laptop-gestures.rules"
install -D -m 644 -t "$EXT/schemas" "$SRC"/schemas/*.gschema.xml
glib-compile-schemas --strict "$EXT/schemas"
# What setup-touchpad.sh does in the project folder: the person at the computer may read the touchpad
install -D -m 644 -t "$ROOT/usr/lib/udev/rules.d" "$SRC/data/72-laptop-gestures.rules"
install -D -m 644 -t "$ROOT/usr/share/doc/laptop-gestures" "$SRC/README.md"

mkdir -p "$ROOT/usr/bin" "$ROOT/usr/share/applications" "$ROOT/etc/xdg/autostart" "$ROOT/DEBIAN"
cat >"$ROOT/usr/bin/laptop-gestures" <<EOF
#!/bin/sh
$DIR/extension-on.py $UUID laptop-gestures || true
exec gjs -m $DIR/app.js "\$@"
EOF
chmod 755 "$ROOT/usr/bin/laptop-gestures"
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
echo /etc/xdg/autostart/laptop-gestures-extension.desktop >"$ROOT/DEBIAN/conffiles"
cat >"$ROOT/DEBIAN/control" <<EOF
Package: laptop-gestures
Version: $VERSION
Architecture: all
Maintainer: Htnameh50959 <Htnameh50959@users.noreply.github.com>
Installed-Size: $(du -sk --exclude=DEBIAN "$ROOT" | cut -f1)
Section: gnome
Priority: optional
Homepage: https://github.com/Htnameh50959/LaptopGestures
Depends: python3, python3-gi, gjs, gir1.2-gtk-4.0, gir1.2-adw-1 (>= 1.5), libglib2.0-bin, udev
Recommends: pkexec
Suggests: gnome-shell (>= 46), gnome-session, gnome-sushi
Description: touchpad edge, corner and multi-touch gestures for GNOME
 Gives the touchpad's edges and corners, multi-touch gestures, long presses
 and pointer movements an action each. Comes with an app for its settings.
 .
 Works only in a GNOME 46 session on Wayland. Lets the person logged in at the
 computer, and so the apps they run, read finger positions on the touchpad.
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
