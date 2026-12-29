// The gestures on desktops other than GNOME: runs in the background and does what the extension
// does in GNOME, as far as the desktop lets it.      gjs -m desktop.js
// Started at login. Where GNOME Shell runs, the extension does it all and this ends at once.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {desktopHere, loadX11} from './desktops.js';
import {Engine} from './engine.js';

const HERE = Gio.File.new_for_uri(import.meta.url).get_parent();
const NAME = 'io.github.Htnameh50959.LaptopGestures.Desktop';
const PATH = '/io/github/Htnameh50959/LaptopGestures/Desktop';
const XML = `<node><interface name="${NAME}">
  <method name="Quit"/>
  <property name="Version" type="s" access="read"/>
  <property name="State" type="s" access="read"/>
</interface></node>`;
const LOCKERS = ['org.cinnamon.ScreenSaver', 'org.mate.ScreenSaver', 'org.xfce.ScreenSaver', 'org.freedesktop.ScreenSaver'];
const LOCK_PROGRAMS = 'swaylock|hyprlock|gtklock|waylock';

function call(bus, name, path, iface, method, args = null) {
    return bus.call_sync(name, path, iface, method, args, null, Gio.DBusCallFlags.NO_AUTO_START, 2000, null).recursiveUnpack();
}

/** Only GNOME Shell answers this; some other desktops use the name org.gnome.Shell too. */
function gnomeShellRuns() {
    try {
        call(Gio.DBus.session, 'org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', 'ListExtensions');
        return true;
    } catch {
        return false;
    }
}

class Background {
    constructor(loop, desktop, settings) {
        this._loop = loop;
        this._desktop = desktop;
        this._settings = settings;
        this._engine = new Engine(desktop, (ms, fn) => desktop.later(ms, fn));
        this._engine.fingersTaken = !!desktop.fingersTakenBy;
        this._failures = 0;
        this._locked = new Set();
        this.State = 'off';
        try {
            this.Version = new TextDecoder().decode(HERE.get_child('VERSION').load_contents(null)[1]).trim();
        } catch {
            this.Version = '';
        }
        if (desktop.fingersTakenBy)
            console.log(`Laptop Gestures: leaving three- and four-finger swipes to ${desktop.fingersTakenBy}`);

        this._settings.connect('changed', (_s, key) => {
            this._load();
            if (key === 'desktop-on' || key === 'edge-size')
                this._restart();
        });
        this._load();
        this._watchSession();
        this._watchLock();
        this._start();
    }

    Quit() {
        this._stop();
        this._loop.quit();
    }

    _load() {
        this._engine.bindings = this._settings.get_value('bindings').deepUnpack();
        this._engine.distance = this._settings.get_int('swipe-distance');
    }

    // ---- someone else at the computer, or a locked screen: nothing happens
    _watchSession() {
        this._here = true;
        const [bus, manager] = [Gio.DBus.system, 'org.freedesktop.login1'];
        try {
            const [path] = call(bus, manager, '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', 'GetSession',
                new GLib.Variant('(s)', [GLib.getenv('XDG_SESSION_ID') || 'auto']));
            const read = () => {
                try {
                    const [all] = call(bus, manager, path, 'org.freedesktop.DBus.Properties', 'GetAll',
                        new GLib.Variant('(s)', ['org.freedesktop.login1.Session']));
                    this._here = all.Active !== false;
                    this._lock('login', all.LockedHint === true);
                } catch {
                    this._here = true;
                }
            };
            bus.signal_subscribe(manager, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', path, null,
                Gio.DBusSignalFlags.NONE, read);
            read();
        } catch {
            // no systemd-logind
        }
    }

    _watchLock() {
        for (const name of LOCKERS) {
            Gio.DBus.session.signal_subscribe(null, name, 'ActiveChanged', null, null, Gio.DBusSignalFlags.NONE,
                (_b, _s, _p, _i, _n, args) => this._lock(name, args.recursiveUnpack()[0] === true));
            try {
                this._lock(name, call(Gio.DBus.session, name, `/${name.replaceAll('.', '/')}`, name, 'GetActive')[0] === true);
            } catch {
                // this desktop has another one
            }
        }
    }

