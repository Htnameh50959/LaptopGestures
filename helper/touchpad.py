#!/usr/bin/python3
"""Watches where fingers are on the touchpad and prints the gestures it recognises.

GNOME only tells extensions how far fingers moved, not where they are, so edge
gestures need this. It only listens: the touchpad keeps working as usual. Nothing
is stored, and only gesture names are printed, one JSON object per line.

    touchpad.py [--edge MM] [--fingers] [--still EDGES]     stops when its standard input closes
    --fingers: also how three and four fingers move, for desktops that don't tell (desktop.js)
    --still top,left: also "still" and "moving", while a finger may be sliding along those edges
                      and the pointer shouldn't follow it (extension.js)
    exit code 3: not allowed to read the touchpad     4: no touchpad found
"""

import argparse
import fcntl
import glob
import json
import math
import os
import select
import struct
import sys
import time

EVENT = struct.Struct("llHHi")
EV_SYN, EV_KEY, EV_ABS = 0, 1, 3
SYN_REPORT, SYN_DROPPED, BTN_LEFT = 0, 3, 0x110
SLOT, X, Y, TOOL, TRACKING = 0x2F, 0x35, 0x36, 0x37, 0x39
PALM = 2

OPPOSITE = {"left": "right", "right": "left", "top": "bottom", "bottom": "top"}
FROM = {"left": "E01", "right": "E03", "top": "E05", "bottom": "E07"}
TO = {"left": "E02", "right": "E04", "top": "E06", "bottom": "E08"}
# Sliding along an edge: (edge, which way) -> gesture
SLIDE = {("right", "up"): "S01", ("right", "down"): "S02", ("left", "up"): "S03", ("left", "down"): "S04",
         ("top", "right"): "S05", ("top", "left"): "S06", ("bottom", "right"): "S07", ("bottom", "left"): "S08"}
THIRDS = ("S09", "S10", "S11")
SLIDE_START, SLIDE_STEP, SKIP = 8, 4, 20      # mm: before the first step, between steps, to skip a track
CORNERS = {("top", "left"): "T01", ("top", "right"): "T02", ("bottom", "left"): "T03", ("bottom", "right"): "T04"}
CORNER_EXTRA = 3      # mm: a corner is a little wider than the edges, or a fingertip would miss it
HOLD = {"left": "E09", "right": "E10", "top": "E11", "bottom": "E12"}


class Touch:
    def __init__(self, x, y, t):
        self.x0 = self.x = x
        self.y0 = self.y = y
        self.t0 = t
        self.moved = 0.0        # farthest it has been from where it landed
        self.still = (x, y, t)  # where and since when it has been resting

    def move(self, x, y, t):
        self.x, self.y = x, y
        self.moved = max(self.moved, math.hypot(x - self.x0, y - self.y0))
        if math.hypot(x - self.still[0], y - self.still[1]) > 1.5:
            self.still = (x, y, t)


