using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Adw;
using Gestures;
using Card = Adw.Group;
using Page = Adw.Page;
using Row = Gestures.Row;

namespace LaptopGestures;

/// <summary>prefs.js for Windows: the same pages, groups and rows.</summary>
public sealed class SettingsWindow : PreferencesWindow
{
    static readonly string[] Icons = ["audio-volume-high", "input-touchpad", "input-touchpad", "input-touchpad", "input-mouse", "find-location", "preferences-other"];
    static readonly Dictionary<string, string> Hints = new() { ["key:"] = "Shortcut, such as <Ctrl><Alt>t", ["app:"] = "App or file, such as calc.exe", ["cmd:"] = "Command" };
    static readonly Dictionary<string, string> Names = Catalog.Actions.ToDictionary(a => a.Id, a => a.Name);

    public SettingsWindow(Settings s, Touchpad pad) : this(s, pad, new Live()) { }
    SettingsWindow(Settings s, Touchpad pad, Live live) : base("Laptop Gestures", Pages(s, pad, live), 760, 720)
    {
        Icon = BitmapFrame.Create(new Uri("pack://application:,,,/app.ico"));
        void Refresh() => live.Refresh?.Invoke();
        s.Changed += Refresh; pad.Changed += Refresh; Activated += (_, _) => live.Status?.Invoke();        // Windows' own settings may have changed meanwhile
        Closed += (_, _) => { s.Changed -= Refresh; pad.Changed -= Refresh; live.Save?.Invoke(); };
    }
    sealed class Live { public Action? Refresh, Status, Save; }

    static List<Page> Pages(Settings s, Touchpad pad, Live live) => [General(s, pad, live), .. Catalog.Groups.Select((g, i) => PageOf(g, Icons[i], s, live))];

