// The Laptop Gestures app: are the gestures running, on/off, every setting (the same pages as
// in GNOME's Extensions app), updates and uninstall. On other desktops than GNOME it's desktop.js
// that runs the gestures, and this app starts it.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {programInvocationName} from 'system';

import {desktopHere} from './desktops.js';
import {SettingsPages, shellSettings} from './settingsui.js';
import {updateRow} from './updaterow.js';

const APP_ID = 'io.github.Htnameh50959.LaptopGestures';
const HERE = Gio.File.new_for_uri(import.meta.url).get_parent();
const metadata = JSON.parse(new TextDecoder().decode(HERE.get_child('metadata.json').load_contents(null)[1]));
const UUID = metadata.uuid;
const DESKTOP = 'io.github.Htnameh50959.LaptopGestures.Desktop';
const DESKTOP_PATH = '/io/github/Htnameh50959/LaptopGestures/Desktop';
const installed = readText('VERSION');      // null when it's not from the package

function readText(name) {
    try {
        return new TextDecoder().decode(HERE.get_child(name).load_contents(null)[1]).trim();
    } catch {
        return null;
    }
}

function gestureSettings() {
    const source = Gio.SettingsSchemaSource.new_from_directory(
        HERE.get_child('schemas').get_path(), Gio.SettingsSchemaSource.get_default(), false);
    return new Gio.Settings({settings_schema: source.lookup(metadata['settings-schema'], true)});
}

const isOn = shell => !shell.get_boolean('disable-user-extensions') &&
    shell.get_strv('enabled-extensions').includes(UUID) &&
    !shell.get_strv('disabled-extensions').includes(UUID);

function setOn(shell, on) {
    const without = key => shell.get_strv(key).filter(u => u !== UUID);
    if (on) {
        shell.set_boolean('disable-user-extensions', false);
        shell.set_strv('disabled-extensions', without('disabled-extensions'));
        shell.set_strv('enabled-extensions', [...without('enabled-extensions'), UUID]);
    } else {
        shell.set_strv('enabled-extensions', without('enabled-extensions'));
    }
}

// What the running GNOME Shell knows about the extension: {} if it hasn't loaded it, null if there is no shell.
function askShell(done) {
    Gio.DBus.session.call('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions',
        'GetExtensionInfo', new GLib.Variant('(s)', [UUID]), null,
        Gio.DBusCallFlags.NO_AUTO_START, 3000, null, (bus, result) => {
            let info = null;
            try {
                [info] = bus.call_finish(result).recursiveUnpack();
            } catch {
                // no GNOME Shell in this session
            }
            done(info);
        });
}

function describe(info) {
    if (!Object.keys(info).length)
        return ['Log out and back in', 'GNOME finds newly installed extensions only when you log in.'];
    if (info.state === 3)
        return ['Something went wrong', info.error || 'GNOME couldn’t start the gestures.'];
    if (info.state === 4)
        return ['Doesn’t fit this GNOME version', `Made for GNOME ${metadata['shell-version'].join(', ')}.`];
    if (info.state === 1 && installed && info['version-name'] !== installed)
        return ['Log out and back in', `Version ${installed} is installed. GNOME still runs the one from before.`];
    if (info.state === 1)
        return ['The gestures are on', 'Each page here lists gestures and what they do.'];
    return ['The gestures are off', 'Turn them on below.'];
}

function uninstall(window) {
    const keep = new Gtk.CheckButton({label: 'Keep my settings', halign: Gtk.Align.CENTER});
    const ask = new Adw.AlertDialog({
        heading: 'Uninstall Laptop Gestures?',
        body: 'The gestures, this app and its settings are removed from this computer.',
        extra_child: keep,
    });
    ask.add_response('cancel', 'Cancel');
    ask.add_response('uninstall', 'Uninstall');
    ask.set_response_appearance('uninstall', Adw.ResponseAppearance.DESTRUCTIVE);
    ask.connect('response', (_d, response) => {
        if (response !== 'uninstall')
            return;
        window.sensitive = false;
        const finish = (heading, body, quit) => {
            window.sensitive = true;
            const end = new Adw.AlertDialog({heading, body});
            end.add_response('ok', quit ? 'Close' : 'OK');
            end.connect('response', () => quit && window.destroy());
            end.present(window);
        };
        try {
            const run = Gio.Subprocess.new(
                ['bash', HERE.get_child('uninstall.sh').get_path(), ...keep.active ? ['--keep-settings'] : []],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_MERGE);
            run.communicate_utf8_async(null, null, (_p, result) => {
                const [, output] = run.communicate_utf8_finish(result);
                if (run.get_successful())
                    finish('Laptop Gestures is removed', 'To have it back, install the package again.', true);
                else
                    finish('Couldn’t uninstall', output.trim(), false);
            });
        } catch (e) {
            finish('Couldn’t uninstall', e.message, false);
        }
    });
    ask.present(window);
}

