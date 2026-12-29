using System.Diagnostics;
using System.IO;
using System.Management;
using System.Windows.Automation;
using System.Windows.Threading;
using Gestures;

namespace LaptopGestures;

/// <summary>Everything a gesture can do. The Windows version of actions.js.</summary>
public sealed class Desktop(Dispatcher ui) : IDesktop
{
    static readonly bool Eleven = Environment.OSVersion.Version.Build >= 22000;
    readonly Dictionary<string, DispatcherTimer> _timers = [];
    readonly QuickPanel _panel = new();
    /// <summary>Shows a message next to the clock: title, text, and what a click does.</summary>
    public Action<string, string, Action?> Notify { get; set; } = (_, _, _) => { };

    public void Timer(string name, int ms, Action? run)
    {
        if (_timers.Remove(name, out var old)) old.Stop();
        if (run == null) return;
        var t = new DispatcherTimer(DispatcherPriority.Input, ui) { Interval = TimeSpan.FromMilliseconds(ms) };
        t.Tick += (_, _) => { t.Stop(); if (_timers.GetValueOrDefault(name) == t) _timers.Remove(name); run(); };
        _timers[name] = t; t.Start();
    }

    static bool Down(int vk) => Native.GetAsyncKeyState(vk) < 0;
    public (bool Ctrl, bool Shift, bool Alt) Keys => (Down(0x11), Down(0x10), Down(0x12));
    public bool ButtonDown => Down(1) || Down(2) || Down(4);

    // ------------------------------------------------------------ running

    public void Run(string action, string? detail) => AppHost.Try(action, () => Do(action, detail));

    public async void RunTap(string action)
    {
        if (action is not ("media-play" or "media-next" or "media-previous")) { Run(action, null); return; }
        bool toggle = action == "media-play"; Func<Task>? settle = null;
        try { settle = await Media.AfterClick(toggle); } catch (Exception e) { AppHost.Log($"could not ask the media player: {e.Message}"); }
        if (!toggle || settle == null) Run(action, null);
        // The click is over about 0.2 s after the tap, and the page needs a moment to say so
        if (settle != null) Timer("settle", 500, async () => { try { await settle(); } catch (Exception e) { AppHost.Log($"could not ask the media player: {e.Message}"); } });
    }

    async void Skip(bool forward)
    {
        bool jumped = false;
        try { jumped = await Media.JumpInstead(forward); } catch (Exception e) { AppHost.Log($"could not ask the media player: {e.Message}"); }
        if (!jumped) Keyboard.Press(forward ? (ushort)0xB0 : (ushort)0xB1);
    }

