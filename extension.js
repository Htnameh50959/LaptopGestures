import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ROWS, actionFor} from './catalog.js';
import {Actions} from './actions.js';
import {PhoneGestures} from './phone.js';
import {BOTTOM_TAPS, FINGER_NAMES, FROM_EDGE, TOUCHPAD_CORNERS,
    Shake, Swipe, WORKSPACE_STRIDE, atEdge, cornerAt, cornerId} from './recognise.js';

// Takes every three- and four-finger gesture for itself, so only one of us can have them
const RIVAL = 'touchpad-gestures@alpha.com';
const ACTIVE = 1;
const SLIDES = {top: ['S05', 'S06'], left: ['S03', 'S04'], right: ['S01', 'S02'], bottom: ['S07', 'S08']};

const {BEGIN, UPDATE, END, CANCEL} = Clutter.TouchpadGesturePhase;

export default class LaptopGestures extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._actions = new Actions();
        this._timers = {};
        this._hold = null;
        this._swipe = null;
        this._pinch = null;
        this._trackers = new Map();

        this._loadSettings();
        this._settings.connectObject('changed', (_s, key) => {
            this._loadSettings();
            if (key === 'edge-size' || this._stillEdges() !== this._still)
                this._restartHelper();
        }, this);

        Main.extensionManager.connectObject('extension-state-changed', (_m, extension) => {
            if (extension.uuid === RIVAL)
                this._checkRival();
        }, this);
        this._checkRival();

        global.stage.connectObject('captured-event::touchpad',
            (_actor, event) => this._onTouchpad(event), this);

        // Corners belong to the touchpad here, so GNOME's own top-left screen corner is off too
        this._injections = new InjectionManager();
        this._injections.overrideMethod(Main.layoutManager.constructor.prototype, '_updateHotCorners',
            () => function () {
                this._destroyHotCorners();
                this.emit('hot-corners-changed');
            });
        Main.layoutManager._updateHotCorners();

        this._shake = new Shake();
        this._corner = null;
        this._onEdge = false;
        this._watch = getPointerWatcher().addWatch(20, (x, y) => this._onPointer(x, y));
        const idle = global.backend.get_core_idle_monitor();
        this._idleWatch = idle.add_idle_watch(5 * 60 * 1000, () => this._fire('M07'));

        this._failures = 0;
        this._startHelper();
        this._phone = new PhoneGestures(this);
    }

    disable() {
        this._phone.destroy();
        this._phone = null;
        this._stopHelper();
        this._dropWindow();
        this._watch.remove();
        global.backend.get_core_idle_monitor().remove_watch(this._idleWatch);
        global.stage.disconnectObject(this);
        Main.extensionManager.disconnectObject(this);
        this._settings.disconnectObject(this);
        for (const name of Object.keys(this._timers))
            this._stopTimer(name);
        this._injections.clear();
        Main.layoutManager._updateHotCorners();
        this._restoreTrackers();
        this._actions.destroy();
        this._settings = this._actions = this._injections = this._watch = null;
        this._shake = this._hold = this._pinch = null;
    }

    _loadSettings() {
        this._bindings = this._settings.get_value('bindings').deepUnpack();
        this._distance = this._settings.get_int('swipe-distance');
        this._cornerDelay = this._settings.get_int('corner-delay');
    }

    _action(id) {
        return actionFor(id, this._bindings);
    }

    _fire(id, detail = null) {
        this.lastFired = id;
        this._actions.run(this._action(id), detail);
    }

    _timer(name, ms, fn) {
        this._stopTimer(name);
        this._timers[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            delete this._timers[name];
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopTimer(name) {
        if (this._timers[name])
            GLib.source_remove(this._timers[name]);
        delete this._timers[name];
    }

    // ------------------------------------------------- three and four fingers

    _checkRival() {
        const rival = Main.extensionManager.lookup(RIVAL)?.state === ACTIVE;
        if (rival && !this._rival)
            console.log(`Laptop Gestures: leaving 3- and 4-finger gestures to ${RIVAL}`);
        this._rival = rival;
        if (rival)
            this._restoreTrackers();
    }

    /**
     * GNOME's own swipe follows the fingers, so it's kept for workspaces, in the
     * direction the settings ask for. Everything else three fingers do comes from here.
     */
    _tuneTrackers(dragging = false) {
        const [left, right] = [this._action('G14'), this._action('G15')];
        const smooth = !dragging && (left === 'workspace-prev' && right === 'workspace-next' ||
            left === 'workspace-next' && right === 'workspace-prev');
        const controls = Main.overview._overview?.controls;
        const wanted = [
            [Main.overview._swipeTracker, false],
            [Main.wm._workspaceAnimation?._swipeTracker, smooth],
            [controls?._workspacesDisplay?._swipeTracker, smooth],
            [controls?._appDisplay?._swipeTracker, smooth],
        ];
        for (const [tracker, enabled] of wanted) {
            const gesture = tracker?._touchpadGesture;
            if (!gesture)
                continue;
            if (!this._trackers.has(gesture))
                this._trackers.set(gesture, {tracker, settings: gesture._touchpadSettings});
            // The app grid turns its own swipe off when it has a single page: keep that
            gesture.enabled = enabled && tracker.enabled;
            // It only ever asks these settings whether scrolling is "natural",
            // which for a swipe decides whether left means the next workspace.
            gesture._touchpadSettings = {get_boolean: () => left === 'workspace-next'};
        }
        return smooth;
    }

    _restoreTrackers() {
        for (const [gesture, {tracker, settings}] of this._trackers) {
            gesture._touchpadSettings = settings;
            gesture.enabled = tracker.enabled;
        }
        this._trackers.clear();
    }

    _onTouchpad(event) {
        if (this._rival)
            return Clutter.EVENT_PROPAGATE;
        const type = event.type();
        const swipe = type === Clutter.EventType.TOUCHPAD_SWIPE;
        const pinch = type === Clutter.EventType.TOUCHPAD_PINCH;
        if (!swipe && !pinch && type !== Clutter.EventType.TOUCHPAD_HOLD)
            return Clutter.EVENT_PROPAGATE;
        const fingers = event.get_touchpad_gesture_finger_count();
        if (fingers < 3)
            return Clutter.EVENT_PROPAGATE;     // scrolling and zooming belong to the apps
        const phase = event.get_gesture_phase();
        const time = event.get_time();
        if (swipe) {
            const [dx, dy] = event.get_gesture_motion_delta();
            const [ux, uy] = event.get_gesture_motion_delta_unaccelerated();
            return this.onSwipe(phase, fingers, time, dx, dy, ux, uy);
        }
        if (pinch)
            return this.onPinch(phase, fingers, event.get_gesture_pinch_scale());
        return this.onHold(phase, fingers, time);
    }

    onHold(phase, fingers, time) {
        if (phase === BEGIN) {
            this._hold = {fingers, time};
        } else if (this._hold) {
            const held = time - this._hold.time;
            if (phase === END) {
                if (fingers === 3 && held >= 700)
                    this._fire('A10');
                this._hold = null;
            } else if (phase === CANCEL) {      // it's turning into a swipe or a pinch
                this._hold.held = held;
                this._hold.until = time + 100;
            }
        }
        return Clutter.EVENT_STOP;
    }

    onSwipe(phase, fingers, time, dx, dy, ux = dx, uy = dy) {
        if (phase === BEGIN) {
            const rested = this._hold && this._hold.held >= 300 && time <= this._hold.until;
            this._hold = null;
            this._dropWindow();
            if (fingers === 3 && rested && this._action('G16') !== 'off')
                this._dragged = this._grabWindow();
            this._smooth = this._tuneTrackers(!!this._dragged);
            this._swipe = new Swipe(this._distance);
            this._swipe.begin(time);
            this._swipe.fingers = fingers;
            return Clutter.EVENT_PROPAGATE;     // GNOME's own swipe needs to see this too
        }
        if (this._dragged) {
            if (phase === UPDATE)
                this._moveWindow(dx, dy);
            else
                this._dropWindow();
            return Clutter.EVENT_STOP;
        }
        const s = this._swipe;
        if (!s || s.fingers !== fingers)
            return Clutter.EVENT_STOP;
        if (phase === UPDATE) {
            s.update(ux, uy);
            if (fingers === 4 && this._keepsGoing()) {
                for (let n = s.steps(WORKSPACE_STRIDE); n; n -= Math.sign(n))
                    this._fire(n < 0 ? 'G21' : 'G22');
            }
            return fingers === 3 && this._smooth ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
        }
        this._swipe = null;
        const direction = phase === END ? s.end(time) : null;
        const sideways = direction === 'left' || direction === 'right';
        if (!direction || s.stepped || fingers === 3 && this._smooth && sideways)
            return fingers === 3 ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
        if (fingers === 4 && sideways && this._keepsGoing())
            return Clutter.EVENT_STOP;          // it was turned back on purpose
        const id = FINGER_NAMES[fingers]?.[direction];
        if (id)
            this._fireSwipe(id, direction);
        return Clutter.EVENT_STOP;
    }

    /** Up and down mean something else while the overview is open. */
    _fireSwipe(id, direction) {
        if (Main.overview.visible && direction === 'down')
            Main.overview.hide();
        else if (Main.overview.visible && direction === 'up' && this._action(id) === 'overview')
            this._actions.showApps();
        else
            this._fire(id);
    }

    _keepsGoing() {
        const pair = [this._action('G21'), this._action('G22')].sort().join();
        return pair === 'workspace-next,workspace-prev';
    }

    onPinch(phase, fingers, scale) {
        if (phase === BEGIN) {
            this._hold = null;
            this._pinch = {fingers, scale: 1};
        } else if (phase === UPDATE && this._pinch) {
            this._pinch.scale = scale;
        } else if (this._pinch) {
            const {scale: final, fingers: n} = this._pinch;
            this._pinch = null;
            if (phase === END && n === 4) {
                if (final < 0.75)
                    this._fire('G17');
                else if (final > 1.3)
                    this._fire('G18');
            }
        }
        return Clutter.EVENT_STOP;
    }

    _grabWindow() {
        const window = global.display.focus_window;
        if (!window?.allows_move() || window.is_fullscreen())
            return null;
        // GNOME 49 replaced get_maximized() and unmaximize()'s argument
        if (window.get_maximized ? window.get_maximized() : window.is_maximized())
            window.unmaximize(...window.get_maximized ? [Meta.MaximizeFlags.BOTH] : []);
        const {x, y} = window.get_frame_rect();
        const id = window.connect('unmanaging', () => (this._dragged = null));
        return {window, x, y, id};
    }

    _dropWindow() {
        this._dragged?.window.disconnect(this._dragged.id);
        this._dragged = this._swipe = null;
    }

    _moveWindow(dx, dy) {
        const d = this._dragged;
        const {x, y} = d.window.get_frame_rect();
        // Start over from where it is when something else put it there (unmaximizing)
        if (Math.abs(x - Math.round(d.x)) > 2 || Math.abs(y - Math.round(d.y)) > 2)
            [d.x, d.y] = [x, y];
        d.x += dx;
        d.y += dy;
        d.window.move_frame(true, Math.round(d.x), Math.round(d.y));
    }

    // ----------------------------------------------------------- the pointer

    _onPointer(x, y) {
        const now = GLib.get_monotonic_time() / 1000;
        const monitor = Main.layoutManager.monitors.find(m =>
            x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height);
        if (!monitor)
            return;
        if (this._shake.move(x, now))
            this._fire('M09');

        if (this._action('M10') !== 'off')
            this._timer('dwell', 1500, () => this._fire('M10'));
        else
            this._stopTimer('dwell');

        const onEdge = atEdge(monitor, x, y);
        if (onEdge !== this._onEdge) {
            this._onEdge = onEdge;
            this._fire(onEdge ? 'M01' : 'M02');
        }

        const corner = cornerAt(monitor, x, y);
        if (corner === this._corner)
            return;
        this._corner = corner;
        this._stopTimer('corner');
        const buttons = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
            Clutter.ModifierType.BUTTON3_MASK;
        if (!corner || global.get_pointer()[2] & buttons)
            return;
        this._timer('corner', this._cornerDelay, () => this._fire('M03'));
    }

    /** A tap in a corner of the touchpad. The helper can't see the keyboard, so the keys are read here. */
    onCorner(corner) {
        const held = global.get_pointer()[2];
        const down = mask => !!(held & mask);
        this._fire(cornerId(corner, {
            ctrl: down(Clutter.ModifierType.CONTROL_MASK),
            shift: down(Clutter.ModifierType.SHIFT_MASK),
            alt: down(Clutter.ModifierType.MOD1_MASK),
        }), corner);
    }

    /** The edges with a slide set to something: there the pointer waits while a finger slides. */
    _stillEdges() {
        return Object.entries(SLIDES).filter(([, ids]) => ids.some(id => this._action(id) !== 'off'))
            .map(([edge]) => edge).join();
    }

    /** Shuts the pointer in where it is. Taps, clicks and other fingers' gestures go on as usual. */
    holdPointer() {
        this.releasePointer();
        const [x, y] = global.get_pointer();
        if (x >= 2 && y >= 2) {
            this._buildWalls(x, y);
            return;
        }
        // A wall on the very first row or column lets a slanting push out around its end. So a
        // little into the screen first, which GNOME does a moment later: walls now would stop it.
        const clutter = global.stage.context?.get_backend?.() ?? Clutter.get_default_backend();
        clutter.get_default_seat().warp_pointer(Math.max(2, x), Math.max(2, y));
        this._timer('walls', 10, () => this._buildWalls(...global.get_pointer()));
    }

    _buildWalls(x, y) {
        [x, y] = [Math.max(2, x), Math.max(2, y)];
        const upright = at => new Meta.Barrier({backend: global.backend, x1: at, x2: at, y1: y - 2, y2: y + 4});
        const flat = at => new Meta.Barrier({backend: global.backend, x1: x - 2, x2: x + 4, y1: at, y2: at});
        this._walls = [...[x - 1, x + 2].map(upright), ...[y - 1, y + 2].map(flat)];
        // In case the end of the slide is never heard of
        this._timer('walls', 8000, () => this.releasePointer());
    }

    releasePointer() {
        this._stopTimer('walls');
        this._walls?.forEach(wall => wall.destroy());
        this._walls = null;
    }

    // ----------------------------------------------------------- the phone

    actionOf(id) {
        return this._action(id);
    }

    /** Touchpad gestures that are set to something; 'steps' when a long four-finger swipe passes several workspaces. */
    activeIds() {
        const ids = ROWS.filter(r => (r.how === 'touchpad' || r.how === 'gesture') &&
            this._action(r.id) !== 'off').map(r => r.id);
        return this._keepsGoing() ? [...ids, 'steps'] : ids;
    }

    onPhone(id, detail = null) {
        const swipe = Object.values(FINGER_NAMES).flatMap(Object.entries).find(([, name]) => name === id);
        if (swipe)
            this._fireSwipe(id, swipe[0]);
        else if (id.startsWith('T') || BOTTOM_TAPS.includes(id))    // the phone has already counted in its own Ctrl, Shift and Alt
            this._fire(id, detail);
        else
            this.onHelper(id, detail);
    }

    onPhoneDrag(phase, dx, dy) {
        if (phase === 'begin') {
            this._dropWindow();
            if (this._action('G16') !== 'off')
                this._dragged = this._grabWindow();
        } else if (phase === 'move' && this._dragged) {
            this._moveWindow(dx, dy);
        } else if (phase === 'end') {
            this._dropWindow();
        }
    }

    // ----------------------------------------------------------- the helper

    _startHelper() {
        this._still = this._stillEdges();
        const file = this._helperPath ?? this.dir.get_child('helper').get_child('touchpad.py').get_path();
        try {
            this._helper = Gio.Subprocess.new(
                ['/usr/bin/python3', '-I', file, '--edge', String(this._settings.get_double('edge-size')),
                    '--still', this._still],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        } catch (error) {
            console.error('Laptop Gestures: the touchpad helper did not start', error);
            return;
        }
        const helper = this._helper;
        this._cancel = new Gio.Cancellable();
        this._read(new Gio.DataInputStream({base_stream: helper.get_stdout_pipe()}), this._cancel);
        helper.wait_async(this._cancel, (_p, result) => {
            try {
                helper.wait_finish(result);
            } catch {
                return;                         // we stopped it ourselves
            }
            this._helper = null;
            this.releasePointer();
            const code = helper.get_if_exited() ? helper.get_exit_status() : -1;
            if (code === 3 || code === 4) {
                console.log('Laptop Gestures: no touchpad access, so edge gestures are off');
                return;
            }
            // The touchpad goes away for a moment around suspend
            if (++this._failures <= 20)
                this._timer('helper', Math.min(30, 2 * this._failures) * 1000, () => this._startHelper());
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
            if (line === null)
                return;
            try {
                const {id, detail} = JSON.parse(line);
                this.onHelper(id, detail);
            } catch (error) {
                console.error('Laptop Gestures: bad line from the helper', error);
            }
            if (!cancel.is_cancelled())
                this._read(stream, cancel);
        });
    }

    onHelper(id, detail = null) {
        if (id === 'ready') {
            this._failures = 0;
            return;
        }
        if (id === 'still') {
            this.holdPointer();
            return;
        }
        if (id === 'moving') {
            this.releasePointer();
            return;
        }
        if (id === 'five') {                    // not the four-finger gesture it looked like
            this._pinch = this._swipe = this._hold = null;
            return;
        }
        if (BOTTOM_TAPS.includes(id)) {
            this.lastFired = id;
            this._actions.runTap(this._action(id));
            return;
        }
        if (TOUCHPAD_CORNERS.includes(id)) {
            this.onCorner(detail);
            return;
        }
        if (FROM_EDGE.includes(id) && this._action('E13') !== 'off') {
            if (this._timers.double && this._lastEdge === id) {
                this._stopTimer('double');
                this._fire('E13', detail);
            } else {
                this._lastEdge = id;
                this._timer('double', 350, () => this._fire(id, detail));
            }
            return;
        }
        this._fire(id, detail);
    }

    _stopHelper() {
        this._cancel?.cancel();
        this.releasePointer();
        this._stopTimer('helper');
        this._helper?.force_exit();
        this._helper = this._cancel = null;
    }

    _restartHelper() {
        this._timer('restart', 500, () => {
            this._stopHelper();
            this._failures = 0;
            this._startHelper();
        });
    }
}
