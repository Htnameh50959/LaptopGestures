namespace Gestures;

/// <summary>A gesture that was seen. Detail: the edge or corner, or "in" / "out" for a pinch.</summary>
public readonly record struct Seen(string Id, string? Detail = null);

public readonly record struct Point(double X, double Y);

/// <summary>One- and two-finger gestures, taps and holds. A port of helper/touchpad.py: keep the two the same.
/// Positions in millimetres from the top-left corner, times in seconds. Everything between the first finger
/// landing and the last one lifting is one session, and it's judged by the most fingers it ever had.</summary>
public sealed class Recogniser(double width, double height, double edge = 7.0)
{
    static readonly Dictionary<string, string> Opposite = new() { ["left"] = "right", ["right"] = "left", ["top"] = "bottom", ["bottom"] = "top" };
    static readonly Dictionary<string, string> From = new() { ["left"] = "E01", ["right"] = "E03", ["top"] = "E05", ["bottom"] = "E07" };
    static readonly Dictionary<string, string> To = new() { ["left"] = "E02", ["right"] = "E04", ["top"] = "E06", ["bottom"] = "E08" };
    static readonly Dictionary<(string, string), string> Slide = new()
    {
        [("right", "up")] = "S01", [("right", "down")] = "S02", [("left", "up")] = "S03", [("left", "down")] = "S04",
        [("top", "right")] = "S05", [("top", "left")] = "S06", [("bottom", "right")] = "S07", [("bottom", "left")] = "S08",
    };
    static readonly string[] Thirds = ["S09", "S10", "S11"];
    const double SlideStart = 8, SlideStep = 4, Skip = 20;      // mm: before the first step, between steps, to skip a track
    static readonly (string V, string H, string Id)[] Corners = [("top", "left", "T01"), ("top", "right", "T02"), ("bottom", "left", "T03"), ("bottom", "right", "T04")];
    const double CornerExtra = 3;                               // mm: a corner is a little wider than the edges, or a fingertip would miss it
    static readonly Dictionary<string, string> Hold = new() { ["left"] = "E09", ["right"] = "E10", ["top"] = "E11", ["bottom"] = "E12" };

    sealed class Touch(double x, double y, double t)
    {
        public readonly double X0 = x, Y0 = y, T0 = t;
        public double X = x, Y = y;
        public double Moved;                                    // farthest it has been from where it landed
        public (double X, double Y, double T) Still = (x, y, t);    // where and since when it has been resting
        public Point? Press;
        public void Move(double x, double y, double t)
        {
            X = x; Y = y; Moved = Math.Max(Moved, Far(x - X0, y - Y0));
            if (Far(x - Still.X, y - Still.Y) > 1.5) Still = (x, y, t);
        }
    }
    static double Far(double x, double y) => Math.Sqrt(x * x + y * y);

    // A swipe from an edge slides in from outside, so it's first seen right at the
    // rim. A narrow start zone keeps ordinary pointing near the edge out of it.
    readonly double _rim = 0.45 * edge;
    readonly Dictionary<int, Touch> _touches = [];
    readonly List<int> _order = [];                             // the fingers in _touches, in the order they landed
    List<Touch> _all = [];                                      // every touch of this session, in order
    int _most;
    double _start, _inward;
    bool _done, _clicked, _slid;
    string? _cameFrom;                                          // the edge a swipe has come in from
    double? _pressed, _pinch, _spread5;
    (string Edge, double Last)? _slide;                         // the last step while sliding along an edge

    public bool Touching => _touches.Count > 0;

    void NewSession()
    {
        _all = []; _most = 0; _start = _inward = 0; _done = _clicked = _slid = false;
        _cameFrom = null; _pressed = _pinch = _spread5 = null; _slide = null;
    }

    List<string> Edges(double x, double y, double? within = null)
    {
        double e = within ?? edge; var near = new List<string>(4);
        if (x < e) near.Add("left"); if (x > width - e) near.Add("right"); if (y < e) near.Add("top"); if (y > height - e) near.Add("bottom");
        return near;
    }

    /// <summary>How far inward and how far sideways a touch went from an edge.</summary>
    static (double Inward, double Sideways) In(string edge, Touch t)
    {
        double dx = t.X - t.X0, dy = t.Y - t.Y0;
        return edge switch { "left" => (dx, Math.Abs(dy)), "right" => (-dx, Math.Abs(dy)), "top" => (dy, Math.Abs(dx)), _ => (-dy, Math.Abs(dx)) };
    }

