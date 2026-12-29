// What each desktop other than GNOME can do, and how. Used by desktop.js (which does it) and by
// the app (which shows what this desktop has). GNOME itself is actions.js, inside the extension.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {afterClick, jumpInstead, press as pressPlayer} from './media.js';

const TERMINAL = /term|konsole|kitty|alacritty|ptyxis|tilix|kgx|foot/i;
const FILES = /nemo/i;
const CLICK_MS = 500;

const which = name => GLib.find_program_in_path(name);
const env = name => GLib.getenv(name) ?? '';
const quote = JSON.stringify;

function start(argv) {
    Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
}

function output(argv) {
    try {
        const p = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        const [, out] = p.communicate_utf8(null, null);
        return p.get_successful() ? out : null;
    } catch {
        return null;
    }
}

function schema(id) {
    const found = Gio.SettingsSchemaSource.get_default()?.lookup(id, true);
    return found ? new Gio.Settings({settings_schema: found}) : null;
}

/** '<Ctrl><Alt>Left' → {mods: ['ctrl', 'alt'], key: 'Left'}, null when it makes no sense. */
export function parseShortcut(text) {
    const known = {ctrl: 'ctrl', control: 'ctrl', primary: 'ctrl', shift: 'shift', alt: 'alt', super: 'super'};
    const mods = [];
    const key = text.trim().replace(/<(\w+)>/g, (_all, name) => {
        mods.push(known[name.toLowerCase()]);
        return '';
    });
    return mods.every(Boolean) && /^\w+$/.test(key) ? {mods, key} : null;
}

/** Works anywhere: media, sound, brightness, apps. The others add what their desktop has. */
class Desktop {
    constructor(name) {
        this.name = name;
        this._bus = Gio.DBus.session;
        this._sources = new Set();
        /** Why three- and four-finger swipes and pinches are left to something else; null: they're ours. */
        this.fingersTakenBy = null;
        /** Actions that do something close to what their name says here. */
        this.differs = {};
        this.canMoveWindows = false;
    }

    destroy() {
        this._sources.forEach(id => GLib.source_remove(id));
        this._sources.clear();
    }

    later(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._sources.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._sources.add(id);
        return () => this._sources.delete(id) && GLib.source_remove(id);
    }

    _call(name, path, iface, method, args = null) {
        this._bus.call(name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, 3000, null, (bus, result) => {
            try {
                bus.call_finish(result);
            } catch (error) {
                console.warn(`Laptop Gestures: ${method}: ${error.message}`);
            }
        });
    }

    _ask(name, path, iface, method, args = null) {
        try {
            return this._bus.call_sync(name, path, iface, method, args, null, Gio.DBusCallFlags.NO_AUTO_START, 1500, null)
                .recursiveUnpack();
        } catch {
            return null;
        }
    }

    // ---- what it can do. `tools`: the first program there is, for actions that are one
    _tool(action) {
        const found = (this.tools[action] ?? []).find(argv => which(argv[0]));
        return found ?? null;
    }

    get tools() {
        return {
            'task-manager': [['gnome-system-monitor'], ['plasma-systemmonitor'], ['mate-system-monitor'],
                ['xfce4-taskmanager'], ['lxqt-qtop'], ['missioncenter']],
        };
    }

    supports(action) {
        if (['off', 'app:', 'cmd:', 'media-previous', 'media-play', 'media-next', 'quick-note'].includes(action))
            return true;
        if (action.startsWith('volume-'))
            return !!(which('wpctl') || which('pactl'));
        if (action.startsWith('brightness-') || action.startsWith('keyboard-light-'))
            return !!this._light(action);
        if (action === 'lookup')
            return this._canReadSelection();
        if (action === 'key:')
            return this._canPress();
        return !!this._tool(action);
    }

    run(action, detail = null) {
        if (!action || action === 'off')
            return;
        const at = action.indexOf(':');
        const [name, value] = at < 0 ? [action, null] : [action.slice(0, at + 1), action.slice(at + 1)];
        if (!this.supports(name) && !(name === 'key:' && this._instead(value))) {
            console.log(`Laptop Gestures: ${this.name} can't do ${name}`);
            return;
        }
        try {
            this._do(name, value ?? detail);
        } catch (error) {
            console.error(`Laptop Gestures: ${action} failed: ${error.message}`);
        }
    }

    /** The Print key takes a screenshot; without a way to press keys, the program for it does. */
    _instead(shortcut) {
        return shortcut === 'Print' ? this._tool('screenshot') : null;
    }