class Recogniser:
    """Positions in millimetres from the top-left corner, times in seconds.

    Everything between the first finger landing and the last one lifting is one
    session, and it's judged by the most fingers it ever had."""

    def __init__(self, width, height, edge=7.0):
        self.w, self.h, self.edge = width, height, edge
        # A swipe from an edge slides in from outside, so it's first seen right at the
        # rim. A narrow start zone keeps ordinary pointing near the edge out of it.
        self.rim = 0.45 * edge
        self.touches = {}
        self._new_session()

    def _new_session(self):
        self.all = []            # every touch of this session, in order
        self.most = 0
        self.start = self.last_down = 0.0
        self.done = False        # something was recognised that ends the session
        self.came_from = None    # the edge a swipe has come in from
        self.inward = 0.0
        self.pressed = None      # (time, touch's place) of the physical button
        self.clicked = False
        self.pinch = None
        self.spread5 = None
        self.slide = None        # [edge, where the last step was] while sliding along an edge
        self.slid = False

    # ---- geometry
    def edges(self, x, y, e=None):
        e = e or self.edge
        return [name for name, near in (("left", x < e), ("right", x > self.w - e),
                                        ("top", y < e), ("bottom", y > self.h - e)) if near]

    def corner(self, x, y):
        near = self.edges(x, y, self.edge + CORNER_EXTRA)
        return next((c for c in CORNERS if set(c) <= set(near)), None)

    @staticmethod
    def _in(edge, t):
        """(how far inward, how far sideways) a touch went from an edge."""
        dx, dy = t.x - t.x0, t.y - t.y0
        return {"left": (dx, abs(dy)), "right": (-dx, abs(dy)),
                "top": (dy, abs(dx)), "bottom": (-dy, abs(dx))}[edge]

    # ---- input
    def frame(self, now, points, button=None):
        """``points``: {finger: (x, y)} touching now. Returns the gestures it completes."""
        out = []
        if points and not self.all:
            self._new_session()
            self.start = now
        for key in list(self.touches):
            if key not in points:
                del self.touches[key]
        for key, (x, y) in points.items():
            if key in self.touches:
                self.touches[key].move(x, y, now)
            else:
                self.touches[key] = touch = Touch(x, y, now)
                self.all.append(touch)
                self.last_down = now
        self.most = max(self.most, len(self.touches))
        if button is not None:
            out += self._button(now, button)
        if self.touches:
            out += self._moving(now)
            out += self.tick(now)
        elif self.all:
            out += self._lifted(now)
            self.all = []
        return out

    def _button(self, now, down):
        if down:
            self.clicked = True
            self.pressed = now if self.most == 1 and self.touches else None
            for t in self.touches.values():
                t.press = (t.x, t.y)
            return []
        since, self.pressed = self.pressed, None
        if since is None or self.most != 1:
            return []
        t = self.all[0]
        x, y = getattr(t, "press", (t.x, t.y))
        if math.hypot(t.x - x, t.y - y) > 2:
            return []
        held = now - since
        return ["P04"] if held >= 1.5 else ["P03"] if held >= 0.6 else []

    def _moving(self, now):
        if self.done or self.clicked:
            return []
        if self.most == 1:
            t = self.all[0]
            out = self._sliding(t)
            if self.slid:
                return out
            for e in self.edges(t.x0, t.y0, self.rim):
                inward, sideways = self._in(e, t)
                need = 25 if e in ("left", "right") else 18
                if (self.came_from is None and inward >= need and sideways <= 0.5 * inward
                        and now - t.t0 <= 0.6):
                    self.came_from = e
                if self.came_from == e:
                    self.inward = max(self.inward, inward)
        elif self.most == 2 and len(self.touches) == 2:
            return self._edge_pinch()
        elif self.most == 5 and len(self.touches) == 5:
            points = list(self.touches.values())
            cx, cy = (sum(getattr(p, a) for p in points) / 5 for a in "xy")
            spread = sum(math.hypot(p.x - cx, p.y - cy) for p in points) / 5
            if self.spread5 is None:
                self.spread5 = spread
                return ["five"]      # tells the extension to drop its four-finger guess
            if spread < 0.7 * self.spread5:
                self.done = True
                return ["A12"]
        return []

    def _sliding(self, t):
        """Along an edge, never leaving its strip: a step every few millimetres."""
        if self.slide is None:
            for e in self.edges(t.x0, t.y0):
                inward, along = self._in(e, t)
                if along >= SLIDE_START and abs(inward) <= 0.3 * along:
                    self.slide = [e, t.y0 if e in ("left", "right") else t.x0]
                    self.slid = True
                    break
            else:
                return []
        e, last = self.slide
        upright = e in ("left", "right")
        depth = {"left": t.x, "right": self.w - t.x, "top": t.y, "bottom": self.h - t.y}[e]
        if depth > self.edge + 4:        # wandered off into the middle: ordinary pointing
            self.done = True
            return []
        gone = (t.y if upright else t.x) - last
        way = ("down" if gone > 0 else "up") if upright else ("right" if gone > 0 else "left")
        if e == "bottom":                # one track per swipe
            if abs(gone) < SKIP:
                return []
            self.done = True
            return [SLIDE[e, way]]
        steps = int(abs(gone) / SLIDE_STEP)
        self.slide[1] += steps * SLIDE_STEP * (1 if gone > 0 else -1)
        return [SLIDE[e, way]] * steps

    def _edge_pinch(self):
        a, b = self.touches.values()
        if abs(a.t0 - b.t0) > 0.25:      # not a thumb that was resting there already
            return []
        for anchor, other in ((a, b), (b, a)):
            # The bottom is left out: that's where the thumb rests on the button
            if set(self.edges(anchor.x0, anchor.y0)) & {"left", "right", "top"} and anchor.moved < 4 \
                    and not self.edges(other.x0, other.y0):
                far = math.hypot(anchor.x - other.x, anchor.y - other.y)
                if self.pinch is None:
                    self.pinch = far
                elif abs(far - self.pinch) >= 12:
                    way = "in" if far > self.pinch else "out"
                    self.pinch = far
                    return [("A08", way)]
        return []

    def tick(self, now):
        """Holds that count while the finger is still down."""
        if self.done or self.clicked or self.slid or not self.touches:
            return []
        found = None
        if self.most == 1:
            t = self.all[0]
            resting = now - t.still[2]
            edges = self.edges(t.x0, t.y0)
            if self.came_from:
                if resting >= 0.45 and self._in(self.came_from, t)[0] > self.inward - 6:
                    found = ("E14", self.came_from)
            elif t.moved < 2 and now - t.t0 >= 0.8 and not edges:
                found = "P09"
        if found is None:
            return []
        self.done = True
        return [found]

    def _lifted(self, now):
        if self.done or self.clicked or self.slid:
            return []
        took = now - self.start
        if self.most in (3, 4):
            if took <= 0.25 and all(t.moved < 3 for t in self.all) and len(self.all) == self.most:
                return ["P07" if self.most == 3 else "A11"]
            return []
        # Edge holds count when lifted in time: a palm or thumb left lying there isn't one
        if self.most == 2 and len(self.all) == 2:
            a, b = self.all
            shared = set(self.edges(a.x0, a.y0)) & set(self.edges(b.x0, b.y0))
            # Not the bottom, where both palms lie while typing
            if (shared - {"bottom"} and max(a.moved, b.moved) < 2 and abs(a.t0 - b.t0) < 0.3
                    and 0.7 <= took <= 2):
                return ["A09"]
        if self.most != 1:
            return []
        t = self.all[0]
        ended = self.edges(t.x, t.y)
        started = self.edges(t.x0, t.y0)
        corner = self.corner(t.x0, t.y0)
        # Decided on lifting, so slides and swipes may start in a corner. After about
        # 0.2 s it's no longer a tap to GNOME, so a slightly longer touch doesn't click.
        if corner and t.moved < 2 and took <= 0.5:
            return [(CORNERS[corner], "-".join(corner))]
        if "bottom" in started and t.moved < 2 and took <= 0.25:
            return [THIRDS[min(2, int(3 * t.x0 / self.w))]]
        if started and t.moved < 2 and 0.8 <= took <= 2:
            return [(HOLD[started[0]], started[0])]
        if self.came_from:
            inward, sideways = self._in(self.came_from, t)
            # Taken back, wandered off, or it turned into ordinary pointing
            if inward < self.inward - 8 or sideways > 0.6 * inward or took > 0.9:
                return []
            if OPPOSITE[self.came_from] in ended:
                return [("E15", self.came_from)]
            return [(FROM[self.came_from], self.came_from)]
        for e in ended:
            outward, sideways = self._in(OPPOSITE[e], t)
            need = 45 if e in ("left", "right") else 32
            if (e not in self.edges(t.x0, t.y0) and outward >= need
                    and sideways <= 0.25 * outward and took <= 0.3):
                return [TO[e]]
        return []


