// dotnet run -c Release --project tests/Gestures.Tests
using System.Globalization;
using Gestures;

int failed = 0, passed = 0;
void Is(string what, object? got, object? want) { if (Equals(got, want)) passed++; else { failed++; Console.WriteLine($"FAIL {what}: got {got ?? "null"}, wanted {want ?? "null"}"); } }
double Num(string s) => double.Parse(s, CultureInfo.InvariantCulture);
string Names(IEnumerable<Seen> all) => string.Join(' ', all.Select(s => s.Detail == null ? s.Id : $"{s.Id}:{s.Detail}"));

// ---- one and two fingers: the same answers as the Linux version, frame by frame
{
    Recogniser? r = null; int trace = 0, bad = 0;
    foreach (var line in File.ReadLines(Path.Combine(AppContext.BaseDirectory, "traces.txt")))
    {
        if (line[0] == '=') { var size = line.Split(' '); r = new(Num(size[1]), Num(size[2])); trace++; continue; }
        var halves = line.Split("=>"); var part = halves[0].Split(' ', StringSplitOptions.RemoveEmptyEntries); double t = Num(part[0]);
        List<Seen> got;
        if (part[1] == "tick") got = r!.Tick(t);
        else
        {
            var points = new Dictionary<int, Gestures.Point>();
            foreach (var p in part[2..]) { var n = p.Split(','); points[int.Parse(n[0])] = new(Num(n[1]), Num(n[2])); }
            got = r!.Frame(t, points, part[1] switch { "down" => true, "up" => false, _ => null });
        }
        if (Names(got) != halves[1].Trim() && bad++ < 5) Is($"trace {trace}, {line}", Names(got), halves[1].Trim());
    }
    Is("traces that differ from Linux", bad, 0); Is("traces read", trace > 400, true);
}

// ---- swipes, shake, corners and the table (tests/test_logic.js)
string? Swiped((double, double)[] moves, double time = 200) { var s = new Swipe(40); s.Begin(0); foreach (var (x, y) in moves) s.Update(x, y); return s.End(time); }
Is("events", Catalog.Rows.Length, 90); Is("IDs are unique", Catalog.Rows.Select(r => r.Id).Distinct().Count(), 90);
var known = Catalog.Actions.Select(a => a.Id).ToHashSet();
foreach (var r in Catalog.Rows.Where(r => r.How != How.Native))
{
    var name = r.Def.Contains(':') ? r.Def[..(r.Def.IndexOf(':') + 1)] : r.Def;
    Is($"{r.Id} has a real action", known.Contains(name) || name == "move-window", true); Is($"{r.Id} has a real hint", r.Hint == "" || known.Contains(r.Hint), true);
}
foreach (var g in Catalog.Groups)
{
    var ids = g.Sides.SelectMany(s => s.Ids).ToList(); var yours = g.Rows.Where(r => r.How != How.Native).Select(r => r.Id).ToList();
    Is($"{g.Title}: no row on two sides", ids.Distinct().Count(), ids.Count); Is($"{g.Title}: sides hold its own rows", ids.Except(yours).Count(), 0);
    if (ids.Count > 0) Is($"{g.Title}: leftovers have a heading", ids.Count == yours.Count || g.Rest != null, true);
}
Is("no GNOME words", Catalog.Rows.Any(r => (r.Note + r.Def + r.Event).Contains("GNOME")), false);
Is("default", Catalog.ActionFor("E01"), "back"); Is("chosen", Catalog.ActionFor("E01", new Dictionary<string, string> { ["E01"] = "off" }), "off");
Is("native", Catalog.ActionFor("G01"), "off"); Is("unknown", Catalog.ActionFor("X1"), "off");
Is("left", Swiped([(-30, 2), (-30, 2)]), "left"); Is("up", Swiped([(3, -50)]), "up"); Is("too short", Swiped([(20, 0)]), null);
Is("cancelled by going back", Swiped([(80, 0), (-75, 0)]), null); Is("reversed", Swiped([(50, 0), (-120, 0)]), "left"); Is("timed out", Swiped([(80, 0)], 2500), null);
{
    var s = new Swipe(40); s.Begin(0);
    Is("steps, and back again", string.Join(',', new double[] { 30, 20, 100, 50, -4, 4, -200, -90 }.Select(dx => { s.Update(dx, 0); return s.Steps(150); })), "0,1,0,1,0,0,-2,-1");
    var v = new Swipe(40); v.Begin(0); v.Update(50, 90); Is("vertical takes no steps", v.Steps(150), 0);
    foreach (var (far, want) in new[] { (300, 1), (400, 1), (-400, -1), (900, 3) })
    { var w = new Swipe(40); w.Begin(0); int sum = 0; for (int i = 0; i < 20; i++) { w.Update(far / 20.0, 0); sum += w.Steps(Swipe.WorkspaceStride); } Is($"a {far} swipe", sum, want); }
}
{
    var shake = new Shake(); int hits = 0;
    for (int i = 0, t = 0; i < 6; i++) for (int k = 0; k <= 5; k++, t += 20) hits += shake.Move(i % 2 == 1 ? 300 - k * 60 : k * 60, t) ? 1 : 0;
    Is("shake", hits, 1); hits = 0;
    for (int i = 0; i < 300; i++) hits += shake.Move(500 + 400 * Math.Sin(i / 25.0), i * 20) ? 1 : 0;
    Is("slow back and forth is no shake", hits, 0); hits = 0;
    for (int i = 0; i < 100; i++) hits += shake.Move(500 + i % 2 * 10, i * 20) ? 1 : 0;
    Is("trembling is no shake", hits, 0);
}
var m = new Area(0, 0, 1920, 1080);
Is("corner", Screen.CornerAt(m, 1919, 1079), "bottom-right"); Is("edge is no corner", Screen.CornerAt(m, 0, 500), null);
Is("T03", Screen.CornerId("bottom-left"), "T03"); Is("T08", Screen.CornerId("bottom-right", ctrl: true), "T08"); Is("T09", Screen.CornerId("top-left", shift: true), "T09"); Is("T10", Screen.CornerId("top-left", alt: true), "T10");