    _lock(who, locked) {
        if (locked)
            this._locked.add(who);
        else
            this._locked.delete(who);
        this._engine.reset();
    }

    get _away() {
        if (!this._here || this._locked.size)
            return true;
        if (!['Sway', 'Hyprland'].includes(this._desktop.name))
            return false;
        // These tell nobody when they lock
        const p = Gio.Subprocess.new(['pgrep', '-u', String(new Gio.Credentials().get_unix_user()), '-x', LOCK_PROGRAMS],
            Gio.SubprocessFlags.STDOUT_SILENCE);
        p.wait(null);
        return p.get_successful();
    }

    _on({id, detail = null}) {
        if (id === 'ready') {
            this._failures = 0;
            this.State = 'on';
        } else if (id === 'multi' && detail.phase === 'update' || !this._away) {
            // Updates come only after a begin, which was let through or not
            this._engine.on(id, detail);
        } else {
            this._engine.reset();
        }
    }

    // ---- the helper
    _start() {
        if (!this._settings.get_boolean('desktop-on'))
            return;
        this.State = 'starting';
        const file = GLib.getenv('LAPTOP_GESTURES_HELPER') ??
            HERE.get_child('helper').get_child('touchpad.py').get_path();
        this._helper = Gio.Subprocess.new(
            ['/usr/bin/python3', '-I', file, '--fingers', '--edge', String(this._settings.get_double('edge-size'))],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        this._cancel = new Gio.Cancellable();
        const [helper, cancel] = [this._helper, this._cancel];
        this._read(new Gio.DataInputStream({base_stream: helper.get_stdout_pipe()}), cancel);
        helper.wait_async(cancel, (_p, result) => {
            try {
                helper.wait_finish(result);
            } catch {
                return;                 // we stopped it ourselves
            }
            this._helper = null;
            this._engine.reset();
            const code = helper.get_if_exited() ? helper.get_exit_status() : -1;
            this.State = code === 3 ? 'no access' : code === 4 ? 'no touchpad' : 'starting';
            // The touchpad goes away for a moment around suspend
            if (code !== 3 && code !== 4 && ++this._failures <= 20)
                this._again = this._desktop.later(Math.min(30, 2 * this._failures) * 1000, () => this._start());
        });
    }

    _read(stream, cancel) {
        stream.read_line_async(GLib.PRIORITY_DEFAULT, cancel, (_s, result) => {
            let line;
            try {
                [line] = stream.read_line_finish_utf8(result);
            } catch {
                return;
            }
            if (line === null || cancel.is_cancelled())
                return;
            try {
                this._on(JSON.parse(line));
            } catch (error) {
                console.error(`Laptop Gestures: ${error.message}`);
            }
            this._read(stream, cancel);
        });
    }

    _stop() {
        this._again?.();
        this._cancel?.cancel();
        this._helper?.force_exit();
        this._helper = this._cancel = this._again = null;
        this._engine.reset();
        this.State = 'off';
    }

    _restart() {
        this._waiting?.();
        this._waiting = this._desktop.later(300, () => {
            this._stop();
            this._failures = 0;
            this._start();
        });
    }
}

if (gnomeShellRuns())
    System.exit(0);
const loop = new GLib.MainLoop(null, false);
const source = Gio.SettingsSchemaSource.new_from_directory(
    HERE.get_child('schemas').get_path(), Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.laptop-gestures', true)});
const desktop = desktopHere(await loadX11());

let background = null, object = null;      // both kept: the object goes when nobody holds it
Gio.bus_own_name(Gio.BusType.SESSION, NAME, Gio.BusNameOwnerFlags.DO_NOT_QUEUE, null, () => {
    background = new Background(loop, desktop, settings);
    object = Gio.DBusExportedObject.wrapJSObject(XML, background);
    object.export(Gio.DBus.session, PATH);
    console.log(`Laptop Gestures: running on ${desktop.name}`);
}, () => loop.quit());                  // it runs already, or the session is over
// GNOME Shell started after all
Gio.bus_watch_name(Gio.BusType.SESSION, 'org.gnome.Shell', Gio.BusNameWatcherFlags.NONE,
    () => gnomeShellRuns() && loop.quit(), null);
await loop.runAsync();
object?.unexport();
background?._stop();
