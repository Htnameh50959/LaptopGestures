#!/usr/bin/env bash
# Lets the logged-in user read the touchpad (only the touchpad), for edge gestures.
#   sudo ./setup-touchpad.sh            sudo ./setup-touchpad.sh --remove
set -euo pipefail
RULE=/etc/udev/rules.d/72-laptop-gestures.rules
[[ $EUID -eq 0 ]] || { echo "Run it with sudo: sudo $0 $*" >&2; exit 1; }
if [[ "${1:-}" == "--remove" ]]; then
    rm -f "$RULE"
else
    install -m 0644 "$(dirname "$(readlink -f "$0")")/data/72-laptop-gestures.rules" "$RULE"
fi
udevadm control --reload
udevadm trigger --subsystem-match=input --property-match=ID_INPUT_TOUCHPAD=1 --action=change
udevadm settle
if [[ "${1:-}" == "--remove" ]]; then
    echo "Removed. Access ends fully after the next restart."
else
    echo "Done. Turn Laptop Gestures off and on, or log out and in."
fi
