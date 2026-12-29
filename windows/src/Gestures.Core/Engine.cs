namespace Gestures;

/// <summary>What the engine needs from Windows.</summary>
public interface IDesktop
{
    void Run(string action, string? detail);
    /// <summary>An action from a tap on the touchpad, which Windows turns into a click as well.</summary>
    void RunTap(string action);
    bool OverviewOpen { get; }
    void CloseOverview();
    void ShowApps();
    (bool Ctrl, bool Shift, bool Alt) Keys { get; }
    bool ButtonDown { get; }
    bool GrabWindow();
    void MoveWindow(double dx, double dy);
    void DropWindow();
    /// <summary>Runs something later on the same thread. Starting the same name again starts over; null stops it.</summary>
    void Timer(string name, int ms, Action? run);
}

/// <summary>Decides what each gesture does. A port of extension.js. All calls come from one thread.</summary>
public sealed class Engine(IDesktop desktop)
{
    static readonly Dictionary<(int, string), string> Swipes = new()
    {
        [(3, "up")] = "G12", [(3, "down")] = "G13", [(3, "left")] = "G14", [(3, "right")] = "G15",
        [(4, "up")] = "G19", [(4, "down")] = "G20", [(4, "left")] = "G21", [(4, "right")] = "G22",
    };

    public IReadOnlyDictionary<string, string> Bindings { get; set; } = new Dictionary<string, string>();
    public double SwipeDistance { get; set; } = 40;
    public int CornerDelay { get; set; } = 250;
    /// <summary>Windows uses swipes (or taps) of this many fingers itself, so they're left to it.</summary>
    public Func<int, bool> SwipesTaken { get; set; } = _ => false;
    public Func<int, bool> TapsTaken { get; set; } = _ => false;
    public event Action<string, string>? Fired;

    (int Fingers, double Time, double Held, double Until)? _hold;
    Swipe? _swipe; int _swiping;
    double? _pinch;
    bool _dragging, _onEdge, _doubleWaits;
    string? _corner, _lastEdge;
    readonly Shake _shake = new();

    string ActionOf(string id) => Catalog.ActionFor(id, Bindings);

    void Fire(string id, string? detail = null)
    {
        var action = ActionOf(id);
        if (action == "off") return;
        Fired?.Invoke(id, action); desktop.Run(action, detail);
    }

    // ------------------------------------------------- three and four fingers (time in milliseconds)

    public void OnMulti(Multi m, double time)
    {
        if (SwipesTaken(m.Fingers)) { if (m.Phase == Phase.Begin) DropWindow(); return; }
        if (m.Kind == Kind.Hold) OnHold(m, time); else if (m.Kind == Kind.Pinch) OnPinch(m); else OnSwipe(m, time);
    }

    void OnHold(Multi m, double time)
    {
        if (m.Phase == Phase.Begin) { _hold = (m.Fingers, time, 0, 0); return; }
        if (_hold is not { } h) return;
        double held = time - h.Time;
        if (m.Phase == Phase.End) { _hold = null; if (m.Fingers == 3 && held >= 700) Fire("A10"); }
        else if (m.Phase == Phase.Cancel) _hold = h with { Held = held, Until = time + 100 };       // it's turning into a swipe or a pinch
    }

    void OnSwipe(Multi m, double time)
    {
        if (m.Phase == Phase.Begin)
        {
            bool rested = _hold is { Held: >= 300 } h && time <= h.Until;
            _hold = null; DropWindow();
            if (m.Fingers == 3 && rested && ActionOf("G16") != "off") _dragging = desktop.GrabWindow();
            _swipe = new Swipe(SwipeDistance); _swipe.Begin(time); _swiping = m.Fingers;
            return;
        }
        if (_dragging) { if (m.Phase == Phase.Update) desktop.MoveWindow(m.Dx, m.Dy); else DropWindow(); return; }
        if (_swipe is not { } s || _swiping != m.Fingers) return;
        if (m.Phase == Phase.Update)
        {
            s.Update(m.Dx, m.Dy);
            if (m.Fingers == 4 && KeepsGoing)
                for (int n = s.Steps(Swipe.WorkspaceStride); n != 0; n -= Math.Sign(n)) Fire(n < 0 ? "G21" : "G22");
            return;
        }
        _swipe = null;
        var way = m.Phase == Phase.End ? s.End(time) : null;
        if (way == null || s.Stepped != 0 || m.Fingers == 4 && way is "left" or "right" && KeepsGoing) return;
        if (Swipes.TryGetValue((m.Fingers, way), out var id)) FireSwipe(id, way);
    }

    /// <summary>Up and down mean something else while Task View is open.</summary>
    void FireSwipe(string id, string way)
    {
        bool open = way is "up" or "down" && desktop.OverviewOpen;
        if (open && way == "down") desktop.CloseOverview();
        else if (open && ActionOf(id) == "overview") desktop.ShowApps();
        else Fire(id);
    }

    bool KeepsGoing => (ActionOf("G21"), ActionOf("G22")) is ("workspace-prev", "workspace-next") or ("workspace-next", "workspace-prev");

    void OnPinch(Multi m)
    {
        if (m.Phase == Phase.Begin) { _hold = null; _pinch = 1; }
        else if (m.Phase == Phase.Update && _pinch != null) _pinch = m.Scale;
        else if (_pinch is { } final)
        {
            _pinch = null;
            if (m.Phase != Phase.End || m.Fingers != 4) return;
            if (final < 0.75) Fire("G17"); else if (final > 1.3) Fire("G18");
        }
    }

    void DropWindow() { if (_dragging) desktop.DropWindow(); _dragging = false; _swipe = null; }

    // ------------------------------------------------- the pointer

    public void OnPointer(Area monitor, double x, double y, double time)
    {
        if (_shake.Move(x, time)) Fire("M09");
        desktop.Timer("dwell", 1500, ActionOf("M10") != "off" ? () => Fire("M10") : null);
        bool edge = Screen.AtEdge(monitor, x, y);
        if (edge != _onEdge) { _onEdge = edge; Fire(edge ? "M01" : "M02"); }
        var corner = Screen.CornerAt(monitor, x, y);
        if (corner == _corner) return;
        _corner = corner;
        desktop.Timer("corner", CornerDelay, corner != null && !desktop.ButtonDown ? () => Fire("M03") : null);
    }

    public void OnIdle() => Fire("M07");

    // ------------------------------------------------- the touchpad

    public void OnSeen(Seen s)
    {
        switch (s.Id)
        {
            case "five": _pinch = null; _swipe = null; _hold = null; return;        // not the four-finger gesture it looked like
            case "P07" when TapsTaken(3): case "A11" when TapsTaken(4): return;
            case "S09" or "S10" or "S11":
                if (ActionOf(s.Id) is not "off" and var tap) { Fired?.Invoke(s.Id, tap); desktop.RunTap(tap); }
                return;
            case "T01" or "T02" or "T03" or "T04":
                var k = desktop.Keys; Fire(Screen.CornerId(s.Detail!, k.Ctrl, k.Shift, k.Alt), s.Detail); return;
            case "E01" or "E03" or "E05" or "E07" when ActionOf("E13") != "off":
                if (_doubleWaits && _lastEdge == s.Id) { _doubleWaits = false; desktop.Timer("double", 0, null); Fire("E13", s.Detail); return; }
                _lastEdge = s.Id; _doubleWaits = true;
                desktop.Timer("double", 350, () => { _doubleWaits = false; Fire(s.Id, s.Detail); });
                return;
            default: Fire(s.Id, s.Detail); return;
        }
    }
}