class Still:
    """Says when the pointer should stay where it is: from the moment a lone finger lands in an
    edge's strip, for as long as it may be sliding along that edge. A slide is only sure after
    SLIDE_START, and by then the pointer would have gone along."""

    DECIDE = 2.5        # mm: enough to tell along the edge from away from it

    def __init__(self, width, height, edges, edge=7.0):
        self.where = Recogniser(width, height, edge)      # only for its geometry
        self.wanted = set(edges)
        self.touch = self.key = None
        self.seen = False       # this touch, or one before it that hasn't lifted, was looked at

    def _still(self, t):
        for e in self.wanted & set(self.where.edges(t.x0, t.y0)):
            inward, along = self.where._in(e, t)
            depth = {"left": t.x, "right": self.where.w - t.x, "top": t.y, "bottom": self.where.h - t.y}[e]
            if depth <= self.where.edge + 4 and (abs(inward) < self.DECIDE or abs(inward) <= 0.5 * along):
                return True
        return False

    def frame(self, now, points, button=None):
        was = self.touch is not None
        if len(points) != 1 or button or (was and self.key not in points):
            self.touch = None
        elif was:
            self.touch.move(*points[self.key], now)
            if not self._still(self.touch):
                self.touch = None
        elif not self.seen:
            (self.key, (x, y)), = points.items()
            self.touch = Touch(x, y, now)
            if not self._still(self.touch):
                self.touch = None
        self.seen = bool(points)
        held = self.touch is not None
        return [] if held == was else ["still" if held else "moving"]


