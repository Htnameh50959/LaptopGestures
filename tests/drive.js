// Drives the hidden shell over D-Bus and checks what each gesture did.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const sleep = ms => {
    const loop = new GLib.MainLoop(null, false);
    GLib.timeout_add(0, ms, () => loop.quit());
    loop.run();
};
const js = code => {
    const [ok, out] = Gio.DBus.session.call_sync('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell',
        'Eval', new GLib.Variant('(s)', [code]), null, 0, 8000, null).deepUnpack();
    if (!ok)
        throw new Error(`${out}\n   in: ${code}`);
    return out ? JSON.parse(out) : undefined;
};
const X = "Main.extensionManager.lookup('laptop-gestures@hemanth')";
const E = `${X}.stateObj`;
let failed = 0, passed = 0;
const is = (what, got, want) => {
    if (JSON.stringify(got) === JSON.stringify(want)) {
        passed++;
        return;
    }
    failed++;
    print(`FAIL ${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
};
const until = (what, code, want = true, ms = 4000) => {
    let got;
    for (let t = 0; t < ms; t += 100) {
        got = js(code);
        if (JSON.stringify(got) === JSON.stringify(want))
            break;
        sleep(100);
    }
    is(what, got, want);
};
const only = new RegExp(GLib.getenv('ONLY') ?? '.');
const attempt = (what, fn) => {
    if (!only.test(what))
        return;
    try {
        fn();
    } catch (e) {
        failed++;
        print(`FAIL ${what}: ${e.message}`);
    }
};

for (let i = 0; i < 150; i++) {
    try {
        if (js('!Main.layoutManager._startingUp'))
            break;
    } catch {}
    sleep(100);
}
sleep(500);
until('enabled', `${X}?.state`, 1);
is('no error', js(`${X}?.error || null`), null);
const overview = 'Main.overview.visible && !Main.overview.animationInProgress';
const closed = '!Main.overview.visible';
const away = () => {
    js('Main.overview.hide(); true');
    until('overview closed', closed);
};
away();

// Two apps, with two windows and one window
const app = (id, n) => {
    const file = `${GLib.getenv('BASE')}/${id}.js`;
    GLib.file_set_contents(file, `
        imports.gi.versions.Gtk = '4.0';
        const {Gtk, GLib} = imports.gi;
        GLib.set_prgname('${id}');
        Gtk.init();
        for (let i = 0; i < ${n}; i++)
            new Gtk.Window({title: '${id} ' + i, default_width: 500, default_height: 300}).present();
        new GLib.MainLoop(null, false).run();`);
    const l = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDERR_SILENCE});
    l.setenv('WAYLAND_DISPLAY', 'lg-test', true);
    l.setenv('GDK_BACKEND', 'wayland', true);
    return l.spawnv(['gjs', file]);
};
const open = "global.get_window_actors().map(a => a.meta_window).filter(w => !w.minimized && w.get_wm_class()?.startsWith('org.test')).length";
const apps = [app('org.test.One', 2)];
until('first app', open, 2, 8000);
apps.push(app('org.test.Two', 1));
until('second app', open, 3, 8000);
sleep(500);
js(`global.focusOn = c => Main.activateWindow(global.get_window_actors().map(a => a.meta_window).find(w => w.get_wm_class() === c)); true`);
const focused = 'global.display.focus_window?.get_wm_class() ?? null';
const ws = 'global.workspace_manager.get_active_workspace_index()';
const B = 0, U = 1, END = 2, CANCEL = 3;
const phases = js("(() => { const p = imports.gi.Clutter.TouchpadGesturePhase; return [p.BEGIN, p.UPDATE, p.END, p.CANCEL]; })()");
is('gesture phases', phases, [B, U, END, CANCEL]);
// Stand-ins for GNOME's events, through the same handler as the real ones
js(`global.touch = (kind, n, phase, time, dx = 0, dy = 0, scale = 1) => ${E}._onTouchpad({
    type: () => imports.gi.Clutter.EventType['TOUCHPAD_' + kind], get_touchpad_gesture_finger_count: () => n,
    get_gesture_phase: () => phase, get_time: () => time, get_gesture_motion_delta: () => [dx, dy],
    get_gesture_motion_delta_unaccelerated: () => [dx, dy], get_gesture_pinch_scale: () => scale}); true`);
const swipe = (n, dx, dy, parts = 5) => js(`(() => { global.touch('SWIPE', ${n}, ${B}, 1000);
    for (let i = 0; i < ${parts}; i++) global.touch('SWIPE', ${n}, ${U}, 1000 + i * 20, ${dx / parts}, ${dy / parts});
    global.touch('SWIPE', ${n}, ${END}, 1200); return true; })()`);
const helper = (id, detail = null) => js(`${E}.onHelper(${JSON.stringify(id)}, ${JSON.stringify(detail)}); true`);
const run = (a, d = null) => js(`${E}._actions.run(${JSON.stringify(a)}, ${JSON.stringify(d)}); true`);
const settings = `${E}._settings`;
const bind = o => js(`${settings}.set_value('bindings', new imports.gi.GLib.Variant('a{ss}', ${JSON.stringify(o)})); true`);

attempt('pointer stays during a slide', () => {
    js(`global.mouse = global.backend.get_default_seat?.().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE) ??
        imports.gi.Clutter.get_default_backend().get_default_seat().create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE); true`);
    const at = () => js('global.get_pointer().slice(0, 2)');
    const jump = (x, y) => {
        js(`global.mouse.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), ${x}, ${y}); true`);
        sleep(150);
    };
    const move = (dx, dy) => {
        js(`for (let i = 0; i < 20; i++) global.mouse.notify_relative_motion(imports.gi.GLib.get_monotonic_time(), ${dx / 20}, ${dy / 20}); true`);
        sleep(150);
    };
    for (const [x, y] of [[700, 500], [0, 0], [1919, 1079], [900, 0], [901, 0], [900.6, 0.4], [0, 600]]) {
        jump(x, y);
        const from = at();
        helper('still');
        sleep(30);
        for (const [dx, dy] of [[300, 0], [-300, 0], [0, 300], [0, -300], [260, 240], [-260, -240], [260, -240], [-260, 240], [-260, -3], [260, -3], [-260, 3]]) {
            move(dx, dy);
            const [nx, ny] = at();
            is(`held at ${x},${y} against ${dx},${dy}`, Math.abs(nx - from[0]) <= 4 && Math.abs(ny - from[1]) <= 4 || [from, nx, ny], true);
        }
        helper('moving');
        jump(700, 500);
        move(100, 60);
        const [nx, ny] = at();
        is(`free again after ${x},${y}`, nx > 720 && ny > 510, true);
    }
    helper('still');
    js(`${E}._stopHelper(); true`);
    is('let go when the helper stops', js(`${E}._walls === null && !${E}._timers.walls`), true);
    js(`${E}._startHelper(); true`);
    is('edges with a slide', js(`${E}._still`), 'top,left,right,bottom');
});

attempt('three and four fingers', () => {
    swipe(3, 0, -100);
    until('G12 opens the overview', overview);
    swipe(3, 0, -100);
    until('up again shows all apps', 'Main.overview.dash.showAppsButton.checked');
    swipe(3, 0, 100);
    until('down closes it', closed);
    js("global.focusOn('org.test.One'); true");
    until('focus one', focused, 'org.test.One');
    swipe(3, 0, 100);
    until('G13 opens', overview);
    const shown = 'Main.overview._overview.controls._workspacesDisplay._workspacesViews[0]._workspaces[0]._windows.length';
    until("G13 shows only this app's windows", shown, 2);
    away();
    js('Main.overview.show(); true');
    until('overview shows all windows again', shown, 3);
    away();
    swipe(4, 60, 0);
    until('G22', ws, 1);
    swipe(4, 380, 0, 20);
    sleep(300);
    is('a normal swipe is one workspace', js(ws), 2);
    swipe(4, -380, 0, 20);
    until('and one back', ws, 1);
    swipe(4, 700, 0, 20);
    until('G22 keeps going', ws, 3);
    swipe(4, -60, 0);
    until('G21', ws, 2);
    js('global.workspace_manager.get_workspace_by_index(0).activate(0); true');
    until('back on 1', ws, 0);
    until('animation over', 'Main.wm._workspaceAnimation._swipeTracker.enabled');
    is('GNOME follows the fingers, left = previous', js(`${E}._tuneTrackers() &&
        Main.wm._workspaceAnimation._swipeTracker._touchpadGesture.enabled &&
        !Main.wm._workspaceAnimation._swipeTracker._touchpadGesture._touchpadSettings.get_boolean('natural-scroll')`), true);
    const pinch = s => js(`global.touch('PINCH', 4, ${B}, 0); global.touch('PINCH', 4, ${U}, 0, 0, 0, ${s}); global.touch('PINCH', 4, ${END}, 0); true`);
    is('two fingers are left to apps', js(`global.touch('PINCH', 2, ${B}, 0)`), false);
    pinch(0.5);
    until('G17', 'Main.overview.dash.showAppsButton.checked');
    away();
    pinch(1.8);
    until('G18', open, 0);
    pinch(1.8);
    until('G18 again brings them back', open, 3);
    js(`(() => { const e = ${E}; e.onPinch(${B}, 4, 1); e.onPinch(${U}, 4, 0.5); e.onHelper('five'); e.onPinch(${END}, 4, 1); return true; })()`);
    sleep(400);
    is('five fingers are not four', js(closed), true);
});

attempt('window drag and hold', () => {
    js("global.focusOn('org.test.Two'); true");
    until('focus two', focused, 'org.test.Two');
    sleep(300);
    const at = '(() => { const r = global.display.focus_window.get_frame_rect(); return [r.x, r.y]; })()';
    const [x, y] = js(at);
    js(`(() => { const e = ${E}; global.touch('HOLD', 3, ${B}, 500); global.touch('HOLD', 3, ${CANCEL}, 1000); return true; })()`);
    swipe(3, 60, 40);
    until('G16 moves the window', at, [x + 60, y + 40]);
    is('drag is over', js(`${E}._dragged`), null);
    js(`${E}.lastFired = null; global.touch('HOLD', 3, ${B}, 0); global.touch('HOLD', 3, ${END}, 300); true`);
    is('short hold does nothing', js(`${E}.lastFired`), null);
    bind({A10: 'overview'});
    js(`global.touch('HOLD', 3, ${B}, 0); global.touch('HOLD', 3, ${END}, 800); true`);
    until('A10', overview);
    away();
    bind({});
});

attempt('touchpad helper', () => {
    is('real helper gave up quietly', js(`${E}._helper === null || ${E}._helper !== undefined`), true);
    GLib.file_set_contents(`${GLib.getenv('BASE')}/fake.py`,
        'import sys\nprint(\'{"id": "ready"}\\n{"id": "E07", "detail": "bottom"}\', flush=True)\nsys.stdin.read()\n');
    js(`${E}._stopHelper(); ${E}._helperPath = '${GLib.getenv('BASE')}/fake.py'; ${E}._startHelper(); true`);
    until('E07 through a real process', 'Main.overview.dash.showAppsButton.checked && Main.overview.visible');
    helper('E01', 'left');
    until('E01 closes the overview', closed);
    helper('E05', 'top');
    until('E05', 'Main.panel.statusArea.dateMenu.menu.isOpen');
    helper('E05', 'top');
    until('E05 again', '!Main.panel.statusArea.dateMenu.menu.isOpen');
    helper('A09');
    until('A09', 'Main.panel.statusArea.quickSettings.menu.isOpen');
    js('Main.panel.statusArea.quickSettings.menu.close(); true');
    helper('E09', 'left');
    until('E09 opens the panel', `!!${E}._actions._panel._shade`);
    sleep(400);
    is('panel is on the screen', js(`(() => { const p = ${E}._actions._panel._shade.get_first_child(); const [x, y] = p.get_transformed_position();
        return x >= 0 && y >= 0 && x + p.width <= 1920 && y + p.height <= 1080 && p.height > 200; })()`), true);
    helper('E09', 'left');
    until('and closes it', `!${E}._actions._panel._shade && Main.modalCount === 0`);
    bind({E14: 'panel'});
    helper('E14', 'right');
    is('E14 from the right', js(`${E}._actions._panel._shade.get_first_child().x > 1000`), true);
    helper('E14', 'right');
    js("global.focusOn('org.test.One'); true");
    until('focus one', focused, 'org.test.One');
    helper('E15', 'left');
    until('E15', focused, 'org.test.Two');
    helper('A12');
    until('A12', open, 0);
    run('show-desktop');
    js("global.get_window_actors().forEach(a => a.meta_window.unminimize()); true");
    until('windows back', open, 3);
    bind({E13: 'overview', E01: 'workspace-next'});
    helper('E01');
    sleep(100);
    helper('E01');
    until('E13', overview);
    is('E13 is not two single swipes', js(ws), 0);
    away();
    helper('E01');
    until('a single one still works', ws, 1);
    run('workspace-prev');
    until('workspace-prev', ws, 0);
    bind({});
});

attempt('keys', () => {
    // A key the shell itself listens for shows that shortcuts really arrive
    run('key:<Super>a');
    until('shortcut', 'Main.overview.dash.showAppsButton.checked && Main.overview.visible');
    away();
    run('key:nonsense');
    run('does-not-exist');
    js("global.focusOn('org.test.One'); true");
    run('back');
    run('forward');
    // On the empty desktop, where it opens the background menu
    js(`(() => { const C = imports.gi.Clutter; global.mouse = C.get_default_backend().get_default_seat().create_virtual_device(C.InputDeviceType.POINTER_DEVICE);
        global.mouse.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), 960, 1050); return true; })()`);
    js("global.get_window_actors().forEach(a => a.meta_window.minimize()); true");
    until('desktop is empty', open, 0);
    sleep(400);
    run('right-click');
    until('right-click opens a menu', 'Main.modalCount', 1);
    run('key:Escape');
    until('Escape closes it', 'Main.modalCount', 0);
    js("global.get_window_actors().forEach(a => a.meta_window.unminimize()); true");
    until('windows are back', open, 3);
    is('no key is stuck', js('global.get_pointer()[2] & 0xff'), 0);
});

attempt('media keys', () => {
    // Listen for the keys the way GNOME's own settings service does
    // From GNOME 49 the shell answers the brightness keys itself, so stand in for that
    js(`global.heard = []; global.keys = {}; if (Main.brightnessManager) for (const [name, k] of [['up', 'MonBrightnessUp'], ['down', 'MonBrightnessDown']])
            Main.wm.setCustomKeybindingHandler('screen-brightness-' + name, -1, () => global.heard.push(k));
        for (const k of ['AudioRaiseVolume', 'AudioLowerVolume', ...Main.brightnessManager ? [] : ['MonBrightnessUp', 'MonBrightnessDown'],
        'KbdBrightnessUp', 'KbdBrightnessDown', 'AudioNext', 'AudioPrev', 'AudioPlay']) {
            const id = global.display.grab_accelerator('XF86' + k, 0);
            Main.wm.allowKeybinding(imports.gi.Meta.external_binding_name_for_action(id), -1);
            global.keys[id] = k; }
        global.display.connect('accelerator-activated', (_d, id) => global.heard.push(global.keys[id])); true`);
    for (let i = 1; i <= 11; i++)
        helper(`S${String(i).padStart(2, '0')}`), sleep(100);    // media asks the players first
    until('every slide and tap sends its key', 'global.heard', ['AudioRaiseVolume', 'AudioLowerVolume', 'MonBrightnessUp',
        'MonBrightnessDown', 'KbdBrightnessUp', 'KbdBrightnessDown', 'AudioNext', 'AudioPrev', 'AudioPrev', 'AudioPlay', 'AudioNext']);
});

attempt('media without another track', () => {
    const state = {
        sought: [], did: [], PlaybackStatus: 'Playing', CanSeek: true, CanGoNext: false, CanGoPrevious: false,
        Seek(by) {
            this.sought.push(Number(by) / 1e6);
        },
        Play() {
            this.did.push('Play');
            this.PlaybackStatus = 'Playing';
        },
        Pause() {
            this.did.push('Pause');
            this.PlaybackStatus = 'Paused';
        },
    };
    const player = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.mpris.MediaPlayer2.Player">
        <method name="Seek"><arg type="x" direction="in"/></method><method name="Play"/><method name="Pause"/>
        <property name="PlaybackStatus" type="s" access="read"/><property name="CanSeek" type="b" access="read"/>
        <property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/>
        </interface></node>`, state);
    player.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
    const name = Gio.bus_own_name_on_connection(Gio.DBus.session, 'org.mpris.MediaPlayer2.test', 0, null, null);
    sleep(300);
    js(`global.pressed = []; ${E}._actions._press = k => global.pressed.push(k.length); true`);
    helper('S07');
    sleep(500);
    helper('S08');
    sleep(500);
    is('a single video jumps instead', state.sought, [10, -10]);
    is('and no key is sent', js('global.pressed'), []);
    state.CanGoNext = true;
    helper('S07');
    until('a player with a next track gets the key', 'global.pressed', [1]);
    is('and does not jump', state.sought.length, 2);
    // A tap also clicks the video, which pauses or plays it by itself
    state.CanGoNext = false;
    const tap = (id, click) => {
        state.did = [];
        helper(id);
        sleep(200);
        if (click)
            state.PlaybackStatus = state.PlaybackStatus === 'Playing' ? 'Paused' : 'Playing';
        sleep(700);
        return [state.PlaybackStatus, state.did];
    };
    is('play or pause when the click did it', tap('S10', true), ['Paused', []]);
    is('and when it did not', tap('S10', false), ['Playing', ['Play']]);
    is('forward keeps playing', tap('S11', true), ['Playing', ['Play']]);
    is('and jumped', state.sought.at(-1), 10);
    js(`delete ${E}._actions._press; true`);
    Gio.bus_unown_name(name);
    player.unexport();
});

