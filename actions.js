// Everything a gesture can do.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {Ripples} from 'resource:///org/gnome/shell/ui/ripples.js';
import {Workspace} from 'resource:///org/gnome/shell/ui/workspace.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

import {afterClick, jumpInstead} from './media.js';
import {QuickPanel} from './panel.js';

const TERMINAL = /term|konsole|kitty|alacritty|ptyxis|tilix|kgx/i;
const FILES = /nautilus|nemo/i;
const MODIFIERS = {
    ctrl: 'Control_L', control: 'Control_L', primary: 'Control_L',
    shift: 'Shift_L', alt: 'Alt_L', super: 'Super_L',
};

/** '<Ctrl><Alt>Left' → key values to press, in order; null when it makes no sense. */
export function parseShortcut(text) {
    const keys = [];
    const rest = text.trim().replace(/<(\w+)>/g, (_all, name) => {
        keys.push(Clutter[`KEY_${MODIFIERS[name.toLowerCase()]}`]);
        return '';
    });
    keys.push(Clutter[`KEY_${rest}`]);
    return keys.every(k => typeof k === 'number') ? keys : null;
}

const CLICK_MS = 500;

// The same keys a keyboard has for these, so GNOME shows its usual level pop-ups
const MEDIA_KEYS = {
    'volume-up': Clutter.KEY_AudioRaiseVolume,
    'volume-down': Clutter.KEY_AudioLowerVolume,
    'brightness-up': Clutter.KEY_MonBrightnessUp,
    'brightness-down': Clutter.KEY_MonBrightnessDown,
    'keyboard-light-up': Clutter.KEY_KbdBrightnessUp,
    'keyboard-light-down': Clutter.KEY_KbdBrightnessDown,
    'media-previous': Clutter.KEY_AudioPrev,
    'media-play': Clutter.KEY_AudioPlay,
    'media-next': Clutter.KEY_AudioNext,
};

export class Actions {
    constructor() {
        const seat = Clutter.get_default_backend().get_default_seat();
        this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this._mouse = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        this._panel = new QuickPanel(action => this.run(action));
        this._timers = new Set();
        this._hidden = [];              // windows that Show desktop put away

        // "This app's windows": the overview, showing only one app
        this._only = null;
        this._injections = new InjectionManager();
        const self = this;
        this._injections.overrideMethod(Workspace.prototype, '_isOverviewWindow', original =>
            function (window) {
                return original.call(this, window) && (!self._only ||
                    Shell.WindowTracker.get_default().get_window_app(window) === self._only);
            });
        Main.overview.connectObject('hidden', () => (this._only = null), this);
    }

    destroy() {
        Main.overview.disconnectObject(this);
        this._injections.clear();
        this._panel.close();
        this._wake();
        for (const id of this._timers)
            GLib.source_remove(id);
        this._timers.clear();
        this._ripples?.destroy();
        this._hidden = [];
        this._keyboard = this._mouse = this._only = this._ripples = null;
    }

    _later(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
    }

    /** An action from a tap on the touchpad, which GNOME turns into a click as well. */
    async runTap(action) {
        if (!['media-play', 'media-next', 'media-previous'].includes(action)) {
            this.run(action);
            return;
        }
        const toggle = action === 'media-play';
        let settle = null;
        try {
            settle = await afterClick(toggle);
        } catch (error) {
            console.warn(`Laptop Gestures: could not ask the media player: ${error.message}`);
        }
        if (!this._keyboard)                    // turned off meanwhile
            return;
        if (!toggle || !settle)
            this.run(action);
        if (settle) {
            // The click is over about 0.2 s after the tap, and the page needs a moment to say so
            this._later(CLICK_MS, () => settle().catch(error =>
                console.warn(`Laptop Gestures: could not ask the media player: ${error.message}`)));
        }
    }

    /** `detail`: which edge it came from, or 'in' / 'out' for a pinch. */
    run(action, detail = null) {
        if (!action || action === 'off')
            return;
        if (action === 'media-next' || action === 'media-previous') {
            this._skip(action);
            return;
        }
        if (MEDIA_KEYS[action]) {
            this._press([MEDIA_KEYS[action]]);
            return;
        }
        const at = action.indexOf(':');
        const [name, value] = at < 0 ? [action, null] : [action.slice(0, at), action.slice(at + 1)];
        const fn = this[`_do_${name.replaceAll('-', '_')}`];
        if (!fn) {
            console.warn(`Laptop Gestures: unknown action ${action}`);
            return;
        }
        try {
            fn.call(this, value ?? detail);
        } catch (error) {
            console.error(`Laptop Gestures: ${action} failed`, error);
        }
    }