    /// <summary>points: the fingers touching now. button: the touchpad's button, when it changed. Returns the gestures this completes.</summary>
    public List<Seen> Frame(double now, IReadOnlyDictionary<int, Point> points, bool? button = null)
    {
        var found = new List<Seen>();
        if (points.Count > 0 && _all.Count == 0) { NewSession(); _start = now; }
        foreach (var gone in _order.Where(k => !points.ContainsKey(k)).ToList()) { _touches.Remove(gone); _order.Remove(gone); }
        foreach (var (key, p) in points)
            if (_touches.TryGetValue(key, out var old)) old.Move(p.X, p.Y, now);
            else { var touch = new Touch(p.X, p.Y, now); _touches[key] = touch; _order.Add(key); _all.Add(touch); }
        _most = Math.Max(_most, _touches.Count);
        if (button is { } down) Button(now, down, found);
        if (_touches.Count > 0) { Moving(now, found); found.AddRange(Tick(now)); }
        else if (_all.Count > 0) { Lifted(now, found); _all = []; }
        return found;
    }

    void Button(double now, bool down, List<Seen> found)
    {
        if (down)
        {
            _clicked = true; _pressed = _most == 1 && _touches.Count > 0 ? now : null;
            foreach (var x in _touches.Values) x.Press = new(x.X, x.Y);
            return;
        }
        var since = _pressed; _pressed = null;
        if (since is not { } began || _most != 1) return;
        var t = _all[0]; var at = t.Press ?? new(t.X, t.Y);
        if (Far(t.X - at.X, t.Y - at.Y) > 2) return;
        double held = now - began;
        if (held >= 1.5) found.Add(new("P04")); else if (held >= 0.6) found.Add(new("P03"));
    }

    void Moving(double now, List<Seen> found)
    {
        if (_done || _clicked) return;
        if (_most == 1)
        {
            var t = _all[0]; Sliding(t, found);
            if (_slid) return;
            foreach (var e in Edges(t.X0, t.Y0, _rim))
            {
                var (inward, sideways) = In(e, t); double need = e is "left" or "right" ? 25 : 18;
                if (_cameFrom == null && inward >= need && sideways <= 0.5 * inward && now - t.T0 <= 0.6) _cameFrom = e;
                if (_cameFrom == e) _inward = Math.Max(_inward, inward);
            }
        }
        else if (_most == 2 && _touches.Count == 2) EdgePinch(found);
        else if (_most == 5 && _touches.Count == 5)
        {
            double cx = _touches.Values.Sum(p => p.X) / 5, cy = _touches.Values.Sum(p => p.Y) / 5, spread = _touches.Values.Sum(p => Far(p.X - cx, p.Y - cy)) / 5;
            if (_spread5 is not { } first) { _spread5 = spread; found.Add(new("five")); }      // the four-finger guess was wrong
            else if (spread < 0.7 * first) { _done = true; found.Add(new("A12")); }
        }
    }

    /// <summary>Along an edge, never leaving its strip: a step every few millimetres.</summary>
    void Sliding(Touch t, List<Seen> found)
    {
        if (_slide == null)
        {
            foreach (var x in Edges(t.X0, t.Y0))
            {
                var (inward, along) = In(x, t);
                if (along >= SlideStart && Math.Abs(inward) <= 0.3 * along) { _slide = (x, x is "left" or "right" ? t.Y0 : t.X0); _slid = true; break; }
            }
            if (_slide == null) return;
        }
        var (e, last) = _slide.Value; bool upright = e is "left" or "right";
        double depth = e switch { "left" => t.X, "right" => width - t.X, "top" => t.Y, _ => height - t.Y };
        if (depth > edge + 4) { _done = true; return; }         // wandered off into the middle: ordinary pointing
        double gone = (upright ? t.Y : t.X) - last;
        var id = Slide.GetValueOrDefault((e, upright ? gone > 0 ? "down" : "up" : gone > 0 ? "right" : "left"))!;
        if (e == "bottom")                                      // one track per swipe
        {
            if (Math.Abs(gone) < Skip) return;
            _done = true; found.Add(new(id)); return;
        }
        int steps = (int)(Math.Abs(gone) / SlideStep);
        _slide = (e, last + steps * SlideStep * (gone > 0 ? 1 : -1));
        for (int i = 0; i < steps; i++) found.Add(new(id));
    }