// ---- three and more fingers, from finger positions all the way to the action
Is("a swipe distance of 40 is about 4 mm", Math.Round(40 / MultiFinger.UnitsPerMm, 1), 3.8);
// path: where the middle of the hand is and how wide it is spread, at a time
List<string> Hand(int n, Func<double, (double X, double Y, double Spread)> path, double took, Dictionary<string, string>? bindings = null, Desk? desk = null, bool swipesTaken = false, bool tapsTaken = false, double stagger = 0.012)
{
    desk ??= new(); var engine = new Engine(desk) { Bindings = bindings ?? [], SwipesTaken = _ => swipesTaken, TapsTaken = _ => tapsTaken };
    var fired = new List<string>(); engine.Fired += (id, _) => fired.Add(id);
    var one = new Recogniser(113, 78); var many = new MultiFinger();
    for (double t = 0; t < took + 0.4; t += 0.008)
    {
        var points = new Dictionary<int, Gestures.Point>();
        for (int i = 0; i < n; i++)
            if (t >= i * stagger && t <= took + i * stagger)        // they neither land nor lift all at once
            { var (x, y, spread) = path(Math.Min(t, took)); double a = Math.PI * 2 * i / n; points[i] = new(x + spread * Math.Cos(a), y + spread * Math.Sin(a)); }
        foreach (var e in many.Frame(t, points).Concat(many.Tick(t))) engine.OnMulti(e, t * 1000);
        foreach (var e in one.Frame(t, points)) engine.OnSeen(e);
        desk.Now = t * 1000; desk.RunTimers();
    }
    return fired;
}
string All(List<string> l) => string.Join(' ', l);
Func<double, (double, double, double)> Line(double dx, double dy, double took, double rest = 0) => t => { double k = Math.Clamp((t - rest) / (took - rest), 0, 1); return (56 + dx * k, 39 + dy * k, 14); };
foreach (var (n, up, down, left, right) in new[] { (3, "G12", "G13", "G14", "G15"), (4, "G19", "G20", "G21", "G22") })
{
    Is($"{n} up", All(Hand(n, Line(0, -20, .25), .25)), up); Is($"{n} down", All(Hand(n, Line(0, 20, .25), .25)), down);
    Is($"{n} left", All(Hand(n, Line(-20, 1, .25), .25)), left); Is($"{n} right", All(Hand(n, Line(20, 1, .25), .25)), right);
    Is($"{n}, left to Windows", All(Hand(n, Line(0, -20, .25), .25, swipesTaken: true)), "");
}
Is("a long four-finger swipe passes several", All(Hand(4, Line(50, 0, .5), .5)), "G22 G22");
Is("four fingers, there and back", All(Hand(4, t => (56 + 25 * Math.Sin(Math.PI * t / .5), 39, 14), .5, stagger: 0)), "G22 G21");
Is("four pinch in", All(Hand(4, t => (56, 39, 24 - 14 * Math.Min(1, t / .3)), .3)), "G17"); Is("four spread", All(Hand(4, t => (56, 39, 12 + 14 * Math.Min(1, t / .3)), .3)), "G18");
Is("three pinched do nothing", All(Hand(3, t => (56, 39, 24 - 14 * Math.Min(1, t / .3)), .3)), "");
Is("five pinch", All(Hand(5, t => (56, 39, 26 - 16 * Math.Min(1, t / .3)), .3)), "A12");
Is("three held", All(Hand(3, _ => (56, 39, 14), 1.1)), "A10"); Is("three held too briefly", All(Hand(3, _ => (56, 39, 14), .5)), "");
Is("four tap", All(Hand(4, _ => (56, 39, 14), .1)), "A11"); Is("four tap, left to Windows", All(Hand(4, _ => (56, 39, 14), .1, tapsTaken: true)), "");
Is("three tap is off at first", All(Hand(3, _ => (56, 39, 14), .1)), ""); Is("three tap", All(Hand(3, _ => (56, 39, 14), .1, new() { ["P07"] = "lookup" })), "P07");
Is("two fingers scroll in peace", All(Hand(2, Line(0, -30, .3), .3)), "");
{
    var d = new Desk(); var fired = Hand(3, Line(20, 0, .9, .6), .9, desk: d);
    Is("rest, then move: the window", $"{All(fired)}|{d.Grabbed}|{d.Dropped}|{Math.Round(d.Dx / MultiFinger.UnitsPerMm)}", "|1|1|20");
    d = new(); fired = Hand(3, Line(20, 0, .9, .6), .9, new() { ["G16"] = "off" }, d); Is("or a swipe when that's off", $"{All(fired)}|{d.Grabbed}", "G15|0");
    d = new() { OverviewOpen = true }; Hand(3, Line(0, 20, .25), .25, desk: d); Is("down closes Task View", d.Log, "close"); d = new() { OverviewOpen = true }; Hand(3, Line(0, -20, .25), .25, desk: d); Is("up again: all apps", d.Log, "apps");
}