attempt('pointer', () => {
    js(`global.ran = []; ${E}._actions.run = a => global.ran.push(a); true`);
    js(`(() => { const s = imports.gi.Clutter.get_default_backend().get_default_seat();
        global.mouse = s.create_virtual_device(imports.gi.Clutter.InputDeviceType.POINTER_DEVICE);
        global.go = (x, y) => global.mouse.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), x, y); return true; })()`);
    const go = (x, y) => js(`global.go(${x}, ${y}); true`);
    const ran = "global.ran.filter(a => a !== 'off')";
    const reset = () => js('global.ran = []; true');
    const corners = [['T01', 'top-left', 'overview'], ['T02', 'top-right', 'quick-note'],
        ['T03', 'bottom-left', 'screensaver'], ['T04', 'bottom-right', 'show-desktop']];
    // Settings from when corners were the screen's must not switch these off
    bind({C01: 'off', C02: 'off', C03: 'off', C04: 'off'});
    for (const [id, where, want] of corners) {
        reset();
        helper(id, where);
        is(`touchpad corner ${where}`, js(ran), [want]);
    }
    js(`(() => { const C = imports.gi.Clutter; global.keyboard = C.get_default_backend().get_default_seat()
        .create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE);
        global.hold = (key, down) => global.keyboard.notify_keyval(imports.gi.GLib.get_monotonic_time(), key,
            down ? C.KeyState.PRESSED : C.KeyState.RELEASED); return true; })()`);
    for (const [key, mask, want] of [[0xffe3, 4, 'app-windows'], [0xffe1, 1, 'app:org.gnome.Nautilus.desktop'], [0xffe9, 8, 'key:Print']]) {
        reset();
        js(`global.hold(${key}, true); true`);
        until('key is down', `global.get_pointer()[2] & ${mask}`, mask);
        helper('T01', 'top-left');
        js(`global.hold(${key}, false); true`);
        until('key is up', `global.get_pointer()[2] & ${mask}`, 0);
        is(`touchpad corner with key ${key}`, js(ran), [want]);
    }
    bind({});
    for (const [x, y] of [[0, 0], [1919, 0], [0, 1079], [1919, 1079]]) {
        go(900, 500);
        sleep(150);
        reset();
        js(`${E}.lastFired = null; true`);
        go(x, y);
        sleep(600);
        is(`screen corner ${x},${y} is noticed`, js(`${E}.lastFired`), 'M03');
        is(`screen corner ${x},${y} does nothing`, js(ran), []);
    }
    go(900, 500);
    sleep(150);
    js('global.ran = []; true');
    for (let i = 0; i < 7; i++) {
        go(i % 2 ? 900 : 500, 500);
        sleep(60);
    }
    is('M09', js("global.ran.filter(a => a !== 'off')"), ['locate-pointer']);
    is('GNOME hot corner stands aside', js('Main.layoutManager.hotCorners.length'), 0);
    js(`delete ${E}._actions.run; true`);
});