    _do(name, value) {
        switch (name) {
        case 'media-next':
        case 'media-previous':
        case 'media-play':
            this._media(name).catch(error => console.warn(`Laptop Gestures: media player: ${error.message}`));
            return;
        case 'volume-up':
        case 'volume-down':
            this._volume(name === 'volume-up');
            return;
        case 'app:': {
            const app = Gio.DesktopAppInfo.new(value);
            // The default for Files names GNOME's; here it's whatever opens folders
            if (app)
                app.launch([], null);
            else if (value === 'org.gnome.Nautilus.desktop')
                Gio.AppInfo.get_default_for_type('inode/directory', false)?.launch([], null);
            else
                this.notify('Laptop Gestures', `There's no app called ${value}`);
            return;
        }
        case 'cmd:':
            start(GLib.shell_parse_argv(value)[1]);
            return;
        case 'key:': {
            const instead = this._canPress() ? null : this._instead(value);
            const shortcut = parseShortcut(value);
            if (instead)
                start(instead);
            else if (shortcut)
                this._press(shortcut);
            else
                this.notify('Laptop Gestures', `“${value}” isn't a shortcut. Example: <Ctrl><Alt>t`);
            return;
        }
        case 'quick-note':
            this._note();
            return;
        case 'lookup':
            this._lookup();
            return;
        default:
            if (/^(brightness|keyboard-light)-/.test(name))
                this._setLight(name);
            else
                start(this._tool(name));
        }
    }

    // ---- media, straight to the player
    async _media(action) {
        if (action === 'media-play' || !await jumpInstead(action === 'media-next'))
            await pressPlayer({'media-play': 'PlayPause', 'media-next': 'Next', 'media-previous': 'Previous'}[action]);
    }

    /** An action from a tap on the touchpad, which is a click as well. */
    async runTap(action) {
        if (!['media-play', 'media-next', 'media-previous'].includes(action)) {
            this.run(action);
            return;
        }
        const toggle = action === 'media-play';
        const settle = await afterClick(toggle).catch(() => null);
        if (!toggle || !settle)
            this.run(action);
        if (settle)
            this.later(CLICK_MS, () => settle().catch(() => {}));
    }

    // ---- sound and light
    _volume(up) {
        start(which('wpctl') ? ['wpctl', 'set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', up ? '5%+' : '5%-']
            : ['pactl', 'set-sink-volume', '@DEFAULT_SINK@', up ? '+5%' : '-5%']);
    }

    /** {kind, name, now, max} of the screen's or keyboard's light. */
    _light(action) {
        const keyboard = action.startsWith('keyboard');
        const kind = keyboard ? 'leds' : 'backlight';
        try {
            const folder = Gio.File.new_for_path(`/sys/class/${kind}`).enumerate_children('standard::name', 0, null);
            for (let info; (info = folder.next_file(null));) {
                const name = info.get_name();
                if (keyboard && !name.includes('kbd_backlight'))
                    continue;
                const number = file => Number(new TextDecoder().decode(
                    GLib.file_get_contents(`/sys/class/${kind}/${name}/${file}`)[1]));
                return {kind, name, now: number('brightness'), max: number('max_brightness')};
            }
        } catch {
            // this computer has none
        }
        return null;
    }

    _setLight(action) {
        const light = this._light(action);
        const step = Math.max(1, Math.round(light.max / (light.kind === 'leds' ? 4 : 20))) * (action.endsWith('up') ? 1 : -1);
        const least = light.kind === 'leds' ? 0 : Math.max(1, Math.round(light.max / 100));     // never quite dark
        const wanted = Math.min(light.max, Math.max(least, light.now + step));
        // systemd lets the person at the computer do this, without root
        Gio.DBus.system.call('org.freedesktop.login1', '/org/freedesktop/login1/session/auto',
            'org.freedesktop.login1.Session', 'SetBrightness', new GLib.Variant('(ssu)', [light.kind, light.name, wanted]),
            null, Gio.DBusCallFlags.NONE, 2000, null, (bus, result) => {
                try {
                    bus.call_finish(result);
                } catch (error) {
                    console.warn(`Laptop Gestures: brightness: ${error.message}`);
                }
            });
    }

    // ---- keys; none here
    _canPress() {
        return false;
    }

    keysHeld() {
        return {};
    }

