namespace Gestures;

/// <summary>A port of recognise.js. Times are milliseconds.</summary>
public sealed class Swipe(double threshold = 40, double timeout = 2000)
{
    /// <summary>One workspace, in the units GNOME uses for a touchpad's width.</summary>
    public const double WorkspaceStride = 400;

    double _x, _y, _start; bool _active;
    public int Stepped { get; private set; }

    public void Begin(double time) { _x = _y = 0; _start = time; Stepped = 0; _active = true; }
    public void Update(double dx, double dy) { _x += dx; _y += dy; }

    /// <summary>left, right, up, down, or null: too short, taken back, or too slow.</summary>
    public string? End(double time)
    {
        if (!_active) return null;
        _active = false;
        if (time - _start > timeout) return null;
        double ax = Math.Abs(_x), ay = Math.Abs(_y);
        if (Math.Max(ax, ay) < threshold) return null;
        return ax >= ay ? _x < 0 ? "left" : "right" : _y < 0 ? "up" : "down";
    }

    /// <summary>For swipes that keep going: how many steps to take now (negative = left).
    /// The first comes at the threshold, the next ones every stride; turning back undoes them.</summary>
    public int Steps(double stride)
    {
        if (Stepped == 0 && Math.Abs(_x) <= Math.Abs(_y)) return 0;
        double past = Math.Abs(_x) - threshold;
        int want = past < 0 ? 0 : Math.Sign(_x) * (1 + (int)Math.Floor(past / stride));
        // Some slack when turning back, so a trembling finger doesn't flip to and fro
        if (Math.Abs(want) < Math.Abs(Stepped) && want * Stepped >= 0 && Math.Abs(_x) > threshold + (Math.Abs(Stepped) - 1) * stride - threshold * 0.6) return 0;
        int now = want - Stepped; Stepped = want; return now;
    }
}

/// <summary>The pointer thrown left and right quickly.</summary>
public sealed class Shake(int turns = 4, double distance = 120, double within = 900)
{
    double? _last; double _from; int _sign; List<double> _times = [];

    public bool Move(double x, double time)
    {
        if (_last is not { } last) { _last = _from = x; return false; }
        int sign = Math.Sign(x - last);
        if (sign != 0 && sign != _sign)
        {
            if (_sign != 0 && Math.Abs(last - _from) >= distance) _times.Add(time); else _times = [];
            _sign = sign; _from = last;
        }
        _last = x; _times.RemoveAll(t => time - t > within);
        if (_times.Count < turns) return false;
        _last = null; _sign = 0; _from = 0; _times = []; return true;
    }
}

public readonly record struct Area(double X, double Y, double Width, double Height);

public static class Screen
{
    /// <summary>The corner of a monitor a point is in, or null.</summary>
    public static string? CornerAt(Area m, double x, double y, double size = 2)
    {
        var v = y < m.Y + size ? "top" : y >= m.Y + m.Height - size ? "bottom" : null;
        var h = x < m.X + size ? "left" : x >= m.X + m.Width - size ? "right" : null;
        return v != null && h != null ? $"{v}-{h}" : null;
    }
    public static bool AtEdge(Area m, double x, double y) => x <= m.X || y <= m.Y || x >= m.X + m.Width - 1 || y >= m.Y + m.Height - 1;

    static readonly string[] Corners = ["top-left", "top-right", "bottom-left", "bottom-right"];
    /// <summary>The ID of a touchpad corner with the keys held: T01–T04, Ctrl T05–T08, Shift T09, Alt T10.</summary>
    public static string CornerId(string corner, bool ctrl = false, bool shift = false, bool alt = false) =>
        shift ? "T09" : alt ? "T10" : $"T{Array.IndexOf(Corners, corner) + (ctrl ? 5 : 1):00}";
}