attempt('the other actions', () => {
    run('locate-pointer');
    run('zoom', 'in');
    until('zoom', `new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).get_boolean('screen-magnifier-enabled')`);
    run('zoom', 'out');
    until('zoom back', `new imports.gi.Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).get_boolean('screen-magnifier-enabled')`, false);
    run('dock');
    until('dock, without Dash to Dock', overview);
    away();
    run(`cmd:touch "${GLib.getenv('BASE')}/ran it"`);
    sleep(500);
    is('command', GLib.file_test(`${GLib.getenv('BASE')}/ran it`, GLib.FileTest.EXISTS), true);
    run('app:not.there.desktop');
    // The word goes to a card, and nowhere else until it's clicked
    js(`imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.PRIMARY, 'serendipity'); true`);
    run('lookup');
    until('lookup', "Main.messageTray.getSources().some(s => s.title === 'Look up' && s.notifications[0]?.title === 'serendipity')");
    // Stand-ins: the real ones reach the login session of this computer
    js(`global.shield = []; global.realShield = Main.screenShield; Main.screenShield?.constructor;
        ${E}._actions._power = m => global.shield.push(m); true`);
    run('display-sleep');
    until('display off', 'global.shield', [3]);
    js('global.go(300, 300); true');
    until('any movement wakes it', 'global.shield', [3, 0]);
});