    // ---- apps and words
    _note() {
        const folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) ?? GLib.get_home_dir();
        const file = Gio.File.new_for_path(GLib.build_filenamev([folder, 'Quick Note.txt']));
        try {
            file.create(Gio.FileCreateFlags.NONE, null).close(null);
        } catch (error) {
            if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                throw error;
        }
        // By name: an empty file isn't text yet, and not every desktop has an app for those
        const editor = Gio.AppInfo.get_default_for_type('text/plain', false);
        if (editor)
            editor.launch([file], null);
        else
            this.notify('Laptop Gestures', 'There’s no app for text files');
    }

    notify(title, body, buttons = []) {
        const [id] = this._bus.call_sync('org.freedesktop.Notifications', '/org/freedesktop/Notifications',
            'org.freedesktop.Notifications', 'Notify', new GLib.Variant('(susssasa{sv}i)',
                ['Laptop Gestures', 0, 'input-touchpad-symbolic', title, body, buttons, {}, 8000]),
            null, Gio.DBusCallFlags.NONE, 1500, null).recursiveUnpack();
        return id;
    }

    _canReadSelection() {
        return !!which('wl-paste');
    }

    _selection(done) {
        done(output(['timeout', '1', 'wl-paste', '--primary', '--no-newline']));
    }

    _lookup() {
        this._selection(text => {
            const word = text?.trim();
            if (!word || word.length > 60 || word.includes('\n'))
                return;
            // Nothing leaves the computer until the notification is clicked
            const card = this.notify(word, 'Look this up on Wiktionary?', ['default', 'Look up', 'look', 'Look up']);
            if (this._card)
                this._bus.signal_unsubscribe(this._card);
            this._card = this._bus.signal_subscribe(null, 'org.freedesktop.Notifications', 'ActionInvoked',
                '/org/freedesktop/Notifications', null, Gio.DBusSignalFlags.NONE, (_b, _s, _p, _i, _n, args) => {
                    if (args.recursiveUnpack()[0] === card)
                        Gio.AppInfo.launch_default_for_uri(
                            `https://en.wiktionary.org/w/index.php?search=${encodeURIComponent(word)}`, null);
                });
        });
    }

    // ---- moving a window with three fingers
    grab() {
        return false;
    }

    moveBy() {}

    drop() {}
}

const CLOSE_LOCKS = {
    lock: [['xflock4'], ['mate-screensaver-command', '--lock'], ['light-locker-command', '-l'], ['loginctl', 'lock-session']],
    screensaver: [['xfce4-screensaver-command', '--activate'], ['mate-screensaver-command', '--activate'],
        ['light-locker-command', '-a'], ['xscreensaver-command', '-activate'], ['loginctl', 'lock-session']],
};

/** Any desktop on X11: XFCE, MATE, LXQt, i3… Keys with xdotool, windows with libwnck. */
class X11Desktop extends Desktop {
    constructor(name, {Gdk, Gtk, GdkX11, Wnck}) {
        super(name);
        Object.assign(this, {_Gdk: Gdk, _Gtk: Gtk, _GdkX11: GdkX11, _Wnck: Wnck});
        this._screen = Wnck?.Screen.get_default() ?? null;
        this.canMoveWindows = !!this._screen;
        if (output(['pgrep', '-u', String(new Gio.Credentials().get_unix_user()), '-x', 'touchegg']) !== null)
            this.fingersTakenBy = 'Touchégg';
    }

    get tools() {
        return {
            ...super.tools, ...CLOSE_LOCKS,
            'display-sleep': [['sh', '-c', 'sleep 0.7; exec xset dpms force off']],
            'app-grid': [['xfce4-popup-whiskermenu'], ['xfce4-popup-applicationsmenu'], ['mate-panel-control', '--main-menu'],
                ['rofi', '-show', 'drun']],
            screenshot: [['xfce4-screenshooter'], ['mate-screenshot'], ['spectacle'], ['gnome-screenshot'], ['lximage-qt', '--screenshot']],
        };
    }

    supports(action) {
        if (['workspace-prev', 'workspace-next', 'show-desktop', 'minimize-all', 'switch-app'].includes(action))
            return !!this._screen;
        if (['back', 'forward', 'preview', 'right-click'].includes(action))
            return this._canPress();
        if (action === 'display-sleep')
            return !!which('xset');
        return super.supports(action);
    }

    _do(name, value) {
        switch (name) {
        case 'back':
        case 'forward':
            // Alt+arrows mean something else in a terminal
            if (!TERMINAL.test(this._appInFront()))
                this._press({mods: ['alt'], key: name === 'back' ? 'Left' : 'Right'});
            return;
        case 'preview':
            if (FILES.test(this._appInFront()))
                this._press({mods: [], key: 'space'});
            return;
        case 'right-click':
            start(['xdotool', 'click', '3']);
            return;
        case 'workspace-prev':
        case 'workspace-next':
            this._goto(name === 'workspace-next' ? 1 : -1);
            return;
        case 'show-desktop':
            this._update();
            this._screen.toggle_showing_desktop(!this._screen.get_showing_desktop());
            this._flush();
            return;
        case 'minimize-all':
            this._windows().forEach(w => w.minimize());
            this._flush();
            return;
        case 'switch-app':
            this._switchApp();
            return;
        default:
            super._do(name, value);
        }
    }

    _canPress() {
        return !!which('xdotool');
    }

    _press({mods, key}) {
        start(['xdotool', 'key', '--clearmodifiers', [...mods, key].join('+')]);
    }

