#!/usr/bin/env bash
# The app's Uninstall button, for the package (asks for your password) and for a copy that
# install.sh made in your home folder.
#   uninstall.sh [--keep-settings]      (sudo apt remove laptop-gestures works too; it keeps your settings)
set -uo pipefail
UUID="laptop-gestures@hemanth"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# All in a function: bash has then read the whole file before the package deletes it.
main() {
    local keep=0 schemas out
    [[ "${1:-}" != --keep-settings ]] || keep=1
    schemas="$(mktemp -d)" || return 1
    cp "$HERE"/schemas/* "$schemas/"      # settings can only be reset while their schema is there
    gdbus call --session --dest io.github.Htnameh50959.LaptopGestures.Desktop --timeout 3 \
        --object-path /io/github/Htnameh50959/LaptopGestures/Desktop \
        --method io.github.Htnameh50959.LaptopGestures.Desktop.Quit &>/dev/null
    if [[ ! -e "$HERE/VERSION" ]]; then
        # Only what install.sh put there
        [[ "$(basename "$HERE")" == "$UUID" && "$HERE" == "$HOME"/* ]] ||
            { echo "Not an installed copy: $HERE"; rm -rf "$schemas"; return 1; }
        local app=io.github.Htnameh50959.LaptopGestures data="${XDG_DATA_HOME:-$HOME/.local/share}"
        rm -rf "$HERE"
        rm -f "$HOME/.local/bin/laptop-gestures" "$data/applications/$app.desktop" \
            "$data/icons/hicolor/scalable/apps/$app.svg" \
            "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/laptop-gestures-desktop.desktop"
    elif ! out="$(pkexec /usr/bin/env DEBIAN_FRONTEND=noninteractive apt-get remove -y laptop-gestures 2>&1)"; then
        printf '%s\n' "$out" | tail -n 5
        rm -rf "$schemas"
        return 1
    fi
    # Off GNOME's lists. The marker goes too, so a later install turns the gestures on again.
    /usr/bin/python3 -I - "$UUID" <<'PY'
import sys
from gi.repository import Gio
if Gio.SettingsSchemaSource.get_default().lookup("org.gnome.shell", True):
    shell = Gio.Settings.new("org.gnome.shell")
    for key in "enabled-extensions", "disabled-extensions":
        names = shell.get_strv(key)
        if sys.argv[1] in names:
            shell.set_strv(key, [n for n in names if n != sys.argv[1]])
    Gio.Settings.sync()
PY
    rm -f "${XDG_STATE_HOME:-$HOME/.local/state}/laptop-gestures/extension-on"
    ((keep)) || gsettings --schemadir "$schemas" reset-recursively org.gnome.shell.extensions.laptop-gestures
    rm -rf "$schemas"
    echo "Laptop Gestures is removed."
    return 0
}
main "$@"; exit