class Fingers:
    """Three and four fingers moving together, told the way GNOME tells it: begin, update and
    end of a swipe, pinch or hold. Distances are in GNOME's touchpad units, 4 to a millimetre."""

    UNITS = 4
    SETTLE = 0.04       # s: fingers never land at the same moment; wait for the last one

    def __init__(self):
        self.count = 0          # fingers of the gesture going on; 0: none
        self.over = False       # it ended, but not every finger has lifted yet
        self.kind = None

    def _measure(self, points):
        xs, ys = zip(*points.values())
        x, y = sum(xs) / len(xs), sum(ys) / len(ys)
        return x, y, sum(math.hypot(a - x, b - y) for a, b in points.values()) / len(points)

    def _say(self, phase, t, dx=0.0, dy=0.0, scale=1.0):
        return ("multi", {"kind": self.kind, "phase": phase, "fingers": self.count, "time": round(t * 1000),
                          "dx": round(dx * self.UNITS, 2), "dy": round(dy * self.UNITS, 2), "scale": round(scale, 3)})

    def _stop(self, t, phase):
        out = [self._say(phase, t)] if self.kind else []
        self.count, self.kind = 0, None
        return out

    def frame(self, now, points, pressed=False):
        n = len(points)
        out = []
        if self.count and n != self.count:
            # More fingers: something else after all. Fewer: they are lifting.
            more = n > self.count
            if not more and self.kind is None and now - self.since >= self.SETTLE:
                self.kind = "hold"      # nothing is heard from fingers that keep quite still
                out = [self._say("begin", self.since)]
            out += self._stop(now, "cancel" if more else "end")
            self.over = not (more and n == 4)
        if pressed and self.count:      # a press of the button is a click or a drag
            out += self._stop(now, "cancel")
            self.over = True
        if n == 0:
            self.over = False
        if n not in (3, 4) or self.over:
            return out
        x, y, spread = self._measure(points)
        if not self.count:
            self.count, self.ids, self.since = n, set(points), now
            self.x0, self.y0, self.spread0 = x, y, spread
            return out
        if set(points) != self.ids:     # another finger in its place
            out += self._stop(now, "cancel")
            self.over = True
            return out
        if self.kind is None:
            if now - self.since < self.SETTLE:
                return out
            self.kind = "hold"
            out.append(self._say("begin", self.since))
        if self.kind == "hold":
            moved, wider = math.hypot(x - self.x0, y - self.y0), abs(spread - self.spread0)
            if max(moved, wider) < 2:
                return out
            out.append(self._say("cancel", now))
            self.kind = "pinch" if wider > moved else "swipe"
            out.append(self._say("begin", now))
            self.x, self.y = self.x0, self.y0
        out.append(self._say("update", now, x - self.x, y - self.y, spread / max(self.spread0, 1)))
        self.x, self.y = x, y
        return out


# ---------------------------------------------------------------- the device

def find_touchpad():
    for path in sorted(glob.glob("/dev/input/event*")):
        try:
            number = os.minor(os.stat(path).st_rdev)
            with open(f"/run/udev/data/c13:{number}", encoding="utf-8", errors="replace") as f:
                if "E:ID_INPUT_TOUCHPAD=1\n" in f:
                    return path
        except OSError:
            continue
    return None


def axis(fd, code):
    """(lowest, highest, units per mm) of an axis."""
    data = fcntl.ioctl(fd, 0x80184540 + code, bytes(24))    # EVIOCGABS
    _value, low, high, _fuzz, _flat, resolution = struct.unpack("6i", data)
    return low, high, resolution