    keysHeld() {
        const {ModifierType} = this._Gdk;
        const seat = this._Gdk.Display.get_default().get_default_seat();
        const held = this._Gdk.get_default_root_window().get_device_position(seat.get_pointer()).at(-1);
        return {ctrl: !!(held & ModifierType.CONTROL_MASK), shift: !!(held & ModifierType.SHIFT_MASK),
            alt: !!(held & ModifierType.MOD1_MASK)};
    }

    _canReadSelection() {
        return true;
    }

    _selection(done) {
        this._Gtk.Clipboard.get(this._Gdk.SELECTION_PRIMARY).request_text((_c, text) => done(text));
    }

    // ---- windows
    _update() {
        this._screen.force_update();
    }

    /** Wnck only queues its requests. */
    _flush() {
        this._Gdk.Display.get_default().flush();
    }

    _appInFront() {
        if (!this._screen)
            return '';
        this._update();
        return this._screen.get_active_window()?.get_class_group_name() ?? '';
    }

    /** On this workspace, front to back. */
    _windows() {
        this._update();
        const here = this._screen.get_active_workspace();
        return this._screen.get_windows_stacked().reverse().filter(w => !w.is_minimized() && !w.is_skip_tasklist() &&
            (!here || w.is_visible_on_workspace(here)));
    }

    _switchApp() {
        const [front, ...rest] = this._windows();
        const next = rest.find(w => w.get_class_group_name() !== front.get_class_group_name());
        if (!next)
            return;
        next.activate(this._time());
        this._flush();
    }

    /** The X server's time, which window managers compare to decide what may come to the front. */
    _time() {
        if (!this._clock) {
            this._clock = new this._Gtk.Invisible();
            this._clock.add_events(this._Gdk.EventMask.PROPERTY_CHANGE_MASK);
            this._clock.realize();
        }
        return this._GdkX11.x11_get_server_time(this._clock.get_window());
    }

    _goto(step) {
        this._update();
        const here = this._screen.get_active_workspace();
        const next = here && this._screen.get_workspace(here.get_number() + step);
        if (!next)
            return;
        next.activate(this._time());
        this._flush();
    }

    grab() {
        if (!this._screen)
            return false;
        this._update();
        const window = this._screen.get_active_window();
        if (!window || window.is_fullscreen() || window.get_window_type() !== this._Wnck.WindowType.NORMAL)
            return false;
        if (window.is_maximized())
            window.unmaximize();
        this._flush();
        this._moving = {window, x: 0, y: 0, start: null};
        return true;
    }

    moveBy(dx, dy) {
        const m = this._moving;
        if (!m)
            return;
        m.x += dx;
        m.y += dy;
        if (m.waiting)
            return;
        // Once for each picture on the screen is enough
        m.waiting = this.later(16, () => {
            m.waiting = null;
            this._update();
            // Wnck adds the frame to what it's given, and STATIC means the place inside the frame
            m.start ??= m.window.get_geometry().slice(0, 2);
            const {WindowMoveResizeMask: Mask, WindowGravity} = this._Wnck;
            m.window.set_geometry(WindowGravity.STATIC, Mask.X | Mask.Y,
                Math.round(m.start[0] + m.x), Math.round(m.start[1] + m.y), 0, 0);
            this._flush();
        });
    }

    drop() {
        this._moving = null;
    }
}

/** Cinnamon, on X11 and Wayland, through its own D-Bus interface. */
class Cinnamon extends Desktop {
    constructor() {
        super('Cinnamon');
        this.canMoveWindows = true;
        this.differs = {'app-windows': 'shows all windows', 'app-grid': 'the menu', screensaver: 'the lock screen'};
        if (schema('org.cinnamon.gestures')?.get_boolean('enabled'))
            this.fingersTakenBy = 'Cinnamon’s own gestures (System Settings → Gestures)';
        // Kept in Cinnamon, so a key isn't a new keyboard each time
        this._setup = `const C = imports.gi.Clutter, M = imports.gi.Meta;
            const own = global.laptopGestures ??= (() => { const seat = C.get_default_backend().get_default_seat();
                return {keyboard: seat.create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE),
                    mouse: seat.create_virtual_device(C.InputDeviceType.POINTER_DEVICE)}; })();
            const now = imports.gi.GLib.get_monotonic_time();
            const press = names => { const keys = names.map(n => C['KEY_' + n]);
                if (keys.some(k => typeof k !== 'number')) return false;
                keys.forEach(k => own.keyboard.notify_keyval(now, k, C.KeyState.PRESSED));
                keys.reverse().forEach(k => own.keyboard.notify_keyval(now, k, C.KeyState.RELEASED));
                return true; };`;
    }

