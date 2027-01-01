#!/bin/sh
# The laptop-gestures command: opens the app.   --background: only the gestures (not needed in GNOME)
HERE="$(dirname "$(readlink -f "$0")")"
# GleamOS (Cutefish) keeps settings in a file, but doesn't tell programs opened from its Spotlight.
# What was saved in the app then never reached the gestures.
case "$XDG_CURRENT_DESKTOP" in *[Cc]utefish*)
    export GSETTINGS_BACKEND=keyfile
    # $1: where, the rest: for gsettings
    settings() { GSETTINGS_BACKEND=$1 gsettings --schemadir "$HERE/schemas" "$2" \
        org.gnome.shell.extensions.laptop-gestures "$3" ${4:+"$4"}; }
    # Once: what was saved in the other place until now. What is in the file already stays.
    for pair in 'bindings @a{ss} {}' 'edge-size 7.0' 'swipe-distance 40'; do
        key=${pair%% *} default=${pair#* }
        old="$(settings dconf get "$key")"
        [ -n "$old" ] && [ "$old" != "$default" ] || continue
        [ "$(settings keyfile get "$key")" != "$default" ] || settings keyfile set "$key" "$old" || continue
        settings dconf reset "$key"
    done ;;
esac
if [ "$1" = --background ]; then
    exec gjs -m "$HERE/desktop.js"
fi
[ ! -x "$HERE/extension-on.py" ] || "$HERE/extension-on.py" laptop-gestures@hemanth laptop-gestures || true
exec gjs -m "$HERE/app.js" "$@"
