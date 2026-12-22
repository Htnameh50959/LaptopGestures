#!/usr/bin/env bash
# Removes the extension and its settings.
set -euo pipefail
UUID="laptop-gestures@hemanth"
gnome-extensions disable "$UUID" 2>/dev/null || true
dconf reset -f /org/gnome/shell/extensions/laptop-gestures/ || true
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
echo "Removed."
if [[ -e /etc/udev/rules.d/72-laptop-gestures.rules ]]; then
    echo "Touchpad access is still on. To end it:  sudo $(cd "$(dirname "$0")" && pwd)/setup-touchpad.sh --remove"
fi
echo "If you turned Custom Touchpad Gestures off:  gnome-extensions enable touchpad-gestures@alpha.com"