    /** Runs a little of our own code in Cinnamon; anything from the settings goes in quoted. */
    _eval(code, done = null) {
        this._bus.call('org.Cinnamon', '/org/Cinnamon', 'org.Cinnamon', 'Eval',
            new GLib.Variant('(s)', [`(() => { ${this._setup} ${code} })()`]), null,
            Gio.DBusCallFlags.NO_AUTO_START, 3000, null, (bus, result) => {
                let answer = null;
                try {
                    const [ok, value] = bus.call_finish(result).recursiveUnpack();
                    if (ok)
                        answer = value ? JSON.parse(value) : null;
                    else
                        console.warn(`Laptop Gestures: Cinnamon said ${value}`);
                } catch (error) {
                    console.warn(`Laptop Gestures: Cinnamon: ${error.message}`);
                }
                done?.(answer);
            });
    }

    get tools() {
        return {
            ...super.tools,
            lock: [['cinnamon-screensaver-command', '--lock']],
            screensaver: [['cinnamon-screensaver-command', '--activate']],
            'display-sleep': env('XDG_SESSION_TYPE') === 'x11' ? [['sh', '-c', 'sleep 0.7; exec xset dpms force off']] : [],
        };
    }

    supports(action) {
        return ['overview', 'app-windows', 'app-grid', 'workspace-prev', 'workspace-next', 'show-desktop', 'minimize-all',
            'switch-app', 'back', 'forward', 'preview', 'right-click', 'calendar', 'notifications', 'zoom', 'key:', 'lookup',
            'volume-up', 'volume-down'].includes(action) || super.supports(action);
    }

    _do(name, value) {
        const keys = {'volume-up': 'AudioRaiseVolume', 'volume-down': 'AudioLowerVolume', 'brightness-up': 'MonBrightnessUp',
            'brightness-down': 'MonBrightnessDown', 'keyboard-light-up': 'KbdBrightnessUp', 'keyboard-light-down': 'KbdBrightnessDown'};
        const applet = {'app-grid': 'menu@cinnamon.org', calendar: 'calendar@cinnamon.org', notifications: 'notifications@cinnamon.org'};
        if (keys[name]) {           // as from a keyboard, so Cinnamon shows its level pop-up
            this._eval(`press([${quote(keys[name])}]);`);
        } else if (applet[name]) {
            this._eval(`const [a] = imports.ui.appletManager.getRunningInstancesForUuid(${quote(applet[name])});
                if (a) a._openMenu ? a._openMenu() : a.menu.toggle();`);
        } else if (name === 'overview' || name === 'app-windows') {
            this._eval('imports.ui.main.overview.toggle();');
        } else if (name === 'workspace-prev' || name === 'workspace-next') {
            this._call('org.Cinnamon', '/org/Cinnamon', 'org.Cinnamon',
                name === 'workspace-prev' ? 'switchWorkspaceLeft' : 'switchWorkspaceRight');
        } else if (name === 'show-desktop') {
            this._eval('global.workspace_manager.toggle_desktop(global.get_current_time());');
        } else if (name === 'minimize-all') {
            this._eval(`global.workspace_manager.get_active_workspace().list_windows()
                .filter(w => !w.minimized && !w.is_skip_taskbar() && w.can_minimize()).forEach(w => w.minimize());`);
        } else if (name === 'switch-app') {
            this._eval(`const t = imports.gi.Cinnamon.WindowTracker.get_default();
                const all = global.display.get_tab_list(M.TabList.NORMAL_ALL, null);
                const next = all.find(w => t.get_window_app(w) !== t.get_window_app(all[0]));
                if (next) imports.ui.main.activateWindow(next);`);
        } else if (name === 'back' || name === 'forward') {
            this._eval(`if (imports.ui.main.overview.visible) { imports.ui.main.overview.hide(); return; }
                const w = global.display.focus_window;
                if (w && !${TERMINAL}.test(w.get_wm_class() ?? '')) press(['Alt_L', '${name === 'back' ? 'Left' : 'Right'}']);`);
        } else if (name === 'preview') {
            this._eval(`if (${FILES}.test(global.display.focus_window?.get_wm_class() ?? '')) press(['space']);`);
        } else if (name === 'right-click') {
            this._eval(`for (const s of [C.ButtonState.PRESSED, C.ButtonState.RELEASED])
                own.mouse.notify_button(now, C.BUTTON_SECONDARY, s);`);
        } else if (name === 'zoom') {
            this._zoom(value);
        } else {
            super._do(name, value);
        }
    }

    _canPress() {
        return true;
    }

    _press({mods, key}) {
        const names = {ctrl: 'Control_L', shift: 'Shift_L', alt: 'Alt_L', super: 'Super_L'};
        this._eval(`return press(${quote([...mods.map(m => names[m]), key])});`, ok => ok === false &&
            this.notify('Laptop Gestures', `“${key}” isn't a key`));
    }

    keysHeld() {
        const [ok, held] = this._ask('org.Cinnamon', '/org/Cinnamon', 'org.Cinnamon', 'Eval',
            new GLib.Variant('(s)', ['global.get_pointer()[2]'])) ?? [false, 0];
        return ok ? {shift: !!(held & 1), ctrl: !!(held & 4), alt: !!(held & 8)} : {};
    }

