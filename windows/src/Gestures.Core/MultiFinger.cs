namespace Gestures;

public enum Phase { Begin, Update, End, Cancel }
public enum Kind { Hold, Swipe, Pinch }

/// <summary>What three or more fingers do. Dx and Dy are in GNOME's units, Scale is 1 at the start of a pinch.</summary>
public readonly record struct Multi(Kind Kind, Phase Phase, int Fingers, double Dx = 0, double Dy = 0, double Scale = 1);

/// <summary>Tells holds, swipes and pinches of three or more fingers apart. On Linux libinput does this;
/// its numbers (evdev-mt-touchpad-gestures.c) are used here so that both feel alike. Millimetres and seconds.</summary>
public sealed class MultiFinger
{
    /// <summary>libinput's units per millimetre: 1000 dpi, times its touchpad slowdown (0.9 × 0.2968).</summary>
    public const double UnitsPerMm = 1000 / 25.4 * 0.9 * 0.2968;
    const double HoldAfter = 0.18, Settle = 0.1;

    Dictionary<int, Point> _origin = [], _last = [];
    double _since, _fewer = -1;             // when these fingers were all down, and since when there are fewer
    int _fingers; Kind? _kind; bool _over;  // over: nothing more until another finger lands or all have left
    double _spread;

    static double Far(Point a, Point b) => Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y));
    static Point Middle(IReadOnlyDictionary<int, Point> p) => new(p.Values.Average(v => v.X), p.Values.Average(v => v.Y));
    static double Spread(IReadOnlyDictionary<int, Point> p) { var m = Middle(p); return p.Values.Average(v => Far(v, m)); }

    public List<Multi> Frame(double now, IReadOnlyDictionary<int, Point> points)
    {
        var found = new List<Multi>();
        bool same = points.Count == _fingers && points.Keys.All(_origin.ContainsKey);
        if (!same)
        {
            if (points.Count > 0 && points.Count < _fingers)
            {
                // Fingers never lift all at once: wait a moment before calling it the end
                if (_fewer < 0) _fewer = now;
                if (now - _fewer < Settle) return found;
            }
            Finish(points.Count < _fingers ? Phase.End : Phase.Cancel, found);
            bool fewer = points.Count < _fingers;
            _fingers = points.Count; _origin = new(points); _last = _origin; _since = now; _fewer = -1; _over = fewer && points.Count > 0;
            if (_fingers >= 3) _spread = Spread(points);
            return found;
        }
        _fewer = -1;
        if (_fingers < 3 || _over) { _last = new(points); return found; }
        if (_kind is null or Kind.Hold) Decide(now, points, found);
        else if (_kind == Kind.Swipe) Swiped(points, found);
        else found.Add(new(Kind.Pinch, Phase.Update, _fingers, Scale: Spread(points) / _spread));
        _last = new(points);
        return found;
    }

    /// <summary>A hold begins without any movement. Call it now and then.</summary>
    public List<Multi> Tick(double now)
    {
        var found = new List<Multi>();
        if (_fewer >= 0 && now - _fewer >= Settle) { Finish(Phase.End, found); _over = true; }
        else if (_fingers >= 3 && !_over && _kind == null && now - _since >= HoldAfter) { _kind = Kind.Hold; found.Add(new(Kind.Hold, Phase.Begin, _fingers)); }
        return found;
    }

    void Decide(double now, IReadOnlyDictionary<int, Point> points, List<Multi> found)
    {
        double least = 1.5 + 0.5 * (_fingers - 2), move = Far(Middle(points), Middle(_origin)), spread = Math.Abs(Spread(points) - _spread);
        if (Math.Max(move, spread) < least) { if (_kind == null) found.AddRange(Tick(now)); return; }
        if (_kind == Kind.Hold) found.Add(new(Kind.Hold, Phase.Cancel, _fingers));
        _kind = spread > move ? Kind.Pinch : Kind.Swipe;
        found.Add(new(_kind.Value, Phase.Begin, _fingers));
        if (_kind == Kind.Pinch) found.Add(new(Kind.Pinch, Phase.Update, _fingers, Scale: Spread(points) / _spread));
        else { _last = _origin; Swiped(points, found); }
    }

    void Swiped(IReadOnlyDictionary<int, Point> points, List<Multi> found)
    {
        Point a = Middle(_last), b = Middle(points);
        if (a != b) found.Add(new(Kind.Swipe, Phase.Update, _fingers, (b.X - a.X) * UnitsPerMm, (b.Y - a.Y) * UnitsPerMm));
    }

    void Finish(Phase how, List<Multi> found)
    {
        if (_kind is { } k) found.Add(new(k, how, _fingers));
        _kind = null;
    }
}
