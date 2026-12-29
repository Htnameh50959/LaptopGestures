"""Made-up finger traces on a 113 x 78 mm touchpad.   python3 -m unittest discover tests"""
import os
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "helper"))
import touchpad  # noqa: E402
from touchpad import Recogniser  # noqa: E402

W, H, STEP = 113, 78, 0.007


def play(*fingers, button=()):
    """Each finger: [(time, x, y), ...], down from its first point to its last.
    ``button``: [(time, down)]. Returns the names recognised."""
    r, out, presses = Recogniser(W, H), [], list(button)
    end = max(f[-1][0] for f in fingers)
    t = 0.0
    before = {}
    while t <= end + 2 * STEP:
        points = {}
        for n, f in enumerate(fingers):
            if f[0][0] <= t <= f[-1][0]:
                for (t0, x0, y0), (t1, x1, y1) in zip(f, f[1:]):
                    if t0 <= t <= t1:
                        k = (t - t0) / (t1 - t0) if t1 > t0 else 1
                        points[n] = (x0 + k * (x1 - x0), y0 + k * (y1 - y0))
                        break
        press = presses.pop(0)[1] if presses and presses[0][0] <= t else None
        # Like the kernel: silent while nothing changes, so holds rely on tick()
        if points != before or press is not None:
            out += r.frame(t, points, press)
        else:
            out += r.tick(t)
        before = points
        t += STEP
    return [e if isinstance(e, str) else e[0] if e[0] != "A08" else e for e in out]


def line(x0, y0, x1, y1, took, start=0.0, rest=0.0):
    points = [(start, x0, y0), (start + took, x1, y1)]
    return points + ([(start + took + rest, x1, y1)] if rest else [])


def still(*fingers, edges=("top", "left", "right", "bottom"), button=()):
    """When the pointer is held and let go: [(name, time)]."""
    s, out, t, presses = touchpad.Still(W, H, edges), [], 0.0, list(button)
    while t <= max(f[-1][0] for f in fingers) + 2 * STEP:
        points = {}
        for n, f in enumerate(fingers):
            (t0, x0, y0), (t1, x1, y1) = f[0], f[-1]
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                points[n] = (x0 + k * (x1 - x0), y0 + k * (y1 - y0))
        press = presses.pop(0)[1] if presses and presses[0][0] <= t else None
        out += [(name, round(t, 2)) for name in s.frame(t, points, press)]
        t += STEP
    return out


class PointerStays(unittest.TestCase):
    def test_a_slide_along_each_edge(self):
        for f in (line(30, 4, 80, 5, .5), line(80, 4, 30, 3, .5), line(3, 20, 4, 60, .5), line(110, 60, 109, 20, .5),
                  line(30, 75, 70, 74, .5)):
            (first, at), (last, end) = still(f)
            self.assertEqual((first, at, last), ("still", 0, "moving"))
            self.assertGreaterEqual(end, .5)        # the whole way

    def test_away_from_the_edge_it_moves_almost_at_once(self):
        (_, _), (last, end) = still(line(55, 4, 60, 44, .4))
        self.assertEqual(last, "moving")
        self.assertLess(end * 100, 4)               # mm

    def test_wandering_off_lets_go(self):
        self.assertLess(still(line(30, 4, 80, 24, .5))[1][1], .3)

    def test_elsewhere_and_unwanted_edges(self):
        self.assertEqual(still(line(30, 30, 80, 30, .5)), [])
        self.assertEqual(still(line(3, 20, 4, 60, .5), edges=["top"]), [])

    def test_going_to_an_edge_never_holds(self):
        self.assertEqual(still(line(55, 40, 56, 2, .3)), [])

    def test_second_finger_and_button(self):
        f = line(30, 4, 80, 4, 1)
        held = still(f, line(60, 40, 61, 41, .3, start=.3))
        self.assertEqual([n for n, _ in held], ["still", "moving"])     # and not again when it lifts
        self.assertAlmostEqual(held[1][1], .3, delta=.02)
        self.assertAlmostEqual(still(f, button=[(.2, True)])[1][1], .2, delta=.02)


