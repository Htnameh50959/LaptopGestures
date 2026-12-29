#!/usr/bin/python3
"""Records what the Linux recogniser (helper/touchpad.py) makes of many finger traces, so the
Windows one can be held to the same answers.   python3 make_traces.py > Gestures.Tests/traces.txt

One trace per block: "= width height", then "time button fingers => gestures" for each frame,
where a line with "tick" is a moment without news from the touchpad."""
import os
import random
import sys
import unittest

sys.dont_write_bytecode = True
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path[:0] = [os.path.join(ROOT, "helper"), os.path.join(ROOT, "tests")]
import test_touchpad  # noqa: E402
import touchpad  # noqa: E402


class Recorder(touchpad.Recogniser):
    inside = False

    def __init__(self, w, h, *rest, **more):
        super().__init__(w, h, *rest, **more)
        print("=", w, h)

    @staticmethod
    def say(now, what, found):
        names = " ".join(e if isinstance(e, str) else ":".join(e) for e in found)
        print(f"{now:.4f} {what} => {names}".rstrip())

    def frame(self, now, points, button=None):
        now = round(now, 4)
        points = {k: (round(x, 3), round(y, 3)) for k, (x, y) in points.items()}
        self.inside = True
        found = super().frame(now, points, button)
        self.inside = False
        what = " ".join(f"{k},{x:.3f},{y:.3f}" for k, (x, y) in points.items())
        self.say(now, f"{'-' if button is None else 'down' if button else 'up'} {what}".strip(), found)
        return found

    def tick(self, now):
        if self.inside:
            return super().tick(now)
        found = super().tick(round(now, 4))
        if found:                       # quiet ones say nothing new
            self.say(round(now, 4), "tick", found)
        return found


def wander(rng):
    """A finger or more doing something unplanned, often starting near a rim."""
    fingers = []
    for _ in range(rng.choice((1, 1, 1, 1, 2, 2, 3, 4, 5))):
        x, y = rng.uniform(0, 113), rng.uniform(0, 78)
        if rng.random() < .7:
            x, y = rng.choice(((rng.uniform(0, 7), y), (rng.uniform(106, 113), y), (x, rng.uniform(0, 7)), (x, rng.uniform(71, 78))))
        t = rng.uniform(0, .1)
        path = [(t, x, y)]
        for _ in range(rng.randint(1, 3)):
            t += rng.uniform(.05, .9)
            if rng.random() < .75:
                x = min(113, max(0, x + rng.choice((0, 0, rng.uniform(-110, 110)))))
                y = min(78, max(0, y + rng.choice((0, 0, rng.uniform(-75, 75)))))
            path.append((t, x, y))
        fingers.append(path)
    press = [(t := rng.uniform(.1, .4), True), (t + rng.uniform(.1, 1.8), False)] if rng.random() < .1 else ()
    return fingers, press


test_touchpad.Recogniser = Recorder
test_touchpad.STEP = 0.02
result = unittest.TextTestRunner(stream=open(os.devnull, "w")).run(unittest.defaultTestLoader.loadTestsFromModule(test_touchpad))
rng = random.Random(7)
for _ in range(400):
    fingers, press = wander(rng)
    test_touchpad.play(*fingers, button=press)
print(result, file=sys.stderr)