/** On/off in GNOME, where the gestures are an extension. */
function onOff(window) {
    const shell = shellSettings();
    const group = new Adw.PreferencesGroup();
    const status = new Adw.ActionRow({title_lines: 0, subtitle_lines: 0, use_markup: false});
    const refresh = () => askShell(info => {
        [status.title, status.subtitle] = describe(info ?? {});
    });
    group.add(status);

    const toggle = new Adw.SwitchRow({title: 'Use the gestures', sensitive: shell !== null});
    if (shell) {
        const load = () => {
            toggle.active = isOn(shell);
            refresh();
        };
        load();
        toggle.connect('notify::active', () => {
            if (toggle.active !== isOn(shell))
                setOn(shell, toggle.active);
        });
        shell.connect('changed', load);
        window._shell = shell; // keep alive with the window
    }
    group.add(toggle);

    // GNOME says when it has really turned the extension on or off
    const sub = Gio.DBus.session.signal_subscribe('org.gnome.Shell', 'org.gnome.Shell.Extensions',
        'ExtensionStateChanged', '/org/gnome/Shell', null, Gio.DBusSignalFlags.NONE, refresh);
    window.connect('close-request', () => {
        Gio.DBus.session.signal_unsubscribe(sub);
        return false;
    });
    refresh();
    return group;
}

/** On/off elsewhere, where desktop.js runs in the background. */
function onOffDesktop(window, desktop, settings) {
    const group = new Adw.PreferencesGroup();
    const status = new Adw.ActionRow({title_lines: 0, subtitle_lines: 0, use_markup: false});
    const toggle = new Adw.SwitchRow({title: 'Use the gestures'});
    settings.bind('desktop-on', toggle, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(status);
    group.add(toggle);
    const says = {
        on: ['The gestures are on', `On ${desktop.name}. Each page here lists gestures and what they do.`],
        off: ['The gestures are off', 'Turn them on below.'],
        starting: ['Starting…', ''],
        'no access': ['No access to the touchpad', 'Log out and back in. If this stays, use the command below.'],
        'no touchpad': ['No touchpad found', ''],
    };
    const start = () => Gio.Subprocess.new(['gjs', '-m', HERE.get_child('desktop.js').get_path()], Gio.SubprocessFlags.NONE);
    let started = false;
    const ask = () => Gio.DBus.session.call(DESKTOP, DESKTOP_PATH, 'org.freedesktop.DBus.Properties', 'GetAll',
        new GLib.Variant('(s)', [DESKTOP]), null, Gio.DBusCallFlags.NO_AUTO_START, 2000, null, (bus, result) => {
            let running = null;
            try {
                [running] = bus.call_finish(result).recursiveUnpack();
            } catch {
                // not running
            }
            if (running && installed && running.Version !== installed) {      // from before an update
                bus.call_sync(DESKTOP, DESKTOP_PATH, DESKTOP, 'Quit', null, null, 0, 2000, null);
                running = null;
                started = false;
            }
            if (!running && !started) {
                started = true;
                start();
            }
            [status.title, status.subtitle] = says[running?.State ?? 'starting'];
        });
    ask();
    const again = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
        ask();
        return GLib.SOURCE_CONTINUE;
    });
    window.connect('close-request', () => {
        GLib.source_remove(again);
        return false;
    });
    return group;
}

function updates(window, pages) {
    const row = updateRow(window, HERE, 'Htnameh50959/LaptopGestures', 'laptop-gestures', () => pages.leave(() => {
        // The new version's own app
        Gio.Subprocess.new(['sh', '-c', 'sleep 1; exec laptop-gestures'], Gio.SubprocessFlags.NONE);
        window.destroy();
    }));
    if (!row)
        return [];
    const group = new Adw.PreferencesGroup({title: 'Updates'});
    group.add(row);
    return [group];
}

function removal(window) {
    const button = new Gtk.Button({label: 'Uninstall…', halign: Gtk.Align.CENTER,
        css_classes: ['destructive-action', 'pill']});
    button.connect('clicked', () => uninstall(window));
    const group = new Adw.PreferencesGroup();
    group.add(button);
    return group;
}

const app = new Adw.Application({application_id: APP_ID});
app.connect('activate', () => {
    let window = app.active_window;
    if (!window) {
        window = new Adw.PreferencesWindow({application: app, title: 'Laptop Gestures', icon_name: APP_ID});
        const settings = window._settings = gestureSettings();
        askShell(info => {
            // GNOME Shell answers; anything else is a desktop of its own
            const desktop = info ? null : desktopHere();
            // On and off work at once; the pages' own settings wait for "Save changes"
            const pages = new SettingsPages(gestureSettings(), HERE, desktop);
            pages.addTo(window, {
                first: () => [desktop ? onOffDesktop(window, desktop, settings) : onOff(window)],
                last: () => [...updates(window, pages), removal(window)],
            });
        });
    }
    window.present();
});
app.run([programInvocationName, ...ARGV]);