class Edges(unittest.TestCase):
    def test_from_each_edge(self):
        for name, f in {"E01": line(2, 40, 50, 42, .25), "E03": line(111, 40, 60, 38, .25),
                        "E05": line(55, 2, 57, 40, .25), "E07": line(55, 76, 54, 40, .25)}.items():
            self.assertEqual(play(f), [name])

    def test_to_each_edge(self):
        for name, f in {"E02": line(60, 40, 2, 41, .2), "E04": line(50, 40, 111, 41, .2),
                        "E06": line(55, 45, 56, 2, .2), "E08": line(55, 30, 56, 76, .2)}.items():
            self.assertEqual(play(f), [name])

    def test_hold_at_each_edge(self):
        for name, (x, y) in {"E09": (3, 40), "E10": (110, 40), "E11": (55, 3), "E12": (55, 75)}.items():
            self.assertEqual(play([(0, x, y), (1.2, x + .3, y)]), [name])

    def test_swipe_and_hold(self):
        self.assertEqual(play(line(2, 40, 45, 40, .25, rest=.7)), ["E14"])

    def test_edge_to_edge(self):
        self.assertEqual(play(line(2, 40, 111, 42, .4)), ["E15"])
        self.assertEqual(play(line(55, 76, 55, 2, .4)), ["E15"])

    def test_two_finger_hold(self):
        self.assertEqual(play([(0, 3, 30), (1, 3, 30)], [(.02, 3, 50), (1, 3, 50)]), ["A09"])

    def test_pinch_from_edge(self):
        out = play([(0, 3, 40), (.5, 3, 40)], line(30, 40, 60, 40, .4, start=.02))
        self.assertEqual(out, [("A08", "in"), ("A08", "in")])
        out = play([(0, 3, 40), (.5, 3, 40)], line(60, 40, 30, 40, .4, start=.02))
        self.assertEqual(out, [("A08", "out"), ("A08", "out")])


class Slides(unittest.TestCase):
    def test_levels(self):
        for name, f in {"S01": line(110, 60, 110, 20, .6), "S02": line(110, 20, 109, 60, .6),
                        "S03": line(3, 60, 4, 20, .6), "S04": line(3, 20, 3, 60, .6),
                        "S05": line(30, 3, 70, 4, .6), "S06": line(70, 3, 30, 3, .6)}.items():
            out = play(f)
            self.assertEqual(set(out), {name})
            self.assertIn(len(out), (9, 10))

    def test_back_down_again(self):
        out = play([(0, 110, 60), (.4, 110, 30), (.8, 110, 50)])
        self.assertEqual(out[0], "S01")
        self.assertEqual(out[-1], "S02")

    def test_resting_after_a_slide(self):
        self.assertEqual(set(play(line(110, 60, 110, 30, .4, rest=1.5))), {"S01"})

    def test_media(self):
        self.assertEqual(play(line(30, 75, 80, 74, .3)), ["S07"])
        self.assertEqual(play(line(80, 75, 30, 75, .3)), ["S08"])
        for name, x in {"S09": 15, "S10": 56, "S11": 100}.items():
            self.assertEqual(play([(0, x, 75), (.1, x, 75)]), [name])

    def test_not_slides(self):
        self.assertEqual(play(line(95, 60, 95, 20, .4)), [])           # beside the strip
        self.assertEqual(play([(0, 50, 40), (.1, 50, 40)]), [])        # a tap in the middle
        self.assertEqual(play(line(110, 60, 80, 20, .5)), [])          # leaves at a slant
        two = play(line(110, 60, 110, 20, .3), line(95, 60, 95, 20, .3))
        self.assertEqual(two, [])                                      # scrolling


class Corners(unittest.TestCase):
    AT = {"T01": (5, 5), "T02": (108, 5), "T03": (5, 73), "T04": (108, 73)}

    def test_taps(self):
        for name, (x, y) in self.AT.items():
            for took in (.08, .35):
                self.assertEqual(play([(0, x, y), (took, x + .3, y)]), [name])

    def test_beside_a_corner(self):
        self.assertEqual(play([(0, 13, 75), (.1, 13, 75)]), ["S09"])
        self.assertEqual(play([(0, 100, 75), (.1, 100, 75)]), ["S11"])
        self.assertEqual(play([(0, 5, 14), (.1, 5, 14)]), [])
        self.assertEqual(play([(0, 14, 5), (.1, 14, 5)]), [])

    def test_slides_may_start_there(self):
        self.assertEqual(set(play(line(110, 74, 110, 30, .6))), {"S01"})
        self.assertEqual(set(play(line(4, 4, 4, 50, .6))), {"S04"})
        self.assertEqual(play(line(4, 75, 50, 75, .3)), ["S07"])

    def test_not_corner_taps(self):
        for x, y in self.AT.values():
            self.assertEqual(play([(0, x, y), (3, x, y)]), [])                   # a resting palm
            self.assertEqual(play([(0, x, y), (.1, x, y)], [(0, 55, 40), (.1, 55, 40)]), [])
            self.assertEqual(play([(0, x, y), (.3, x, y)], button=[(.05, True), (.2, False)]), [])


