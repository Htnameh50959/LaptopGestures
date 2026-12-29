// Turns movement into gestures. No GNOME imports, so tests can run it with plain gjs.
// Times are milliseconds.

/** One workspace, in the units GNOME uses for a touchpad's width (its swipeTracker.js). */
export const WORKSPACE_STRIDE = 400;

/** Event IDs, for the extension (extension.js) and for other desktops (engine.js). */
export const FINGER_NAMES = {
    3: {up: 'G12', down: 'G13', left: 'G14', right: 'G15'},
    4: {up: 'G19', down: 'G20', left: 'G21', right: 'G22'},
};
export const FROM_EDGE = ['E01', 'E03', 'E05', 'E07'];
export const TOUCHPAD_CORNERS = ['T01', 'T02', 'T03', 'T04'];
export const BOTTOM_TAPS = ['S09', 'S10', 'S11'];

/** Three- and four-finger swipes: decided by where the fingers end up. */
export class Swipe {
    constructor(threshold = 40, timeout = 2000) {
        this.threshold = threshold;
        this.timeout = timeout;
    }

    begin(time) {
        this.x = this.y = 0;
        this.start = time;
        this.stepped = 0;
        this.active = true;
    }

    update(dx, dy) {
        this.x += dx;
        this.y += dy;
    }

    /** 'left' | 'right' | 'up' | 'down', or null: too short, taken back, or too slow. */
    end(time) {
        if (!this.active)
            return null;
        this.active = false;
        if (time - this.start > this.timeout)
            return null;
        return this.direction(this.threshold);
    }

    direction(threshold) {
        const [ax, ay] = [Math.abs(this.x), Math.abs(this.y)];
        if (Math.max(ax, ay) < threshold)
            return null;
        if (ax >= ay)
            return this.x < 0 ? 'left' : 'right';
        return this.y < 0 ? 'up' : 'down';
    }

    /**
     * For swipes that keep going: how many steps to take now (negative = left).
     * The first step comes at the threshold, the next ones every `stride`. A long
     * swipe takes more steps; turning back undoes them.
     */
    steps(stride) {
        if (this.stepped === 0 && Math.abs(this.x) <= Math.abs(this.y))
            return 0;
        const past = Math.abs(this.x) - this.threshold;
        const want = past < 0 ? 0 : Math.sign(this.x) * (1 + Math.floor(past / stride));
        // Some slack when turning back, so a trembling finger doesn't flip to and fro
        if (Math.abs(want) < Math.abs(this.stepped) && want * this.stepped >= 0) {
            const edge = this.threshold + (Math.abs(this.stepped) - 1) * stride;
            if (Math.abs(this.x) > edge - this.threshold * 0.6)
                return 0;
        }
        const now = want - this.stepped;
        this.stepped = want;
        return now;
    }
}

/** Pointer thrown left and right quickly. */
export class Shake {
    constructor({turns = 4, distance = 120, within = 900} = {}) {
        Object.assign(this, {turns, distance, within});
        this.reset();
    }

    reset() {
        this.last = null;
        this.sign = 0;
        this.from = 0;
        this.times = [];
    }

    move(x, time) {
        if (this.last === null) {
            this.last = this.from = x;
            return false;
        }
        const sign = Math.sign(x - this.last);
        if (sign && sign !== this.sign) {
            if (this.sign && Math.abs(this.last - this.from) >= this.distance)
                this.times.push(time);
            else
                this.times = [];
            this.sign = sign;
            this.from = this.last;
        }
        this.last = x;
        this.times = this.times.filter(t => time - t <= this.within);
        if (this.times.length < this.turns)
            return false;
        this.reset();
        return true;
    }
}

/** Which corner / edge of a monitor {x, y, width, height} a point is in, or null. */
export function cornerAt(m, x, y, size = 2) {
    const v = y < m.y + size ? 'top' : y >= m.y + m.height - size ? 'bottom' : null;
    const h = x < m.x + size ? 'left' : x >= m.x + m.width - size ? 'right' : null;
    return v && h ? `${v}-${h}` : null;
}

export function atEdge(m, x, y) {
    return x <= m.x || y <= m.y || x >= m.x + m.width - 1 || y >= m.y + m.height - 1;
}

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** The event ID for a touchpad corner with the keys held: T01–T04, Ctrl T05–T08, Shift T09, Alt T10. */
export function cornerId(corner, {ctrl = false, shift = false, alt = false} = {}) {
    if (shift)
        return 'T09';
    if (alt)
        return 'T10';
    return `T${String(CORNERS.indexOf(corner) + (ctrl ? 5 : 1)).padStart(2, '0')}`;
}