    async _skip(action) {
        let jumped = false;
        try {
            jumped = await jumpInstead(action === 'media-next');
        } catch (error) {
            console.warn(`Laptop Gestures: could not ask the media player: ${error.message}`);
        }
        if (!jumped && this._keyboard)          // it may have been turned off meanwhile
            this._press([MEDIA_KEYS[action]]);
    }

    // ---- keys and clicks
    _press(keys) {
        const now = () => GLib.get_monotonic_time();
        for (const k of keys)
            this._keyboard.notify_keyval(now(), k, Clutter.KeyState.PRESSED);
        for (const k of keys.toReversed())
            this._keyboard.notify_keyval(now(), k, Clutter.KeyState.RELEASED);
    }

    _do_key(shortcut) {
        const keys = parseShortcut(shortcut ?? '');
        if (keys)
            this._press(keys);
        else
            Main.notify('Laptop Gestures', `“${shortcut}” isn't a shortcut. Example: <Ctrl><Alt>t`);
    }

    _navigate(key) {
        const window = global.display.focus_window;
        // Alt+arrows mean something else in a terminal
        if (window && !TERMINAL.test(window.get_wm_class() ?? ''))
            this._press([Clutter.KEY_Alt_L, key]);
    }

    _do_back() {
        if (Main.overview.visible)
            Main.overview.hide();
        else
            this._navigate(Clutter.KEY_Left);
    }

    _do_forward() {
        this._navigate(Clutter.KEY_Right);
    }