if (GLib.getenv('YOURS')) attempt('with your extensions', () => {
    is('extensions with errors', js(`Main.extensionManager.getUuids().filter(u => Main.extensionManager.lookup(u).state === 3)`), []);
    const dock = "Main.layoutManager.uiGroup.get_children().filter(c => c.showDock)";
    is('there is a dock', js(`${dock}.length > 0`), true);
    print('dock hides by itself: ' + js(`${dock}[0]._autohideIsEnabled || ${dock}[0]._intellihideIsEnabled`));
    js(`${dock}[0].hideDock(); true`);
    sleep(700);
    print('dock state when hidden: ' + js(`${dock}[0].dockState`));
    helper('E12', 'bottom');
    sleep(700);
    print('dock state after E12: ' + js(`${dock}[0].dockState`));
    is('E12 uses it, not the overview', js(closed), true);
    sleep(3000);
    js("global.focusOn('org.test.One'); true");
    until('focus', focused, 'org.test.One');
    swipe(3, 0, 100);
    until('G13 opens', overview);
    until("G13 shows only this app's windows", 'Main.overview._overview.controls._workspacesDisplay._workspacesViews[0]._workspaces[0]._windows.length', 2);
    away();
    run('locate-pointer');
    helper('E05', 'top');
    until('E05', 'Main.panel.statusArea.dateMenu.menu.isOpen');
    helper('E05', 'top');
});