class Device:
    """Puts the kernel's slot events together into whole frames."""

    def __init__(self, fd):
        self.fd = fd
        self.x_axis, self.y_axis = axis(fd, X), axis(fd, Y)
        if not self.x_axis[2] or not self.y_axis[2]:
            raise OSError("the touchpad doesn't say how big it is")
        self.slot, self.slots, self.button = 0, {}, None
        self.last = {}      # what each slot said last
        self.lost = False

    def size(self):
        return tuple((high - low) / per_mm for low, high, per_mm in (self.x_axis, self.y_axis))

    def feed(self, kind, code, value):
        """True when a frame is complete."""
        if kind == EV_SYN:
            if code == SYN_DROPPED:      # events went missing: start over with no fingers
                self.lost, self.slots, self.last = True, {}, {}
            elif code == SYN_REPORT:
                was_lost, self.lost = self.lost, False
                return not was_lost
        elif self.lost:
            pass
        elif kind == EV_KEY and code == BTN_LEFT:
            self.button = bool(value)
        elif kind == EV_ABS:
            if code == SLOT:
                self.slot = value
            elif code == TRACKING:
                if value < 0:
                    self.last[self.slot] = self.slots.pop(self.slot, {})
                else:
                    # The kernel is silent about a value that is the same as the last finger's here
                    self.slots[self.slot] = {**self.last.get(self.slot, {}), "id": value}
            elif self.slot in self.slots:
                self.slots[self.slot][code] = value
        return False

    def frame(self):
        button, self.button = self.button, None
        points = {}
        for s in self.slots.values():
            if X in s and Y in s and s.get(TOOL) != PALM:
                points[s["id"]] = ((s[X] - self.x_axis[0]) / self.x_axis[2],
                                   (s[Y] - self.y_axis[0]) / self.y_axis[2])
        return points, button


def say(event):
    name, detail = event if isinstance(event, tuple) else (event, None)
    print(json.dumps({"id": name, "detail": detail} if detail else {"id": name}), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--edge", type=float, default=7.0)
    parser.add_argument("--fingers", action="store_true", help="also how three and four fingers move")
    parser.add_argument("--still", default="", help="edges where the pointer shouldn't follow a slide")
    parser.add_argument("--check", action="store_true", help="only say whether it could run")
    args = parser.parse_args()
    path = find_touchpad()
    if not path:
        print("no touchpad found", file=sys.stderr)
        return 4
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_CLOEXEC)
    except PermissionError:
        print(f"not allowed to read {path}: run setup-touchpad.sh", file=sys.stderr)
        return 3
    if args.check:
        return 0
    fcntl.ioctl(fd, 0x400445A0, struct.pack("i", 1))        # EVIOCSCLOCKID: monotonic
    device = Device(fd)
    recogniser = Recogniser(*device.size(), edge=args.edge)
    fingers = Fingers() if args.fingers else None
    edges = [e for e in args.still.split(",") if e in OPPOSITE]
    still = Still(*device.size(), edges, edge=args.edge) if edges else None
    say("ready")
    poller = select.poll()
    poller.register(fd, select.POLLIN)
    poller.register(0, select.POLLIN | select.POLLHUP)
    while True:
        ready = dict(poller.poll(60 if recogniser.touches else None))
        if 0 in ready and not os.read(0, 256):
            return 0
        if fd in ready:
            data = os.read(fd, EVENT.size * 64)              # OSError: the touchpad is gone
            for sec, usec, kind, code, value in EVENT.iter_unpack(data):
                if device.feed(kind, code, value):
                    now, (points, button) = sec + usec / 1e6, device.frame()
                    if still:                            # first: it's the one in a hurry
                        for event in still.frame(now, points, button):
                            say(event)
                    if fingers:
                        for event in fingers.frame(now, points, bool(button)):
                            say(event)
                    for event in recogniser.frame(now, points, button):
                        say(event)
        else:
            for event in recogniser.tick(time.monotonic()):
                say(event)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (BrokenPipeError, KeyboardInterrupt):
        sys.exit(0)
    except OSError as error:
        print(error, file=sys.stderr)
        sys.exit(1)
