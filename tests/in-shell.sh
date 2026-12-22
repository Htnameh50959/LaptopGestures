#!/usr/bin/env bash
# Started by shell-test.sh, inside the private session.
gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
gsettings set org.gnome.mutter dynamic-workspaces false
gsettings set org.gnome.desktop.wm.preferences num-workspaces 4
if [[ -n "${YOURS:-}" ]]; then      # copies of extensions you use, with the dock's settings
    mkdir -p "$XDG_DATA_HOME/gnome-shell"
    cp -r "$YOURS" "$XDG_DATA_HOME/gnome-shell/extensions"
    rm -rf "$XDG_DATA_HOME/gnome-shell/extensions/phone-link@hemanth"     # it would call your phone
    dconf load /org/gnome/shell/extensions/dash-to-dock/ <"$DOCK_SETTINGS"
    gsettings set org.gnome.shell enabled-extensions "['dash-to-dock@micxgx.gmail.com', 'custom-island@hemanth', \
        'blur-my-shell@aunetx', 'dock-window-preview@quivio', 'tab-in-workspace@janhouse.lv', 'app-only-switcher@hemanth', \
        'apps-menu@gnome-shell-extensions.gcampax.github.com', 'cast-no-scanout@hemanth']"
fi
./install.sh >/dev/null || exit 1
gnome-shell --headless --unsafe-mode --no-x11 --wayland-display lg-test \
    --virtual-monitor 1920x1080 >"$BASE/shell.log" 2>&1 &
SHELL_PID=$!
gjs -m tests/drive.js
CODE=$?
echo "--- problems in the log"
grep -nE 'JS ERROR|Laptop Gestures|laptop-gestures|TypeError|CRITICAL' -B${BEFORE:-0} -A6 "$BASE/shell.log" | head -${LINES_SHOWN:-60}
kill $SHELL_PID 2>/dev/null
wait $SHELL_PID 2>/dev/null
exit $CODE