attempt('settings and restarts', () => {
    js(`delete ${E}._helperPath; true`);
    const state = '[Main.layoutManager.hotCorners.length, Main.wm._workspaceAnimation._swipeTracker._touchpadGesture.enabled, Main.overview._swipeTracker._touchpadGesture.enabled]';
    for (let i = 0; i < 3; i++) {
        js("Main.extensionManager.disableExtension('laptop-gestures@hemanth')");
        until('disabled', `${X}.state === 1`, false);
        until('GNOME is back to normal', state, [1, true, true]);
        js("Main.extensionManager.enableExtension('laptop-gestures@hemanth')");
        until('enabled again', `${X}.state`, 1);
    }
    js(`${E}._rival = true; true`);
    is('leaves gestures to the other extension', js(`${E}._onTouchpad({}) === false`), true);
    js(`${E}._checkRival(); true`);
});

attempt('gestures from the phone', () => {
    const call = (method, args = null) => Gio.DBus.session.call_sync('org.gnome.Shell',
        '/org/gnome/Shell/Extensions/LaptopGestures', 'org.gnome.Shell.Extensions.LaptopGestures',
        method, args, null, 0, 4000, null).deepUnpack();
    const phone = (id, detail = '') => call('Gesture', new GLib.Variant('(ss)', [id, detail]))[0];
    const drag = (phase, dx = 0, dy = 0) => call('DragWindow', new GLib.Variant('(sdd)', [phase, dx, dy]));
    bind({});
    away();
    const [active] = call('Active');
    is('active has what is on', ['S01', 'E01', 'T05', 'G12', 'G16', 'A12', 'steps'].filter(i => !active.includes(i)), []);
    is('and not what is off or not ours', ['E02', 'P07', 'G01', 'M09'].filter(i => active.includes(i)), []);
    is('G12 says what it did', phone('G12'), 'overview');
    until('G12 from the phone', overview);
    phone('G12');
    until('up again shows all apps', 'Main.overview.dash.showAppsButton.checked');
    phone('G13');
    until('down closes it', closed);
    phone('E05', 'top');
    until('E05 from the phone', 'Main.panel.statusArea.dateMenu.menu.isOpen');
    phone('E05', 'top');
    until('E05 again', '!Main.panel.statusArea.dateMenu.menu.isOpen');
    js(`${E}.lastFired = null; true`);
    is('off does nothing', phone('E02'), '');
    is('nor do unknown ones', phone('cmd:true'), '');
    is('nothing ran', js(`${E}.lastFired`), null);
    bind({T05: 'overview'});
    phone('T05', 'top-left');
    until('T05 needs no Ctrl on the laptop', overview);
    away();
    bind({E13: 'overview'});
    phone('E01', 'left');
    phone('E01', 'left');
    until('E13 from the phone', overview);
    away();
    bind({});
    js("global.focusOn('org.test.Two'); true");
    until('focus two', focused, 'org.test.Two');
    sleep(300);
    const at = '(() => { const r = global.display.focus_window.get_frame_rect(); return [r.x, r.y]; })()';
    const [x, y] = js(at);
    drag('begin');
    drag('move', 25, 10);
    drag('move', 25, 10);
    until('the phone moves a window', at, [x + 50, y + 20]);
    drag('end');
    drag('move', 25, 10);
    is('and lets go', js(at), [x + 50, y + 20]);
});

