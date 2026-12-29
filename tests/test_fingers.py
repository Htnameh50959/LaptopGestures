"""Three and four fingers, for desktops other than GNOME."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "helper"))
import touchpad  # noqa: E402
from touchpad import Fingers  # noqa: E402


def trace(n, move, steps=20, dt=0.01, landing=0.01):
    """Fingers land one after the other, move by move(k, i) for k in 0..1, and lift one by one."""
    fingers, out, t = Fingers(), [], 0.0
    home = {i: (30 + 15 * i, 40.0 + (i % 2) * 5) for i in range(n)}
    for i in range(1, n + 1):
        out += fingers.frame(t, {k: home[k] for k in range(i)})
        t += landing
    for step in range(steps + 1):
        out += fingers.frame(t, {i: (home[i][0] + move(step / steps, i)[0], home[i][1] + move(step / steps, i)[1])
                                 for i in range(n)})
        t += dt
    last = {i: (home[i][0] + move(1, i)[0], home[i][1] + move(1, i)[1]) for i in range(n)}
    for i in range(n):
        del last[i]
        out += fingers.frame(t, dict(last))
        t += landing
    return [detail for _name, detail in out]


def story(events):
    return [(e["kind"], e["phase"]) for e in events if e["phase"] != "update"]


class FingersTest(unittest.TestCase):
    def test_swipe(self):
        for n in (3, 4):
            events = trace(n, lambda k, _i: (-20 * k, 2 * k))
            self.assertEqual(story(events), [("hold", "begin"), ("hold", "cancel"), ("swipe", "begin"), ("swipe", "end")])
            self.assertEqual({e["fingers"] for e in events}, {n})
            self.assertAlmostEqual(sum(e["dx"] for e in events), -80, delta=1)

    def test_pinch(self):
        events = trace(4, lambda k, i: ((1.5 - i) * 9 * k, 0))
        self.assertEqual(story(events)[-2:], [("pinch", "begin"), ("pinch", "end")])
        self.assertLess([e for e in events if e["phase"] == "update"][-1]["scale"], 0.6)

    def test_hold(self):
        events = trace(3, lambda _k, _i: (0, 0), steps=80)
        self.assertEqual(story(events), [("hold", "begin"), ("hold", "end")])
        self.assertGreater(events[-1]["time"] - events[0]["time"], 700)

    def test_quite_still_fingers_send_nothing_in_between(self):
        f, points = Fingers(), {i: (30 + 10 * i, 40) for i in range(3)}
        out = f.frame(0, points) + f.frame(0.9, {0: points[0]}) + f.frame(0.91, {})
        events = [detail for _name, detail in out]
        self.assertEqual(story(events), [("hold", "begin"), ("hold", "end")])
        self.assertEqual(events[1]["time"] - events[0]["time"], 900)

    def test_a_quick_tap_and_two_fingers_are_nothing(self):
        self.assertEqual(trace(3, lambda _k, _i: (0, 0), steps=1), [])
        self.assertEqual(trace(2, lambda k, _i: (30 * k, 0)), [])

    def test_five_fingers_are_not_four(self):
        events = trace(5, lambda k, i: ((2 - i) * 9 * k, 0), landing=0.05)
        self.assertNotIn("end", [phase for _kind, phase in story(events)])
        self.assertNotIn("pinch", [kind for kind, _phase in story(events)])

    def test_the_button_ends_it(self):
        f = Fingers()
        points = {i: (30 + 10 * i, 40) for i in range(3)}
        f.frame(0, points)
        f.frame(0.1, points)
        self.assertEqual(f.frame(0.2, points, True)[-1][1]["phase"], "cancel")
        self.assertEqual(f.frame(0.3, {i: (60 + 10 * i, 40) for i in range(3)}), [])


class DeviceTest(unittest.TestCase):
    def test_a_finger_where_the_last_one_was(self):
        device = touchpad.Device.__new__(touchpad.Device)
        device.x_axis = device.y_axis = (0, 1000, 10)
        device.slot, device.slots, device.button, device.lost, device.last = 0, {}, None, False, {}
        for kind, code, value in [(3, touchpad.TRACKING, 1), (3, touchpad.X, 100), (3, touchpad.Y, 200), (3, touchpad.TRACKING, -1)]:
            device.feed(kind, code, value)
        self.assertEqual(device.frame()[0], {})
        device.feed(3, touchpad.TRACKING, 2)    # the same place, so nothing is said about it
        self.assertEqual(device.frame()[0], {2: (10, 20)})


if __name__ == "__main__":
    unittest.main()