    _zoom(way) {
        const apps = schema('org.cinnamon.desktop.a11y.applications');
        const magnifier = schema('org.cinnamon.desktop.a11y.magnifier');
        const on = apps.get_boolean('screen-magnifier-enabled');
        const now = on ? magnifier.get_double('mag-factor') : 1;
        const factor = Math.min(5, way === 'in' ? now * 1.25 : way === 'out' ? now / 1.25 : on ? 1 : 2);
        if (factor >= 1.05)
            magnifier.set_double('mag-factor', factor);
        apps.set_boolean('screen-magnifier-enabled', factor >= 1.05);
    }

    _selection(done) {
        this._eval(`const St = imports.gi.St; own.word = null;
            St.Clipboard.get_default().get_text(St.ClipboardType.PRIMARY, (_c, text) => (own.word = text)); return true;`,
        () => this.later(80, () => this._eval('return own.word;', done)));
    }

    grab() {
        const m = this._moving = {x: 0, y: 0, sent: [0, 0], busy: true};
        this._eval(`const w = global.display.focus_window; own.window = null;
            if (!w || !w.allows_move() || w.is_fullscreen()) return false;
            if (w.get_maximized()) w.unmaximize(M.MaximizeFlags.BOTH);
            own.window = w; own.at = null; return true;`, ok => {
            m.busy = !ok;
            if (ok)
                this._send(m);
        });
        return true;
    }

    moveBy(dx, dy) {
        const m = this._moving;
        if (!m)
            return;
        m.x += dx;
        m.y += dy;
        this._send(m);
    }

    /** The next step goes when the last one has arrived. */
    _send(m) {
        const [x, y] = [Math.round(m.x), Math.round(m.y)];
        if (m.busy || x === m.sent[0] && y === m.sent[1])
            return;
        m.busy = true;
        m.sent = [x, y];
        this._eval(`const w = own.window; if (!w) return false;
            if (!own.at) { const r = w.get_frame_rect(); own.at = [r.x, r.y]; }
            w.move_frame(true, own.at[0] + ${x}, own.at[1] + ${y}); return true;`, ok => {
            m.busy = !ok;
            if (ok)
                this._send(m);
        });
    }

    drop() {
        this._moving = null;
    }
}

/** KDE Plasma, through the shortcuts it lets programs call by name. */
class Plasma extends Desktop {
    constructor() {
        super('KDE Plasma');
        this.differs = {screensaver: 'the lock screen'};
        if (!this._shortcut('minimize-all'))        // it's a script that is off at first
            this.differs['minimize-all'] = 'Show desktop';
        // On Wayland, Plasma has its own swipes and pinches and they can't be turned off
        if (env('XDG_SESSION_TYPE') === 'wayland')
            this.fingersTakenBy = 'Plasma’s own touchpad gestures';
    }

    get _shortcuts() {
        return {
            overview: ['kwin', 'Overview'],
            'app-windows': ['kwin', 'ExposeClass'],
            'app-grid': ['plasmashell', 'activate application launcher'],
            'show-desktop': ['kwin', 'Show Desktop'],
            'minimize-all': ['kwin', 'MinimizeAll'],
            'workspace-prev': ['kwin', 'Switch to Previous Desktop'],
            'workspace-next': ['kwin', 'Switch to Next Desktop'],
            'volume-up': ['kmix', 'increase_volume'],
            'volume-down': ['kmix', 'decrease_volume'],
            'brightness-up': ['org_kde_powerdevil', 'Increase Screen Brightness'],
            'brightness-down': ['org_kde_powerdevil', 'Decrease Screen Brightness'],
            'keyboard-light-up': ['org_kde_powerdevil', 'Increase Keyboard Brightness'],
            'keyboard-light-down': ['org_kde_powerdevil', 'Decrease Keyboard Brightness'],
            'display-sleep': ['org_kde_powerdevil', 'Turn Off Screen'],
            lock: ['ksmserver', 'Lock Session'],
            screensaver: ['ksmserver', 'Lock Session'],
            'zoom-in': ['kwin', 'view_zoom_in'],
            'zoom-out': ['kwin', 'view_zoom_out'],
        };
    }

    get tools() {
        return {...super.tools, screenshot: [['spectacle']]};
    }

    /** The shortcut for an action, if this Plasma has it: parts of it can be missing or turned off. */
    _shortcut(action) {
        const found = this._shortcuts[action];
        const [names] = found && this._ask('org.kde.kglobalaccel', `/component/${found[0]}`,
            'org.kde.kglobalaccel.Component', 'shortcutNames') || [[]];
        if (names.includes(found?.[1]))
            return found;
        return action === 'minimize-all' && this.differs[action] ? this._shortcut('show-desktop') : null;
    }