attempt('settings window', () => {
    if (GLib.getenv('SHOT')) {
        js(`${E}._actions.run('panel', 'right'); true`);
        sleep(600);
        js(`(() => { const f = imports.gi.Gio.File.new_for_path('${GLib.getenv('SHOT')}.panel.png').replace(null, false, 0, null);
            new imports.gi.Shell.Screenshot().screenshot(false, f, (o, r) => { o.screenshot_finish(r); f.close(null); }); return true; })()`);
        sleep(1000);
        js(`${E}._actions.run('panel'); true`);
    }
    const l = new Gio.SubprocessLauncher({flags: 0});
    l.setenv('WAYLAND_DISPLAY', 'lg-test', true);
    l.setenv('GDK_BACKEND', 'wayland', true);
    const service = l.spawnv(['gjs', '-m', '/usr/share/gnome-shell/org.gnome.Shell.Extensions']);
    sleep(1500);
    js("Main.extensionManager.openExtensionPrefs('laptop-gestures@hemanth', '', {}); true");
    const win = "global.get_window_actors().map(a => a.meta_window.title).filter(t => t === 'Laptop Gestures').length";
    until('opens', win, 1, 8000);
    sleep(800);
    const out = GLib.getenv('SHOT');
    if (out)
        js(`(() => { const w = global.get_window_actors().find(a => a.meta_window.title === 'Laptop Gestures').meta_window;
            const f = imports.gi.Gio.File.new_for_path('${out}').replace(null, false, 0, null);
            new imports.gi.Shell.Screenshot().screenshot(false, f, (o, r) => { o.screenshot_finish(r); f.close(null); }); return true; })()`);
    sleep(out ? 1200 : 0);
    service.force_exit();
});

apps.forEach(a => a.force_exit());
print(`${passed} passed, ${failed} failed`);
System.exit(failed ? 1 : 0);