class TapsAndPresses(unittest.TestCase):
    def test_taps(self):
        three = [[(0, 30 + 15 * n, 40), (.12, 30 + 15 * n, 40)] for n in range(3)]
        four = [[(0, 30 + 15 * n, 40), (.12, 30 + 15 * n, 40)] for n in range(4)]
        self.assertEqual(play(*three), ["P07"])
        self.assertEqual(play(*four), ["A11"])

    def test_five_finger_pinch(self):
        ends = [(20, 40), (40, 15), (60, 12), (80, 18), (60, 65)]
        out = play(*[line(x, y, 52 + (x - 52) * .5, 30 + (y - 30) * .5, .4) for x, y in ends])
        self.assertEqual(out, ["five", "A12"])

    def test_long_presses(self):
        f = [(0, 50, 40), (2.5, 50, 40)]
        self.assertEqual(play(f, button=[(.1, True), (.9, False)]), ["P03"])
        self.assertEqual(play(f, button=[(.1, True), (2.0, False)]), ["P04"])
        self.assertEqual(play(f, button=[(.1, True), (.25, False)]), [])

    def test_tap_and_hold(self):
        self.assertEqual(play([(0, 50, 40), (1, 50, 40)]), ["P09"])


class OrdinaryUse(unittest.TestCase):
    """None of this may do anything."""

    def nothing(self, *fingers, **kw):
        self.assertEqual(play(*fingers, **kw), [])

    def test_pointing(self):
        self.nothing(line(40, 40, 70, 30, .3))
        self.nothing(line(20, 40, 90, 50, 1.0))
        self.nothing(line(60, 40, 3, 45, .6), )                 # drifting to an edge
        self.nothing(line(60, 20, 3, 60, .25))                  # diagonal flick
        self.nothing([(0, 2, 40), (.25, 50, 40), (1.5, 80, 20)])   # starts at an edge, goes on pointing
        self.nothing(line(2, 40, 50, 40, 1.5))                  # slow

    def test_pointing_near_an_edge(self):
        self.nothing(line(5, 40, 45, 40, .2))                   # starts near the rim, not at it
        self.nothing(line(55, 72, 55, 45, .2))
        self.nothing(line(5, 40, 45, 40, .2, rest=1))           # a flick, then a rest
        self.nothing(line(108, 40, 70, 40, .2, rest=1))

    def test_resting_palms_and_thumbs(self):
        for x, y in ((3, 40), (110, 50), (55, 75), (55, 3)):
            self.nothing([(0, x, y), (3, x, y)])
        self.nothing([(0, 30, 75), (1.2, 30, 75)], [(.1, 85, 75), (1.2, 85, 75)])    # typing
        self.nothing([(0, 50, 75), (4, 50, 75)], line(40, 30, 80, 30, .4, start=2))  # thumb, then pointing
        self.nothing([(0, 3, 40), (.4, 3, 40)])                 # a touch in passing

    def test_taken_back(self):
        self.nothing([(0, 2, 40), (.25, 50, 40), (.5, 6, 40)])

    def test_scrolling_and_pinching(self):
        self.nothing(line(40, 2, 40, 60, .3), line(60, 2, 60, 60, .3))
        self.nothing(line(2, 30, 60, 30, .3), line(4, 50, 62, 50, .3))
        self.nothing(line(40, 40, 20, 40, .3), line(60, 40, 90, 40, .3))

    def test_thumb_on_the_button(self):
        thumb = [(0, 50, 75), (.75, 50, 75)]
        self.nothing(thumb, line(40, 30, 80, 30, .4, start=.3))
        self.nothing([(0, 50, 75), (.7, 50, 75)], line(3, 30, 60, 30, .3, start=.3))

    def test_click_and_drag(self):
        self.nothing([(0, 50, 40), (.1, 50, 40), (1, 90, 40), (1.2, 90, 40)], button=[(.05, True), (1.1, False)])
        self.nothing(line(2, 40, 60, 40, .3), button=[(.03, True), (.28, False)])

    def test_three_finger_swipe(self):
        self.nothing(*[line(30 + 15 * n, 60, 30 + 15 * n, 30, .2) for n in range(3)])


class Kernel(unittest.TestCase):
    def device(self):
        d = touchpad.Device.__new__(touchpad.Device)
        d.x_axis, d.y_axis = (0, 3390, 30), (0, 2340, 30)
        d.slot, d.slots, d.button, d.lost, d.last = 0, {}, None, False, {}
        return d

    def test_slots(self):
        d = self.device()
        for e in ((3, 0x2F, 0), (3, 0x39, 7), (3, 0x35, 300), (3, 0x36, 600),
                  (3, 0x2F, 1), (3, 0x39, 8), (3, 0x35, 900), (3, 0x36, 600), (3, 0x37, 2)):
            self.assertFalse(d.feed(*e))
        self.assertTrue(d.feed(0, 0, 0))
        self.assertEqual(d.frame(), ({7: (10, 20)}, None))      # the palm is left out
        d.feed(3, 0x2F, 0)
        d.feed(3, 0x39, -1)
        d.feed(1, 0x110, 1)
        self.assertEqual(d.frame(), ({}, True))

    def test_dropped_events(self):
        d = self.device()
        d.feed(3, 0x39, 7), d.feed(3, 0x35, 1), d.feed(3, 0x36, 1)
        d.feed(0, 3, 0)
        self.assertFalse(d.feed(0, 0, 0))
        self.assertEqual(d.frame()[0], {})


if __name__ == "__main__":
    unittest.main()
