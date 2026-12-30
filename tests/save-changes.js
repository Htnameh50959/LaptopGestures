// The settings pages in the hidden shell: nothing counts before "Save changes", everything after.
//   tests/shell-test.sh tests/save-changes.js
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

GLib.setenv('WAYLAND_DISPLAY', 'lg-test', true);
GLib.setenv('GDK_BACKEND', 'wayland', true);
const context = GLib.MainContext.default();
const sleep = ms => {
    let over = false;
    GLib.timeout_add(0, ms, () => {
        over = true;
        return GLib.SOURCE_REMOVE;
    });
    while (!over)
        context.iteration(true);
};
const js = code => {
    let answer = null;
    Gio.DBus.session.call('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell', 'Eval',
        new GLib.Variant('(s)', [code]), null, 0, 8000, null, (bus, result) => {
            try {
                answer = bus.call_finish(result).deepUnpack();
            } catch (e) {
                answer = [false, e.message];
            }
        });
    while (!answer)
        context.iteration(true);
    if (!answer[0])
        throw new Error(answer[1]);
    return answer[1] ? JSON.parse(answer[1]) : undefined;
};
let failed = 0, passed = 0;
const is = (what, got, want) => {
    if (JSON.stringify(got) === JSON.stringify(want)) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
    }
};
const E = "Main.extensionManager.lookup('laptop-gestures@hemanth').stateObj";
for (let i = 0; i < 150; i++) {
    try {
        if (js(`!Main.layoutManager._startingUp && !!${E}?._bindings`))
            break;
    } catch {}
    sleep(100);
}

const {default: Gtk} = await import('gi://Gtk?version=4.0');
const {default: Adw} = await import('gi://Adw?version=1');
const {SettingsPages} = await import('../settingsui.js');
const {ACTIONS} = await import('../catalog.js');
Adw.init();
const here = Gio.File.new_for_path(GLib.get_current_dir());
const source = Gio.SettingsSchemaSource.new_from_directory(
    `${GLib.getenv('XDG_DATA_HOME')}/gnome-shell/extensions/laptop-gestures@hemanth/schemas`,
    Gio.SettingsSchemaSource.get_default(), false);
const fresh = () => new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.laptop-gestures', true)});
const saved = fresh();
const stored = () => saved.get_value('bindings').deepUnpack();
const inShell = () => js(`${E}._bindings`);

const children = w => {
    const all = [];
    for (let c = w.get_first_child(); c; c = c.get_next_sibling())
        all.push(c, ...children(c));
    return all;
};
const open = () => {
    const window = new Adw.PreferencesWindow({title: 'Laptop Gestures'});
    const settings = fresh(), pages = new SettingsPages(settings, here);
    pages.addTo(window);
    window.present();
    sleep(500);
    const button = label => children(window).find(w => w instanceof Gtk.Button && w.label === label && w.get_mapped());
    const pick = (id, action) => {
        const {entry} = pages._entries.get(id);
        const combo = entry.get_prev_sibling();
        combo.selected = ACTIONS.findIndex(([a]) => a === action);
        return entry;
    };
    const chosen = id => ACTIONS[pages._entries.get(id).entry.get_prev_sibling().selected][0];
    const choice = answer => {
        children(window.visible_dialog).find(w => w instanceof Gtk.Button && w.label === answer && w.get_mapped()).emit('clicked');
        sleep(800);
    };
    return {window, pages, button, pick, chosen, choice, settings};
};

const a = open();
is('opening changes nothing', a.settings.has_unapplied, false);
is('no button yet', !!a.button('Save changes'), false);

a.pick('T01', 'lock');
const command = a.pick('T02', 'cmd:');
command.text = 'echo hello';
a.pick('T03', 'key:');                  // picked, not typed yet
a.pick('T04', 'overview');
sleep(500);
is('typed text survives another change', command.text, 'echo hello');
is('and so does a choice without its text', a.chosen('T03'), 'key:');
is('nothing saved yet', [stored(), inShell()], [{}, {}]);
is('the button is there', !!a.button('Save changes'), true);
if (GLib.getenv('SHOT')) {
    a.window.visible_page = a.pages._entries.get('T01').page;
    sleep(500);
    js(`(() => { const w = global.get_window_actors().find(x => x.meta_window.title === 'Laptop Gestures').meta_window; Main.activateWindow(w);
        const f = imports.gi.Gio.File.new_for_path('${GLib.getenv('SHOT')}').replace(null, false, 0, null);
        new imports.gi.Shell.Screenshot().screenshot(false, f, (o, r) => { o.screenshot_finish(r); f.close(null); }); return true; })()`);
    sleep(1500);
}
a.button('Save changes').emit('clicked');
sleep(300);
is('a shortcut without keys isn’t saved', stored(), {});
is('and its page is shown', a.window.visible_page === a.pages._entries.get('T03').page, true);
a.pages._entries.get('T03').entry.text = ' <Ctrl>t ';
a.button('Save changes').emit('clicked');
sleep(500);
const all = {T01: 'lock', T02: 'cmd:echo hello', T03: 'key:<Ctrl>t', T04: 'overview'};
const sorted = o => Object.fromEntries(Object.entries(o).sort());
is('saved', sorted(stored()), all);
is('the running gestures have it', sorted(inShell()), all);
is('the button goes', a.settings.has_unapplied, false);

// A row whose default is a shortcut: off and back
a.pick('T10', 'off');
a.pages.save();
const print10 = a.pick('T10', 'key:');
is('the default text is back', print10.text, 'Print');
a.pages.save();
sleep(300);
is('and saved', stored().T10, undefined);

a.pick('T01', 'off');
a.settings.set_int('swipe-distance', 90);
sleep(500);
a.button('Discard').emit('clicked');
sleep(300);
is('discarded', [a.chosen('T01'), a.settings.get_int('swipe-distance'), stored().T01], ['lock', 40, 'lock']);

// Closing with something unsaved asks
a.pick('T01', 'off');
a.window.close();
sleep(400);
is('it asks', a.window.visible_dialog?.heading, 'Save changes?');
a.choice('Cancel');
is('still open', [a.window.visible, a.chosen('T01')], [true, 'off']);
a.window.close();
sleep(400);
a.choice('Save changes');
is('saved and closed', [a.window.visible, stored().T01, inShell().T01], [false, 'off', 'off']);

const c = open();
c.pick('T01', 'lock');
c.window.close();
sleep(400);
c.choice('Discard');
is('discarded and closed', [c.window.visible, stored().T01], [false, 'off']);

const b = open();
is('opens with what was saved', [b.chosen('T01'), b.chosen('T02'), b.pages._entries.get('T02').entry.text], ['off', 'cmd:', 'echo hello']);
children(b.window).find(w => w instanceof Gtk.Button && w.label === 'Reset everything').emit('clicked');
b.settings.set_int('swipe-distance', 90);
b.pages.save();
sleep(400);
is('reset, and the distance', [stored(), inShell(), js(`${E}._distance`)], [{}, {}, 90]);
b.window.close();
sleep(300);
is('nothing unsaved: closes at once', b.window.visible, false);

print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
