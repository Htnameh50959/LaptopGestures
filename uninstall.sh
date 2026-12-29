#!/usr/bin/env bash
# Removes the extension, the app and the settings.
set -euo pipefail
UUID="laptop-gestures@hemanth"
gnome-extensions disable "$UUID" 2>/dev/null || true
dconf reset -f /org/gnome/shell/extensions/laptop-gestures/ || true
APP=io.github.Htnameh50959.LaptopGestures
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
gdbus call --session --dest $APP.Desktop --object-path /io/github/Htnameh50959/LaptopGestures/Desktop \
    --timeout 3 --method $APP.Desktop.Quit &>/dev/null || true
rm -rf "$DATA/gnome-shell/extensions/$UUID"
rm -f "$HOME/.local/bin/laptop-gestures" "$DATA/applications/$APP.desktop" "$DATA/icons/hicolor/scalable/apps/$APP.svg" \
    "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/laptop-gestures-desktop.desktop"
echo "Removed."
if [[ -e /etc/udev/rules.d/72-laptop-gestures.rules ]]; then
    echo "Touchpad access is still on. To end it:  sudo $(cd "$(dirname "$0")" && pwd)/setup-touchpad.sh --remove"
fi
echo "If you turned Custom Touchpad Gestures off:  gnome-extensions enable touchpad-gestures@alpha.com"