    _do_right_click() {
        for (const state of [Clutter.ButtonState.PRESSED, Clutter.ButtonState.RELEASED])
            this._mouse.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_SECONDARY, state);
    }

    // ---- overview and windows
    _do_overview() {
        Main.overview.toggle();
    }

    _do_app_grid() {
        if (Main.overview.dash.showAppsButton.checked && Main.overview.visible)
            Main.overview.hide();
        else
            this.showApps();
    }

    showApps() {
        // showApps() does nothing when the overview is already open; the button works then
        if (Main.overview.visible)
            Main.overview.dash.showAppsButton.checked = true;
        else
            Main.overview.showApps();
    }

    _do_app_windows() {
        if (Main.overview.visible) {
            Main.overview.hide();
            return;
        }
        this._only = Shell.WindowTracker.get_default().focus_app ?? null;
        Main.overview.show();
    }

    _windows() {
        return global.workspace_manager.get_active_workspace().list_windows()
            .filter(w => !w.minimized && !w.skip_taskbar && w.can_minimize());
    }

    _do_minimize_all() {
        this._windows().forEach(w => w.minimize());
    }

    _do_show_desktop() {
        if (Main.overview.visible)
            Main.overview.hide();
        const open = this._windows();
        if (open.length) {
            this._hidden = open;
            open.forEach(w => w.minimize());
            return;
        }
        // Again: bring back what's still there
        const alive = new Set(global.get_window_actors().map(a => a.meta_window));
        this._hidden.filter(w => alive.has(w) && w.minimized).forEach(w => w.unminimize());
        this._hidden = [];
    }

    _do_switch_app() {
        const tracker = Shell.WindowTracker.get_default();
        const windows = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null);
        const current = tracker.focus_app ?? tracker.get_window_app(windows[0]);
        const next = windows.find(w => tracker.get_window_app(w) !== current);
        if (next)
            Main.activateWindow(next);
    }

    _goto(direction) {
        const active = global.workspace_manager.get_active_workspace();
        const next = active.get_neighbor(direction);
        if (next !== active)
            Main.wm.actionMoveWorkspace(next);
    }

    _do_workspace_prev() {
        this._goto(Meta.MotionDirection.LEFT);
    }

    _do_workspace_next() {
        this._goto(Meta.MotionDirection.RIGHT);
    }

    // ---- parts of the shell
    _do_notifications() {
        Main.panel.statusArea.dateMenu.menu.toggle();
    }

    _do_calendar() {
        Main.panel.statusArea.dateMenu.menu.toggle();
    }

    _do_quick_settings() {
        Main.panel.statusArea.quickSettings.menu.toggle();
    }

    _do_panel(edge) {
        this._panel.toggle(edge === 'right' ? 'right' : 'left');
    }

    _do_dock() {
        // Dash to Dock, if it's there and hidden; otherwise the dock in the overview
        const docks = Main.layoutManager.uiGroup.get_children().filter(c => c.showDock);
        if (!docks.length) {
            Main.overview.toggle();
            return;
        }
        docks.forEach(d => d.showDock());
        this._later(3000, () => docks.forEach(d => {
            try {
                d._updateDashVisibility?.();
            } catch {
                // The dock was turned off meanwhile
            }
        }));
    }

    // ---- apps
    _do_app(id) {
        const app = Shell.AppSystem.get_default().lookup_app(id);
        if (app)
            app.activate();
        else
            Main.notify('Laptop Gestures', `There's no app called ${id}`);
    }

    _do_cmd(command) {
        const [, argv] = GLib.shell_parse_argv(command);
        Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
    }

    _do_task_manager() {
        this._do_app('org.gnome.SystemMonitor.desktop');
    }

    _do_quick_note() {
        const folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) ??
            GLib.get_home_dir();
        const file = Gio.File.new_for_path(GLib.build_filenamev([folder, 'Quick Note.txt']));
        try {
            file.create(Gio.FileCreateFlags.NONE, null).close(null);
        } catch (error) {
            if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                throw error;
        }
        Gio.AppInfo.launch_default_for_uri(file.get_uri(), global.create_app_launch_context(0, -1));
    }

    _do_preview() {
        // The Files app shows a preview (gnome-sushi) when Space is pressed on a file
        if (FILES.test(global.display.focus_window?.get_wm_class() ?? ''))
            this._press([Clutter.KEY_space]);
    }

    _do_lookup() {
        St.Clipboard.get_default().get_text(St.ClipboardType.PRIMARY, (_clipboard, text) => {
            const word = text?.trim();
            if (!word || word.length > 60 || word.includes('\n') || !this._keyboard)
                return;
            // Nothing leaves the computer until the button is clicked
            const open = () => Gio.AppInfo.launch_default_for_uri(
                `https://en.wiktionary.org/w/index.php?search=${encodeURIComponent(word)}`,
                global.create_app_launch_context(0, -1));
            const source = new MessageTray.Source({title: 'Look up',
                iconName: 'accessories-dictionary-symbolic'});
            Main.messageTray.add(source);
            const card = new MessageTray.Notification({source, title: word,
                body: 'Look this up on Wiktionary?', isTransient: true});
            card.connect('activated', open);
            card.addAction('Look up', open);
            source.addNotification(card);
        });
    }

    // ---- screen
    _do_locate_pointer() {
        if (!this._ripples) {
            this._ripples = new Ripples(0.5, 0.5, 'ripple-pointer-location');
            this._ripples.addTo(Main.uiGroup);
        }
        const [x, y] = global.get_pointer();
        this._ripples.playAnimation(x, y);
    }

    _do_zoom(way) {
        const apps = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'});
        const magnifier = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.magnifier'});
        const on = apps.get_boolean('screen-magnifier-enabled');
        const now = on ? magnifier.get_double('mag-factor') : 1;
        const wanted = way === 'in' ? now * 1.25 : way === 'out' ? now / 1.25 : on ? 1 : 2;
        const factor = Math.min(5, wanted);
        if (factor < 1.05) {
            apps.set_boolean('screen-magnifier-enabled', false);
            return;
        }
        magnifier.set_double('mag-factor', factor);
        apps.set_boolean('screen-magnifier-enabled', true);
    }

    _do_screensaver() {
        Main.screenShield?.activate(true);
    }

    _do_lock() {
        Main.screenShield?.lock(true);
    }

    _power(mode) {
        Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
            'org.freedesktop.DBus.Properties', 'Set',
            new GLib.Variant('(ssv)', ['org.gnome.Mutter.DisplayConfig', 'PowerSaveMode',
                new GLib.Variant('i', mode)]),
            null, Gio.DBusCallFlags.NONE, -1, null, null);
    }

    _do_display_sleep() {
        if (this._asleep)
            return;
        // A moment for the fingers to leave the touchpad, or it would wake up at once
        this._later(700, () => {
            const monitor = global.backend.get_core_idle_monitor();
            this._power(3);
            this._asleep = monitor.add_user_active_watch(() => {
                this._asleep = 0;       // this kind of watch removes itself
                this._power(0);
            });
        });
    }

    _wake() {
        if (!this._asleep)
            return;
        global.backend.get_core_idle_monitor().remove_watch(this._asleep);
        this._asleep = 0;
        this._power(0);
    }
}