    void EdgePinch(List<Seen> found)
    {
        Touch a = _touches[_order[0]], b = _touches[_order[1]];
        if (Math.Abs(a.T0 - b.T0) > 0.25) return;               // not a thumb that was resting there already
        foreach (var (anchor, other) in new[] { (a, b), (b, a) })
        {
            // The bottom is left out: that's where the thumb rests on the button
            if (!Edges(anchor.X0, anchor.Y0).Any(e => e != "bottom") || anchor.Moved >= 4 || Edges(other.X0, other.Y0).Count > 0) continue;
            double far = Far(anchor.X - other.X, anchor.Y - other.Y);
            if (_pinch is not { } was) _pinch = far;
            else if (Math.Abs(far - was) >= 12) { _pinch = far; found.Add(new("A08", far > was ? "in" : "out")); return; }
        }
    }

    /// <summary>Holds that count while the finger is still down. Call it now and then, also when nothing moves.</summary>
    public List<Seen> Tick(double now)
    {
        if (_done || _clicked || _slid || _touches.Count == 0 || _most != 1) return [];
        var t = _all[0]; Seen? found = null;
        if (_cameFrom != null) { if (now - t.Still.T >= 0.45 && In(_cameFrom, t).Inward > _inward - 6) found = new("E14", _cameFrom); }
        else if (t.Moved < 2 && now - t.T0 >= 0.8 && Edges(t.X0, t.Y0).Count == 0) found = new("P09");
        if (found == null) return [];
        _done = true; return [found.Value];
    }

    void Lifted(double now, List<Seen> found)
    {
        if (_done || _clicked || _slid) return;
        double took = now - _start;
        if (_most is 3 or 4)
        {
            if (took <= 0.25 && _all.TrueForAll(x => x.Moved < 3) && _all.Count == _most) found.Add(new(_most == 3 ? "P07" : "A11"));
            return;
        }
        // Edge holds count when lifted in time: a palm or thumb left lying there isn't one
        if (_most == 2 && _all.Count == 2)
        {
            Touch a = _all[0], b = _all[1];                     // not the bottom, where both palms lie while typing
            if (Edges(a.X0, a.Y0).Intersect(Edges(b.X0, b.Y0)).Any(e => e != "bottom") && Math.Max(a.Moved, b.Moved) < 2 && Math.Abs(a.T0 - b.T0) < 0.3 && took is >= 0.7 and <= 2)
                found.Add(new("A09"));
        }
        if (_most != 1) return;
        var t = _all[0]; List<string> ended = Edges(t.X, t.Y), started = Edges(t.X0, t.Y0), wide = Edges(t.X0, t.Y0, edge + CornerExtra);
        // Decided on lifting, so slides and swipes may start in a corner
        if (t.Moved < 2 && took <= 0.5)
            foreach (var c in Corners)
                if (wide.Contains(c.V) && wide.Contains(c.H)) { found.Add(new(c.Id, $"{c.V}-{c.H}")); return; }
        if (started.Contains("bottom") && t.Moved < 2 && took <= 0.25) { found.Add(new(Thirds[Math.Min(2, (int)(3 * t.X0 / width))])); return; }
        if (started.Count > 0 && t.Moved < 2 && took is >= 0.8 and <= 2) { found.Add(new(Hold[started[0]], started[0])); return; }
        if (_cameFrom != null)
        {
            var (inward, sideways) = In(_cameFrom, t);
            if (inward < _inward - 8 || sideways > 0.6 * inward || took > 0.9) return;      // taken back, wandered off, or ordinary pointing
            found.Add(ended.Contains(Opposite[_cameFrom]) ? new("E15", _cameFrom) : new(From[_cameFrom], _cameFrom)); return;
        }
        foreach (var e in ended)
        {
            var (outward, sideways) = In(Opposite[e], t); double need = e is "left" or "right" ? 45 : 32;
            if (!started.Contains(e) && outward >= need && sideways <= 0.25 * outward && took <= 0.3) { found.Add(new(To[e])); return; }
        }
    }
}
