using System.Windows;
using System.Windows.Threading;
using Gestures;

namespace LaptopGestures;

public partial class App : Application
{
    Tray? _tray; Touchpad? _pad; SettingsWindow? _window; Settings _settings = null!;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        bool first = AppHost.Start("LaptopGestures", Open);
        if (e.Args.Contains("--restore-touchpad")) { AppHost.Try("restore Windows' gestures", () => WindowsGestures.GiveBack(Settings.Load())); Shutdown(); return; }      // from the uninstaller
        if (!first) { Shutdown(); return; }
        Adw.Look.Install(); _settings = Settings.Load();
        var desktop = new Desktop(Dispatcher); var engine = new Engine(desktop) { SwipesTaken = WindowsGestures.Swipes, TapsTaken = WindowsGestures.Taps };
        _tray = AppHost.AddTray("Laptop Gestures", Open, ("Settings", Open), ("-", () => { }), ("Quit", Quit));
        desktop.Notify = (title, text, click) => _tray.Notify(title, text, click);
        engine.Fired += (id, action) => AppHost.Log($"{id}: {(action.StartsWith("cmd:") ? "cmd" : action)}");

        if (Array.IndexOf(e.Args, "--do") is >= 0 and var d && d + 1 < e.Args.Length)      // tries one action, for tests: --do panel
        {
            var parts = e.Args[d + 1].Split('@'); Dispatcher.BeginInvoke(DispatcherPriority.Background, () => desktop.Run(parts[0], parts.ElementAtOrDefault(1)));
            return;
        }

        double edge = _settings.EdgeSize; _pad = new Touchpad(edge);
        void Load() { engine.Bindings = _settings.Bindings; engine.SwipeDistance = _settings.SwipeDistance; engine.CornerDelay = _settings.CornerDelay; if (_settings.EdgeSize != edge) _pad.Edge = edge = _settings.EdgeSize; }
        Load(); _settings.Changed += Load;
        _pad.Seen += engine.OnSeen; _pad.Multi += engine.OnMulti;
        if (!_pad.Found) AppHost.Log("touchpad: none found");
        AppHost.Log($"Windows keeps: swipes of 3 {WindowsGestures.Swipes(3)}, of 4 {WindowsGestures.Swipes(4)}, taps of 3 {WindowsGestures.Taps(3)}, of 4 {WindowsGestures.Taps(4)}; structures {(Touchpad.LayoutsRight ? "right" : "WRONG")}");
        Pointer(engine);
        if (!e.Args.Contains("--tray")) Open();
        if (Array.IndexOf(e.Args, "--page") is >= 0 and var i && i + 1 < e.Args.Length && int.TryParse(e.Args[i + 1], out int page)) _window!.Visible = page;
    }

    /// <summary>Follows the pointer: closely while it moves, now and then while it rests.</summary>
    static void Pointer(Engine engine)
    {
        var last = new Native.POINT { X = int.MinValue }; double moved = 0; bool idle = false;
        var t = new DispatcherTimer(DispatcherPriority.Input) { Interval = TimeSpan.FromMilliseconds(100) };
        t.Tick += (_, _) =>
        {
            double now = Touchpad.Now * 1000;
            if (Native.GetCursorPos(out var p) && (p.X != last.X || p.Y != last.Y))
            {
                last = p; moved = now; var m = Native.MonitorAt(Native.MonitorFromPoint(p, 2)).Monitor;
                engine.OnPointer(new(m.L, m.T, m.W, m.H), p.X, p.Y, now);
            }
            var pace = TimeSpan.FromMilliseconds(now - moved < 1000 ? 20 : 100); if (t.Interval != pace) t.Interval = pace;
            bool away = Native.IdleMs > 5 * 60 * 1000; if (away && !idle) engine.OnIdle(); idle = away;
        };
        t.Start();
    }

    void Open()
    {
        if (_pad == null) return;
        if (_window == null) { _window = new SettingsWindow(_settings, _pad); _window.Closed += (_, _) => _window = null; _window.Show(); }
        if (_window.WindowState == WindowState.Minimized) _window.WindowState = WindowState.Normal;
        _window.Activate();
    }

    void Quit()
    {
        if (_window is { Unsaved: true } w) { Open(); w.Leave(End); } else End();
    }
    void End() { _tray?.Dispose(); _pad?.Dispose(); Shutdown(); }
}
