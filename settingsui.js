// The settings pages, shown by prefs.js (GNOME's Extensions app) and by the package's app.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {ACTIONS, GROUPS, actionFor} from './catalog.js';

const ICONS = ['audio-volume-high-symbolic', 'input-touchpad-symbolic', 'input-touchpad-symbolic', 'input-touchpad-symbolic',
    'input-mouse-symbolic', 'find-location-symbolic', 'preferences-other-symbolic'];
const HINTS = {
    'key:': 'Shortcut, such as <Ctrl><Alt>t',
    'app:': 'App ID, such as org.gnome.Calculator.desktop',
    'cmd:': 'Command',
};
const NEEDS = {'key:': 'shortcut', 'app:': 'app', 'cmd:': 'command'};
const NAMES = new Map(ACTIONS);

export class SettingsPages {
    // settings: only for these pages. What is changed here waits in it until save().
    // desktop: from desktops.js, when it isn't GNOME
    constructor(settings, dir, desktop = null) {
        settings.delay();
        this._settings = settings;
        this._entries = new Map();      // event ID → its page and line of text
        this._numbers = [];
        this.dir = dir;
        this._desktop = desktop;
    }

    // first, last: functions for the groups the app adds to the General page. They're called once
    // closing the window can be refused: what they do when it closes must come after that.
    addTo(window, {first = () => [], last = () => []} = {}) {
        window._pages = this;           // keep alive with the window
        this._window = window;
        window.connect('close-request', () => {
            this._numbers.forEach(row => row.update());         // one that's still being typed
            if (!this._settings.has_unapplied)
                return false;
            this.leave(() => window.close());
            return true;
        });
        window.set_default_size(760, 720);
        window.search_enabled = true;
        window.add(this._general(first(), last()));
        GROUPS.forEach((group, i) => window.add(this._page(group, ICONS[i])));
        this._addSaveBar();
    }

    /** "Save changes", at the bottom of every page while something is changed. */
    _addSaveBar() {
        const bar = new Gtk.CenterBox({css_classes: ['toolbar'],
            start_widget: new Gtk.Label({label: 'You have unsaved changes', margin_start: 6})});
        const buttons = new Gtk.Box({spacing: 6});
        const discard = new Gtk.Button({label: 'Discard'});
        discard.connect('clicked', () => this.discard());
        const save = new Gtk.Button({label: 'Save changes', css_classes: ['suggested-action']});
        save.connect('clicked', () => this.save());
        buttons.append(discard);
        buttons.append(save);
        bar.end_widget = buttons;
        const content = this._window.content;
        this._window.content = null;
        const view = new Adw.ToolbarView({content, bottom_bar_style: Adw.ToolbarStyle.RAISED});
        view.add_bottom_bar(bar);
        this._settings.bind_property('has-unapplied', view, 'reveal-bottom-bars', GObject.BindingFlags.SYNC_CREATE);
        this._window.content = view;
    }

    /** Gives the changes to the gestures. False when something still has to be typed. */
    save() {
        this._numbers.forEach(row => row.update());
        const all = this._settings.get_value('bindings').deepUnpack();
        for (const [id, value] of Object.entries(all)) {
            const kind = Object.keys(HINTS).find(k => value.startsWith(k));
            if (!kind)
                continue;
            const text = value.slice(kind.length).trim();
            const row = this._entries.get(id);
            if (!text && row) {
                this._window.search_enabled = false;        // ends a search, which would hide the page
                this._window.search_enabled = true;
                this._window.visible_page = row.page;
                row.entry.grab_focus();
                this._toast(`Not saved: “${row.event}” still needs its ${NEEDS[kind]}`);
                return false;
            }
            this._put(all, id, kind + text);
        }
        this._settings.set_value('bindings', new GLib.Variant('a{ss}', all));
        this._settings.apply();
        Gio.Settings.sync();            // written before the window can close
        this._toast('Changes saved');
        return true;
    }

    discard() {
        this._settings.revert();
    }

    /** Runs then() once nothing is unsaved, or the user doesn't want it saved. */
    leave(then) {
        if (!this._settings.has_unapplied) {
            then();
            return;
        }
        if (this._asking)
            return;
        this._asking = true;
        const ask = new Adw.AlertDialog({heading: 'Save changes?',
            body: 'Changes you don’t save are lost.'});
        ask.add_response('cancel', 'Cancel');
        ask.add_response('discard', 'Discard');
        ask.add_response('save', 'Save changes');
        ask.set_response_appearance('discard', Adw.ResponseAppearance.DESTRUCTIVE);
        ask.set_response_appearance('save', Adw.ResponseAppearance.SUGGESTED);
        ask.set_default_response('save');
        let answer = 'cancel';
        ask.connect('response', (_d, response) => (answer = response));
        // Once the question is gone: until then the window can't be closed
        ask.connect('closed', () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._asking = false;
            if (answer === 'discard')
                this.discard();
            if (answer === 'discard' || answer === 'save' && this.save())
                then();
            return GLib.SOURCE_REMOVE;
        }));
        ask.present(this._window);
    }

    _toast(title) {
        this._shown?.dismiss();
        this._shown = new Adw.Toast({title, use_markup: false, timeout: 4});
        this._shown.connect('dismissed', toast => {
            if (this._shown === toast)
                this._shown = null;
        });
        this._window.add_toast(this._shown);
    }

    /** Only what differs from the default is kept. */
    _put(all, id, value) {
        if (value === actionFor(id))
            delete all[id];
        else
            all[id] = value;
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
            this._numbers.push(row);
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
            rows.forEach(row => this._row(row, page).forEach(r => section.add(r)));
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

    _row({id, event, def, note, hint}, page) {
        const actions = id === 'G16' ? [['off', 'Off'], ['move-window', 'Move the window']] : ACTIONS.map(a => this._named(a));
        const notes = [note, hint && `Suggested: ${NAMES.get(hint)}`].filter(Boolean).join('. ');
        const combo = new Adw.ComboRow({title: esc(event), subtitle: esc(notes),
            model: Gtk.StringList.new(actions.map(([, name]) => name)), enable_search: false});
        const entry = new Adw.EntryRow();
        this._entries.set(id, {page, entry, event});
        let busy = false;

        const change = value => {
            const all = this._settings.get_value('bindings').deepUnpack();
            this._put(all, id, value);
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
                const text = value.slice(kind.length);
                if (entry.text !== text)            // or the cursor would jump while typing
                    entry.text = text;
            }
            busy = false;
        };
        combo.connect('notify::selected', () => {
            if (busy)
                return;
            const [name] = actions[combo.selected];
            change(HINTS[name] && def.startsWith(name) ? def : name);
            if (HINTS[name])
                entry.grab_focus();
        });
        entry.connect('changed', () => {
            if (!busy)
                change(actions[combo.selected][0] + entry.text);
        });
        entry.connect('entry-activated', () => this.save());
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