// ---- keys held, double swipes and taps
{
    (Desk D, Engine E) New(Dictionary<string, string>? b = null) { var d = new Desk(); return (d, new Engine(d) { Bindings = b ?? [] }); }
    var (d, e) = New(); e.OnSeen(new("T01", "top-left")); d.Keys = (true, false, false); e.OnSeen(new("T03", "bottom-left")); d.Keys = (false, false, true); e.OnSeen(new("T04", "bottom-right")); Is("corners", d.Log, "overview lock key:<Super><Shift>s");
    (d, e) = New(); e.OnSeen(new("E01", "left")); Is("a single swipe is at once", d.Log, "back");
    (d, e) = New(new() { ["E13"] = "workspace-next" }); e.OnSeen(new("E01", "left")); Is("unless a second may follow", d.Log, ""); d.Now = 400; d.RunTimers(); Is("then it comes later", d.Log, "back");
    e.OnSeen(new("E01", "left")); e.OnSeen(new("E01", "left")); d.Now = 2000; d.RunTimers(); Is("twice", d.Log, "back workspace-next");
    (d, e) = New(); e.OnSeen(new("S10")); e.OnSeen(new("S01")); Is("taps also click", d.Log, "tap:media-play volume-up");
    (d, e) = New(new() { ["M03"] = "lock" }); e.OnPointer(m, 0, 0, 0); e.OnPointer(m, 50, 50, 10); d.Now = 999; d.RunTimers(); Is("passing a corner", d.Log, ""); e.OnPointer(m, 0, 0, 1000); d.Now = 2000; d.RunTimers(); Is("resting in a corner", d.Log, "lock");
}