    void Do(string action, string? detail)
    {
        const ushort Win = Keyboard.Win, Ctrl = Keyboard.Ctrl, Alt = Keyboard.Alt;
        int colon = action.IndexOf(':'); var value = colon < 0 ? "" : action[(colon + 1)..];
        switch (colon < 0 ? action : action[..(colon + 1)])
        {
            case "off": break;
            case "volume-up": Keyboard.Press(0xAF); break;
            case "volume-down": Keyboard.Press(0xAE); break;
            case "brightness-up": Dim(5); break;
            case "brightness-down": Dim(-5); break;
            case "media-play": Keyboard.Press(0xB3); break;
            case "media-next": Skip(true); break;
            case "media-previous": Skip(false); break;
            case "back": if (OverviewOpen) CloseOverview(); else Navigate(0x25); break;
            case "forward": Navigate(0x27); break;
            case "overview": Keyboard.Press(Win, 0x09); break;
            case "app-windows": if (OverviewOpen) CloseOverview(); else AppWindows.Toggle(Notify); break;
            case "app-grid": Keyboard.Press(Win); break;
            case "show-desktop": Keyboard.Press(Win, 'D'); break;
            case "minimize-all": Keyboard.Press(Win, 'M'); break;
            case "notifications": Keyboard.Press(Win, Eleven ? 'N' : 'A'); break;
            case "calendar": if (Eleven) Keyboard.Press(Win, 'N'); else Keyboard.Press(Win, Alt, 'D'); break;
            case "quick-settings": Keyboard.Press(Win, 'A'); break;
            case "panel": _panel.Toggle(detail == "right", a => Run(a, null)); break;
            case "dock": Keyboard.Press(Win, 'T'); break;
            case "switch-app": SwitchApp(); break;
            case "workspace-prev": Keyboard.Press(Win, Ctrl, 0x25); break;
            case "workspace-next": Keyboard.Press(Win, Ctrl, 0x27); break;
            case "quick-note": QuickNote(); break;
            case "task-manager": Open("taskmgr.exe"); break;
            case "lookup": Task.Run(LookUp); break;
            case "preview": if (Native.Class(Native.GetForegroundWindow()) is "CabinetWClass") Keyboard.Press(Alt, 'P'); break;
            case "right-click": Keyboard.RightClick(); break;
            case "locate-pointer": Ripple.At(); break;
            case "zoom": Zoom(detail); break;
            case "screensaver": ClockScreen.Open(); break;
            case "lock": Native.LockWorkStation(); break;
            // A moment for the fingers to leave the touchpad, or it would wake up at once
            case "display-sleep": Timer("sleep", 700, () => Native.PostMessage(0xFFFF, 0x0112, 0xF170, 2)); break;
            case "key:": if (Keyboard.Parse(value) is { } keys) Keyboard.Press(keys); else Notify("Laptop Gestures", $"“{value}” isn't a shortcut. Example: <Ctrl><Alt>t", null); break;
            case "app:": Open(value); break;
            case "cmd:": Process.Start(new ProcessStartInfo("cmd.exe", $"/d /s /c \"{value}\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) })?.Dispose(); break;
            default: AppHost.Log($"unknown action {action}"); break;
        }
    }

    void Open(string app)
    {
        // Store apps go by an ID with an exclamation mark, such as Microsoft.WindowsCalculator_8wekyb3d8bbwe!App
        if (!AppHost.Open(app.Contains('!') && !app.Contains('\\') ? @"shell:AppsFolder\" + app : app)) Notify("Laptop Gestures", $"There's no app called {app}", null);
    }

    static readonly string[] Terminals = ["WindowsTerminal", "conhost", "cmd", "powershell", "pwsh", "mintty", "alacritty", "wezterm-gui", "putty"];
    static void Navigate(ushort arrow)
    {
        var w = Native.GetForegroundWindow();       // Alt+arrows mean something else in a terminal
        if (w != 0 && Native.Class(w) != "ConsoleWindowClass" && !Terminals.Contains(Native.Program(w), StringComparer.OrdinalIgnoreCase)) Keyboard.Press(Keyboard.Alt, arrow);
    }

    // ------------------------------------------------------------ Task View and windows

    public bool OverviewOpen => Native.Class(Native.GetForegroundWindow()) is "XamlExplorerHostIslandWindow" or "MultitaskingViewFrame";
    public void CloseOverview() => Keyboard.Press(0x1B);
    public void ShowApps() => Keyboard.Press(Keyboard.Win);

    static void SwitchApp()
    {
        var all = Native.Windows(); if (all.Count == 0) return;
        var front = Native.GetForegroundWindow(); var now = Native.App(all.Contains(front) ? front : all[0]);
        if (all.FirstOrDefault(w => Native.App(w) != now && !Native.IsIconic(w)) is var next and not 0) Native.Activate(next);
    }

    nint _held; double _x, _y;
    public bool GrabWindow()
    {
        _held = Native.GetForegroundWindow();
        if (!Native.Windows().Contains(_held) || !Native.IsZoomed(_held) && Fullscreen(_held)) { _held = 0; return false; }
        if (Native.IsZoomed(_held)) Native.ShowWindow(_held, 9);
        Native.GetWindowRect(_held, out var r); (_x, _y) = (r.L, r.T); return true;
    }
    static bool Fullscreen(nint h) { Native.GetWindowRect(h, out var r); var m = Native.MonitorAt(Native.MonitorFromWindow(h, 2)).Monitor; return r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B; }
    public void MoveWindow(double dx, double dy)
    {
        if (_held == 0 || !Native.IsWindow(_held)) return;
        // The pointer speeds up when the fingers do; a plain factor comes close to that
        double speed = Math.Clamp(Math.Sqrt(dx * dx + dy * dy) / 4, 1, 3);
        _x += dx * speed; _y += dy * speed;
        Native.SetWindowPos(_held, 0, (int)Math.Round(_x), (int)Math.Round(_y), 0, 0, 0x4015);      // size, order and focus stay; without waiting for it
    }
    public void DropWindow() => _held = 0;

    // ------------------------------------------------------------ screen

    int _dim, _dimming;
    /// <summary>Asking takes a while, so steps that come meanwhile are added up.</summary>
    void Dim(int by)
    {
        Interlocked.Add(ref _dim, by);
        if (Interlocked.Exchange(ref _dimming, 1) == 1) return;
        Task.Run(() =>
        {
            try
            {
                while (Interlocked.Exchange(ref _dim, 0) is var step and not 0)
                {
                    using var ask = new ManagementObjectSearcher(@"root\wmi", "SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active = TRUE");
                    int now = ask.Get().Cast<ManagementBaseObject>().Select(o => (int)(byte)o["CurrentBrightness"]).First();
                    using var set = new ManagementObjectSearcher(@"root\wmi", "SELECT * FROM WmiMonitorBrightnessMethods WHERE Active = TRUE");
                    foreach (ManagementObject o in set.Get()) using (o) o.InvokeMethod("WmiSetBrightness", [0u, (byte)Math.Clamp(now + step, 0, 100)]);
                }
            }
            catch (Exception e) { AppHost.Log($"brightness: {e.Message}"); }
            finally { _dimming = 0; }
        });
    }

    int _zoom;
    void Zoom(string? way)
    {
        if (way == "in") { _zoom = Math.Min(_zoom + 1, 9); Keyboard.Press(Keyboard.Win, 0xBB); }
        else if (way == "out") { if (_zoom > 0) _zoom--; if (_zoom == 0) Keyboard.Press(Keyboard.Win, 0x1B); else Keyboard.Press(Keyboard.Win, 0xBD); }
        else if (Process.GetProcessesByName("Magnify").Length > 0) { _zoom = 0; Keyboard.Press(Keyboard.Win, 0x1B); }
        else { _zoom = 1; Keyboard.Press(Keyboard.Win, 0xBB); }
    }

    // ------------------------------------------------------------ apps

    static void QuickNote()
    {
        var file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Quick Note.txt");
        if (!File.Exists(file)) File.WriteAllText(file, "");
        AppHost.Open(file);
    }

    /// <summary>The selected word, asked from the app itself so the clipboard stays as it is. Nothing leaves the computer until the message is clicked.</summary>
    void LookUp()
    {
        string word;
        try
        {
            var at = AutomationElement.FocusedElement; object? pattern = null;
            for (int i = 0; at != null && i < 6 && !at.TryGetCurrentPattern(TextPattern.Pattern, out pattern); i++) at = TreeWalker.ControlViewWalker.GetParent(at);
            if (pattern is not TextPattern text) { AppHost.Log("look up: this app doesn't say what is selected"); return; }
            word = string.Concat(text.GetSelection().Select(r => r.GetText(80))).Trim();
        }
        catch (Exception e) when (e is ElementNotAvailableException or InvalidOperationException or System.Runtime.InteropServices.COMException or TimeoutException) { AppHost.Log($"look up: {e.Message}"); return; }
        if (word.Length is 0 or > 60 || word.Contains('\n') || word.Contains('\r')) return;
        ui.BeginInvoke(() => Notify(word, "Look this up on Wiktionary? Click here.", () => AppHost.Open($"https://en.wiktionary.org/w/index.php?search={Uri.EscapeDataString(word)}")));
    }
}
