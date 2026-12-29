// The gestures on desktops other than GNOME: from what helper/touchpad.py says to an action.
// No imports from GNOME Shell, so tests can run it with plain gjs. The extension has its own
// version of this, because there GNOME follows the fingers itself.
import {actionFor} from './catalog.js';
import {BOTTOM_TAPS, FINGER_NAMES, FROM_EDGE, Swipe, TOUCHPAD_CORNERS, WORKSPACE_STRIDE, cornerId} from './recognise.js';

/**
 * desktop: run(action, detail), runTap(action), keysHeld() → {ctrl, shift, alt},
 *          grab() → whether there's a window to move, moveBy(dx, dy), drop()
 * later:   (ms, fn) → a function that cancels it
 */
export class Engine {
    constructor(desktop, later) {
        this._desktop = desktop;
        this._later = later;
        this.bindings = {};
        this.distance = 40;
        this.fingersTaken = false;      // three- and four-finger gestures belong to something else
        this.reset();
    }

    reset() {
        this._cancelDouble?.();
        this._cancelDouble = this._swipe = this._hold = this._pinch = null;
        if (this._dragging)
            this._desktop.drop();
        this._dragging = false;
    }

    _action(id) {
        return actionFor(id, this.bindings);
    }

    _fire(id, detail = null) {
        this._desktop.run(this._action(id), detail, id);
    }

    /** One line from the helper. */
    on(id, detail = null) {
        if (id === 'multi')
            this._multi(detail);
        else if (id === 'five')         // not the four-finger gesture it looked like
            this._pinch = this._swipe = this._hold = null;
        else if (BOTTOM_TAPS.includes(id))
            this._desktop.runTap(this._action(id), id);
        else if (TOUCHPAD_CORNERS.includes(id))
            this._fire(cornerId(detail, this._desktop.keysHeld()), detail);
        else if (FROM_EDGE.includes(id) && this._action('E13') !== 'off')
            this._maybeDouble(id, detail);
        else
            this._fire(id, detail);
    }

    _maybeDouble(id, detail) {
        const again = this._cancelDouble && this._lastEdge === id;
        this._cancelDouble?.();
        this._cancelDouble = null;
        if (again) {
            this._fire('E13', detail);
            return;
        }
        this._lastEdge = id;
        this._cancelDouble = this._later(350, () => {
            this._cancelDouble = null;
            this._fire(id, detail);
        });
    }

    // ---- three and four fingers
    _multi({kind, phase, fingers, time, dx, dy, scale}) {
        if (this.fingersTaken && kind !== 'hold')
            return;
        if (kind === 'hold')
            this._onHold(phase, fingers, time);
        else if (kind === 'pinch')
            this._onPinch(phase, fingers, scale);
        else
            this._onSwipe(phase, fingers, time, dx, dy);
    }

    _onHold(phase, fingers, time) {
        if (phase === 'begin') {
            this._hold = {time};
        } else if (this._hold && phase === 'end') {
            if (fingers === 3 && time - this._hold.time >= 700)
                this._fire('A10');
            this._hold = null;
        } else if (this._hold && phase === 'cancel') {      // it's turning into a swipe or a pinch
            this._hold = {held: time - this._hold.time, until: time + 100};
        }
    }

    _onPinch(phase, fingers, scale) {
        this._hold = null;
        if (phase === 'begin') {
            this._pinch = {scale: 1};
        } else if (phase === 'update' && this._pinch) {
            this._pinch.scale = scale;
        } else if (this._pinch) {
            const final = this._pinch.scale;
            this._pinch = null;
            if (phase === 'end' && fingers === 4 && final < 0.75)
                this._fire('G17');
            else if (phase === 'end' && fingers === 4 && final > 1.3)
                this._fire('G18');
        }
    }

    _onSwipe(phase, fingers, time, dx, dy) {
        if (phase === 'begin') {
            const rested = this._hold?.held >= 300 && time <= this._hold.until;
            this._hold = null;
            this._dragging = fingers === 3 && rested && this._action('G16') !== 'off' && this._desktop.grab();
            this._swipe = new Swipe(this.distance);
            this._swipe.begin(time);
            return;
        }
        if (this._dragging) {
            if (phase === 'update') {
                this._desktop.moveBy(dx, dy);
            } else {
                this._desktop.drop();
                this._dragging = false;
                this._swipe = null;
            }
            return;
        }
        const s = this._swipe;
        if (!s)
            return;
        // Four fingers keep going: a long swipe passes several workspaces
        const steps = fingers === 4 &&
            [this._action('G21'), this._action('G22')].sort().join() === 'workspace-next,workspace-prev';
        if (phase === 'update') {
            s.update(dx, dy);
            for (let n = steps ? s.steps(WORKSPACE_STRIDE) : 0; n; n -= Math.sign(n))
                this._fire(n < 0 ? 'G21' : 'G22');
            return;
        }
        this._swipe = null;
        const direction = phase === 'end' ? s.end(time) : null;
        if (!direction || s.stepped || steps && (direction === 'left' || direction === 'right'))
            return;
        this._fire(FINGER_NAMES[fingers][direction]);
    }
}