// ---- the touchpad's reports put together
{
    var f = new Frames(); var button = false;
    Contact C(int id, double x, bool tip = true, bool finger = true) => new(id, tip, finger, x, 10);
    var a = f.Add(1, [C(1, 5)], button); Is("one finger, one report", a?.Points.Count, 1);
    Is("two reports: wait for the second", f.Add(3, [C(1, 5), C(2, 20)], button), null); a = f.Add(0, [C(3, 40), C(9, 99)], button); Is("then all three, and no leftovers", a is { } x3 ? string.Join(',', x3.Points.Keys) : null, "1,2,3");
    a = f.Add(2, [C(1, 5, tip: false), C(2, 20)], button); Is("a lifted finger", a?.Points.Count, 1); a = f.Add(2, [C(1, 5, finger: false), C(2, 20)], button); Is("a palm", a?.Points.Count, 1);
    a = f.Add(1, [C(2, 20)], true); Is("button down", a?.Button, true); a = f.Add(1, [C(2, 20)], true); Is("still down is no news", a?.Button, null); a = f.Add(1, [C(2, 20, tip: false)], false); Is("up, and the last finger", $"{a?.Button} {a?.Points.Count}", "False 0");
    f.Add(3, [C(1, 5)], false); a = f.Add(1, [C(4, 7)], false); Is("a lost report doesn't mix two frames", a is { } l ? string.Join(',', l.Points.Keys) : null, "4");
    Is("0.01 inch units", Math.Round(Frames.Millimetres(0, 400, 0x13, -2), 1), 101.6); Is("0.01 cm units, as a nibble", Math.Round(Frames.Millimetres(0, 1130, 0x11, 0xE), 1), 113.0); Is("0.001 cm", Math.Round(Frames.Millimetres(0, 7800, 0x11, 0xD), 1), 78.0); Is("no unit", Frames.Millimetres(0, 400, 0, 0), 0.0);
}

Console.WriteLine(failed > 0 ? $"{failed} failed" : $"all {passed} passed"); return failed > 0 ? 1 : 0;

sealed class Desk : IDesktop
{
    readonly List<string> _log = []; readonly Dictionary<string, (double At, Action Run)> _timers = [];
    public string Log => string.Join(' ', _log);
    public double Now, Dx; public int Grabbed, Dropped;
    public void Run(string action, string? detail) => _log.Add(action);
    public void RunTap(string action) => _log.Add("tap:" + action);
    public bool OverviewOpen { get; set; }
    public void CloseOverview() => _log.Add("close");
    public void ShowApps() => _log.Add("apps");
    public (bool, bool, bool) Keys { get; set; }
    public bool ButtonDown => false;
    public bool GrabWindow() { Grabbed++; return true; }
    public void MoveWindow(double dx, double dy) => Dx += dx;
    public void DropWindow() => Dropped++;
    public void Timer(string name, int ms, Action? run) { if (run == null) _timers.Remove(name); else _timers[name] = (Now + ms, run); }
    public void RunTimers() { foreach (var (k, t) in _timers.ToList()) if (Now >= t.At) { _timers.Remove(k); t.Run(); } }
    (bool Ctrl, bool Shift, bool Alt) IDesktop.Keys => Keys;
}