    supports(action) {
        return !!this._shortcut(action === 'zoom' ? 'zoom-in' : action) || super.supports(action);
    }

    _do(name, value) {
        const shortcut = this._shortcut(name === 'zoom' ? value === 'out' ? 'zoom-out' : 'zoom-in' : name);
        if (!shortcut) {
            super._do(name, value);
            return;
        }
        const call = () => this._call('org.kde.kglobalaccel', `/component/${shortcut[0]}`, 'org.kde.kglobalaccel.Component',
            'invokeShortcut', new GLib.Variant('(s)', [shortcut[1]]));
        // A moment for the finger to leave the touchpad, or it would wake up at once
        if (name === 'display-sleep')
            this.later(700, call);
        else
            call();
    }
}

/** Sway and Hyprland: their own commands, and wtype for keys. */
class Tiling extends Desktop {
    constructor(name) {
        super(name);
        this._sway = name === 'Sway';
        const config = this._sway ? output(['swaymsg', '-t', 'get_config'])
            : output(['cat', `${GLib.get_user_config_dir()}/hypr/hyprland.conf`]);
        if (this._sway ? /^\s*bindgesture\s/m.test(config?.replaceAll('\\n', '\n') ?? '')
            : /^\s*(gesture\s*=|workspace_swipe\s*=\s*(1|true|yes|on))/m.test(config ?? ''))
            this.fingersTakenBy = `the gestures in ${name}’s own settings`;
    }

    get tools() {
        const lockers = [['swaylock', '-f'], ['hyprlock'], ['gtklock', '-d'], ['loginctl', 'lock-session']];
        return {
            ...super.tools, lock: lockers, screensaver: lockers,
            'app-grid': [['wofi', '--show', 'drun'], ['fuzzel'], ['rofi', '-show', 'drun'], ['hyprlauncher']],
            screenshot: [['grimblast', 'copysave', 'screen'], ['hyprshot', '-m', 'output'],
                ['sh', '-c', 'grim "$(xdg-user-dir PICTURES)/$(date +%F_%H-%M-%S).png"']],
            'workspace-prev': [this._sway ? ['swaymsg', 'workspace', 'prev'] : ['hyprctl', 'dispatch', 'workspace', 'r-1']],
            'workspace-next': [this._sway ? ['swaymsg', 'workspace', 'next'] : ['hyprctl', 'dispatch', 'workspace', 'r+1']],
            notifications: [['swaync-client', '-t'], ['makoctl', 'restore']],
        };
    }

    supports(action) {
        return action === 'back' || action === 'forward' ? this._canPress() : super.supports(action);
    }

    _do(name, value) {
        if (name === 'back' || name === 'forward')
            this._press({mods: ['alt'], key: name === 'back' ? 'Left' : 'Right'});
        else
            super._do(name, value);
    }

    _canPress() {
        return !!which('wtype');
    }

    _press({mods, key}) {
        const names = {super: 'logo'};
        const each = flag => mods.flatMap(m => [flag, names[m] ?? m]);
        start(['wtype', ...each('-M'), '-k', key, ...each('-m')]);
    }
}

/** Cutefish, the desktop of GleamOS and CutefishOS, through the actions it lets programs call by name. */
class Cutefish extends Desktop {
    constructor() {
        super('Cutefish');
        this.canMoveWindows = true;
        this.differs = {'app-windows': 'shows all windows', screensaver: 'the lock screen'};
    }

    /** The names of its actions. Asked again while there's no answer: at login it may not be ready yet. */
    get _has() {
        const names = this._names ?? this._ask(...this._shortcuts, 'accelerators')?.[0].match(/"name":"[\w-]+"/g);
        this._names = names ?? null;
        return new Set(names?.map(n => n.slice(8, -1)) ?? []);
    }

    get _shortcuts() {
        return ['org.cutefish.Shortcuts1', '/org/cutefish/Shortcuts1', 'org.cutefish.Shortcuts1'];
    }

    get _actions() {
        return {
            overview: 'toggle-overview',
            'app-windows': 'toggle-overview',
            'app-grid': 'toggle-app-list',
            'show-desktop': 'toggle-show-desktop',
            'workspace-prev': 'desks-activate-desk-left',
            'workspace-next': 'desks-activate-desk-right',
            'volume-up': 'volume-up',
            'volume-down': 'volume-down',
            'brightness-up': 'brightness-up',
            'brightness-down': 'brightness-down',
            'keyboard-light-up': 'keyboard-brightness-up',
            'keyboard-light-down': 'keyboard-brightness-down',
            lock: 'lock-screen',
            screensaver: 'lock-screen',
        };
    }

    get tools() {
        return {...super.tools, calendar: [['cutefish-calendar']], 'task-manager': [['cutefish-system-monitor'], ...super.tools['task-manager']]};
    }

