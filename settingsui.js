// The settings pages, shown by prefs.js (GNOME's Extensions app) and by the package's app.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ACTIONS, GROUPS} from './catalog.js';

const ICONS = ['audio-volume-high-symbolic', 'input-touchpad-symbolic', 'input-touchpad-symbolic', 'input-touchpad-symbolic',
    'input-mouse-symbolic', 'find-location-symbolic', 'preferences-other-symbolic'];
const HINTS = {
    'key:': 'Shortcut, such as <Ctrl><Alt>t',
    'app:': 'App ID, such as org.gnome.Calculator.desktop',
    'cmd:': 'Command',
};
const NAMES = new Map(ACTIONS);

export class SettingsPages {
    // desktop: from desktops.js, when it isn't GNOME
    constructor(settings, dir, desktop = null) {
        this._settings = settings;
        this.dir = dir;
        this._desktop = desktop;
    }

    // first, last: groups the app adds to the General page
    addTo(window, {first = [], last = []} = {}) {
        window._settings = this._settings;
        window.set_default_size(760, 720);
        window.search_enabled = true;
        window.add(this._general(first, last));
        GROUPS.forEach((group, i) => window.add(this._page(group, ICONS[i])));
    }

    _general(first, last) {
        const page = new Adw.PreferencesPage({title: 'General', icon_name: 'preferences-system-symbolic'});
        first.forEach(group => page.add(group));
        const status = new Adw.PreferencesGroup({title: 'Status'});
        const access = new Adw.ActionRow({title: 'Touchpad edges and corners', subtitle: 'Checking…'});
        status.add(access);
        const helper = this.dir.get_child('helper').get_child('touchpad.py').get_path();
        const check = Gio.Subprocess.new(['/usr/bin/python3', '-I', helper, '--check'],
            Gio.SubprocessFlags.STDERR_SILENCE);
        check.wait_async(null, () => {
            const code = check.get_if_exited() ? check.get_exit_status() : -1;
            const setup = `sudo ${GLib.shell_quote(this.dir.get_child('setup-touchpad.sh').get_path())}`;
            access.subtitle = code === 0 ? 'Working' : code === 4 ? 'No touchpad found'
                : 'Need permission to read the touchpad. Run this once in a terminal, then turn the extension off and on.';
            if (code !== 3)
                return;
            const copy = new Gtk.Button({label: 'Copy command', valign: Gtk.Align.CENTER});
            copy.connect('clicked', () => {
                copy.get_clipboard().set(setup);
                copy.label = 'Copied';
            });
            access.add_suffix(copy);
        });
        const shell = this._desktop ? null : shellSettings();
        const rival = 'touchpad-gestures@alpha.com';
        if (shell?.get_strv('enabled-extensions').includes(rival) &&
            !shell.get_strv('disabled-extensions').includes(rival)) {
            status.add(new Adw.ActionRow({title: 'Three- and four-finger gestures',
                subtitle: 'Off, because Custom Touchpad Gestures is on. Turn that extension off to use these.'}));
        }
        if (this._desktop?.fingersTakenBy) {
            status.add(new Adw.ActionRow({title: 'Three- and four-finger swipes and pinches', use_markup: false,
                subtitle: `Left to ${this._desktop.fingersTakenBy}`}));
        }
        page.add(status);

        const tuning = new Adw.PreferencesGroup({title: 'Feel'});
        for (const [key, title, subtitle, lower, upper, step] of [
            ['edge-size', 'Edge width', 'Millimetres for holds; swipes must start in the outer half', 3, 15, 1],
            ['swipe-distance', 'Swipe distance', 'How far three- and four-finger swipes must go', 15, 150, 5],
            ...this._desktop ? [] : [['corner-delay', 'Screen corner delay', 'Milliseconds the pointer must stay in a screen corner', 0, 2000, 50]],
        ]) {
            const row = new Adw.SpinRow({title, subtitle,
                adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 2})});
            this._settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            tuning.add(row);
        }
        page.add(tuning);

        const reset = new Adw.PreferencesGroup();
        const button = new Gtk.Button({label: 'Reset everything', halign: Gtk.Align.CENTER,
            css_classes: ['destructive-action', 'pill']});
        button.connect('clicked', () =>
            ['bindings', 'edge-size', 'swipe-distance', 'corner-delay'].forEach(k => this._settings.reset(k)));
        reset.add(button);
        page.add(reset);
        last.forEach(group => page.add(group));
        return page;
    }

    _page(group, icon_name) {
        const page = new Adw.PreferencesPage({title: group.title, icon_name, description: group.about});
        const sides = group.sides ?? [];
        const placed = new Set(sides.flatMap(([, ids]) => ids));
        const [yours, elsewhere] = [[], []];
        group.rows.filter(r => r.how !== 'native').forEach(r => (this._here(r) ? yours : elsewhere).push(r));
        const theirs = group.rows.filter(r => r.how === 'native');
        for (const [title, rows] of [
            ...sides.map(([side, ids]) => [side, yours.filter(r => ids.includes(r.id))]),
            [group.rest ?? group.title, yours.filter(r => !placed.has(r.id))],
        ]) {
            if (!rows.length)
                continue;
            const section = new Adw.PreferencesGroup({title});
            rows.forEach(row => this._row(row).forEach(r => section.add(r)));
            page.add(section);
        }
        if (elsewhere.length) {
            const section = new Adw.PreferencesGroup({title: `Not on ${this._desktop.name}`,
                description: 'The gestures of this program that this desktop keeps for itself or has no way to do.'});
            elsewhere.forEach(({event}) => section.add(new Adw.ActionRow({title: esc(event)})));
            page.add(section);
        }
        if (theirs.length) {
            const section = new Adw.PreferencesGroup({title: `Already part of ${this._desktop?.name ?? 'GNOME'}`,
                description: 'These work without this extension, so there is nothing to choose.'});
            theirs.forEach(({event, def}) =>
                section.add(new Adw.ActionRow({title: esc(event), subtitle: esc(def)})));
            page.add(section);
        }
        return page;
    }

    /** Can this gesture be had on this desktop at all? */
    _here({id, how}) {
        const d = this._desktop;
        return !d || how !== 'pointer' && !(id === 'G16' && !d.canMoveWindows) &&
            !(how === 'gesture' && id !== 'A10' && d.fingersTakenBy);
    }

    /** An action's name, and what is different about it on this desktop. */
    _named([action, name]) {
        const d = this._desktop;
        const but = !d ? null : !d.supports(action) ? `not on ${d.name}` : d.differs[action];
        return [action, but ? `${name} (${but})` : name];
    }

    _row({id, event, def, note, hint}) {
        const actions = id === 'G16' ? [['off', 'Off'], ['move-window', 'Move the window']] : ACTIONS.map(a => this._named(a));
        const notes = [note, hint && `Suggested: ${NAMES.get(hint)}`].filter(Boolean).join('. ');
        const combo = new Adw.ComboRow({title: esc(event), subtitle: esc(notes),
            model: Gtk.StringList.new(actions.map(([, name]) => name)), enable_search: false});
        const entry = new Adw.EntryRow({show_apply_button: true});
        let busy = false;

        const save = value => {
            const all = this._settings.get_value('bindings').deepUnpack();
            if (value === def)
                delete all[id];
            else
                all[id] = value;
            this._settings.set_value('bindings', new GLib.Variant('a{ss}', all));
        };
        const show = () => {
            const value = this._settings.get_value('bindings').deepUnpack()[id] ?? def;
            const kind = Object.keys(HINTS).find(k => value.startsWith(k));
            busy = true;
            combo.selected = Math.max(0, actions.findIndex(([name]) => name === (kind ?? value)));
            entry.visible = !!kind;
            if (kind) {
                entry.title = esc(HINTS[kind]);
                entry.text = value.slice(kind.length);
            }
            busy = false;
        };
        combo.connect('notify::selected', () => {
            if (busy)
                return;
            const [name] = actions[combo.selected];
            if (!HINTS[name]) {
                save(name);
                return;
            }
            // Wait for the text before saving: an empty shortcut does nothing
            entry.title = esc(HINTS[name]);
            entry.text = def.startsWith(name) ? def.slice(name.length) : '';
            entry.visible = true;
            entry.grab_focus();
        });
        entry.connect('apply', () => {
            const text = entry.text.trim();
            save(text ? actions[combo.selected][0] + text : 'off');
        });
        this._settings.connect('changed::bindings', show);
        show();
        return [combo, entry];
    }
}

// null when GNOME isn't installed (the app also opens on other desktops)
export function shellSettings() {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup('org.gnome.shell', true);
    return schema ? new Gio.Settings({settings_schema: schema}) : null;
}

function esc(text) {
    return GLib.markup_escape_text(text, -1);
}