    static Page General(Settings s, Touchpad pad, Live live)
    {
        var status = new Card("Status");
        (bool, bool, bool)? shown = null;
        void Status()
        {
            var now = (pad.Found, WindowsGestures.Any, s.WindowsHad != null); if (now == shown) return;      // a new button would miss the click that is under way
            shown = now;
            var access = new ActionRow("Touchpad edges and corners", pad.Found ? "Working" : pad.Allowed ? "No precision touchpad found" : "Windows doesn't let this app read the touchpad");
            ActionRow three;
            Button Do(string text, Action run) { var b = new Button { Content = text }; b.SetResourceReference(StyleProperty, "adw.button"); b.Click += (_, _) => AppHost.Try(text, run); return b; }
            if (WindowsGestures.Any)
                three = new ActionRow("Three- and four-finger gestures", "Off, because Windows' own are on and both would act at once. This turns off Windows' own.", Do("Use these", () => WindowsGestures.TakeOver(s)));
            else if (s.WindowsHad != null)
                three = new ActionRow("Three- and four-finger gestures", "Working. If Windows still reacts to them too, sign out and back in.", Do("Give back to Windows", () => WindowsGestures.GiveBack(s)));
            else three = new ActionRow("Three- and four-finger gestures", "Working");
            status.Set(access, three);
        }
        Status(); live.Refresh += Status; live.Status = Status;

        // saved once the clicking pauses
        var soon = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) }; void Now() { if (!soon.IsEnabled) return; soon.Stop(); s.Save(); }
        soon.Tick += (_, _) => Now(); live.Save = Now;
        SpinRow Spin(string title, string subtitle, Func<double> get, Action<double> set, double min, double max, double step)
        {
            var row = new SpinRow(title, subtitle, get(), min, max, step, 0, v => { set(v); soon.Stop(); soon.Start(); });
            live.Refresh += () => { if (!soon.IsEnabled && row.Value != get()) row.Value = get(); }; return row;
        }
        var feel = new Card("Feel", "",
            Spin("Edge width", "Millimetres for holds; swipes must start in the outer half", () => s.EdgeSize, v => s.EdgeSize = v, 3, 15, 1),
            Spin("Swipe distance", "How far three- and four-finger swipes must go", () => s.SwipeDistance, v => s.SwipeDistance = (int)v, 15, 150, 5),
            Spin("Screen corner delay", "Milliseconds the pointer must stay in a screen corner", () => s.CornerDelay, v => s.CornerDelay = (int)v, 0, 2000, 50),
            new SwitchRow("Start with Windows", "Gestures work only while Laptop Gestures runs", AppHost.StartsWithWindows, on => AppHost.StartsWithWindows = on));
        return new Page("General", "emblem-system", status, feel, new Card("", "", new PillButton("Reset everything", "destructive", () => { soon.Stop(); s.Reset(); })));
    }

    static Page PageOf(Gestures.Group g, string icon, Settings s, Live live)
    {
        var page = new Page(g.Title, icon); var placed = g.Sides.SelectMany(x => x.Ids).ToHashSet();
        var yours = g.Rows.Where(r => r.How != How.Native).ToList(); var theirs = g.Rows.Where(r => r.How == How.Native).ToList();
        var sections = g.Sides.Select(x => (x.Title, Rows: yours.Where(r => x.Ids.Contains(r.Id)).ToList())).Append((g.Rest ?? g.Title, yours.Where(r => !placed.Contains(r.Id)).ToList()));
        if (g.About.Length > 0) page.Add(new Card("", g.About));
        foreach (var (title, rows) in sections)
        {
            if (rows.Count == 0) continue;
            var card = new Card(title); page.Add(card);
            foreach (var r in rows) foreach (var line in RowsOf(r, s, live)) card.Add(line);
        }
        if (theirs.Count > 0) page.Add(new Card("Already part of Windows", "These work without this app, so there is nothing to choose.", [.. theirs.Select(r => new ActionRow(r.Event, r.Def))]));
        return page;
    }

    static IEnumerable<Adw.Row> RowsOf(Row r, Settings s, Live live)
    {
        (string Id, string Name)[] actions = r.Id == "G16" ? [("off", "Off"), ("move-window", "Move the window")] : Catalog.Actions;
        var note = string.Join(". ", new[] { r.Note, r.Hint.Length > 0 ? $"Suggested: {Names[r.Hint]}" : "" }.Where(x => x.Length > 0));
        var entries = Hints.ToDictionary(h => h.Key, h => (EntryRow?)null); ComboRow combo = null!;
        string? waiting = null;         // "Press a shortcut…" was picked, but not which

        void Save(string value) { waiting = null; if (value == r.Def) s.Bindings.Remove(r.Id); else s.Bindings[r.Id] = value; s.Save(); }
        string Value() => s.Bindings.GetValueOrDefault(r.Id) ?? r.Def;
        void Show()
        {
            var value = Value(); var kind = waiting ?? Hints.Keys.FirstOrDefault(value.StartsWith);
            combo.At = Math.Max(0, Array.FindIndex(actions, a => a.Id == (kind ?? value)));
            foreach (var (k, entry) in entries) { entry!.Visibility = k == kind ? Visibility.Visible : Visibility.Collapsed; if (k == kind && waiting == null) entry.Value = value[k.Length..]; }
        }
        combo = new ComboRow(r.Event, note, [.. actions.Select(a => a.Name)], 0, i =>
        {
            var id = actions[i].Id;
            if (!Hints.ContainsKey(id)) { Save(id); return; }
            if (r.Def.StartsWith(id)) { Save(r.Def); return; }
            if (Value().StartsWith(id)) { waiting = null; Show(); return; }
            waiting = id; entries[id]!.Value = ""; Show();      // wait for the text before saving: an empty shortcut does nothing
            combo.Dispatcher.BeginInvoke(DispatcherPriority.Input, entries[id]!.Activate);
        });
        foreach (var (k, hint) in Hints) entries[k] = new EntryRow(hint, "", text => Save(text.Length > 0 ? k + text : "off")) { Visibility = Visibility.Collapsed };
        Show(); live.Refresh += Show;
        return [combo, .. entries.Values.Select(x => x!)];
    }
}