    supports(action) {
        if (/^(brightness|keyboard-light)-/.test(action) && !this._light(action))
            return false;
        return this._has.has(this._actions[action]) || ['switch-app', 'minimize-all'].includes(action) || super.supports(action);
    }

    /** Cutefish lets no program press keys, but its screenshot can be asked for. */
    _instead(shortcut) {
        return shortcut === 'Print' ? ['gdbus', 'call', '--session', '-d', 'org.cutefish.Screenshot', '-o', '/Screenshot',
            '-m', 'org.cutefish.Screenshot.startCaptureMode'] : null;
    }

    _do(name, value) {
        const action = this._actions[name];
        if (this._has.has(action)) {
            this._call(...this._shortcuts, 'performAction', new GLib.Variant('(s)', [action]));
        } else if (name === 'switch-app') {
            const [front, ...rest] = this._windows();
            const next = rest.find(w => w.appId !== front.appId);
            if (next)
                this._window('ActivateWindow', 't', next.id);
        } else if (name === 'minimize-all') {
            this._windows().forEach(w => this._window('MinimizeWindow', 't', w.id));
        } else {
            super._do(name, value);
        }
    }

    keysHeld() {
        const [held] = this._ask('org.cutefish.HotCorners1', '/org/cutefish/HotCorners1', 'org.cutefish.HotCorners1',
            'heldModifiers') ?? [0];
        return {shift: !!(held & 1), ctrl: !!(held & 2), alt: !!(held & 8)};
    }

    // ---- windows
    get _wm() {
        return ['org.cutefish.WindowDebug1', '/org/cutefish/WindowDebug1', 'org.cutefish.WindowDebug1'];
    }

    _window(method, types, ...values) {
        this._call(...this._wm, method, new GLib.Variant(`(${types})`, values));
    }

    /** On this desk, front to back. */
    _windows() {
        const [all] = this._ask(...this._wm, 'ListWindows') ?? ['[]'];
        return JSON.parse(all).filter(w => w.role === 'normal' && w.visible && w.state !== 'minimized' && !w.popup)
            .map(w => ({...w, id: Number(w.id)})).reverse();
    }

    grab() {
        const all = this._windows();
        const window = all.find(w => w.active) ?? all[0];       // none is, after changing desks
        if (!window || window.state === 'fullscreen')
            return false;
        this._moving = {id: window.id, at: window.bounds, x: 0, y: 0, first: window.state !== 'normal'};
        return true;
    }

    moveBy(dx, dy) {
        const m = this._moving;
        if (!m)
            return;
        m.x += dx;
        m.y += dy;
        if (m.waiting)
            return;
        m.waiting = this.later(16, () => {
            m.waiting = null;
            if (m.first) {              // maximized: it gets its own size back first
                m.first = false;
                this._window('RestoreWindow', 't', m.id);
            }
            this._window('MoveWindow', 'tii', m.id, Math.round(m.at[0] + m.x), Math.round(m.at[1] + m.y));
        });
    }

    drop() {
        this._moving = null;
    }
}

/** The desktop this session runs. `x11`: {Gdk, Gtk, Wnck, GdkX11}, when there is X11 and they could be loaded. */
export function desktopHere(x11 = null) {
    const names = env('XDG_CURRENT_DESKTOP').split(':').map(n => n.toLowerCase());
    if (names.includes('x-cinnamon') || names.includes('cinnamon'))
        return new Cinnamon();
    if (names.includes('kde'))
        return new Plasma();
    if (names.includes('cutefish') && env('XDG_SESSION_TYPE') === 'wayland')
        return new Cutefish();
    if (names.includes('sway') || env('SWAYSOCK'))
        return new Tiling('Sway');
    if (names.includes('hyprland') || env('HYPRLAND_INSTANCE_SIGNATURE'))
        return new Tiling('Hyprland');
    const name = env('XDG_CURRENT_DESKTOP').split(':')[0] || 'this desktop';
    return x11 ? new X11Desktop(name, x11) : new Desktop(name);
}

/** GTK 3 and libwnck for X11 desktops. Not in the app, which has GTK 4 already. */
export async function loadX11() {
    if (env('XDG_SESSION_TYPE') === 'wayland' || !env('DISPLAY'))
        return null;
    try {
        const [{default: Gdk}, {default: Gtk}, {default: GdkX11}] = await Promise.all(
            ['gi://Gdk?version=3.0', 'gi://Gtk?version=3.0', 'gi://GdkX11?version=3.0'].map(m => import(m)));
        Gtk.init(null);
        const Wnck = await import('gi://Wnck?version=3.0').then(m => m.default, () => null);
        return Gdk.Display.get_default() ? {Gdk, Gtk, GdkX11, Wnck} : null;
    } catch (error) {
        console.warn(`Laptop Gestures: no X11 parts: ${error.message}`);
        return null;
    }
}
