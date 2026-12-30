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
    static readonly Dictionary<string, string> Needs = new() { ["key:"] = "shortcut", ["app:"] = "app", ["cmd:"] = "command" };
    static readonly Dictionary<string, string> Names = Catalog.Actions.ToDictionary(a => a.Id, a => a.Name);

    /// <summary>What is changed here waits in it until "Save changes"; the gestures don't see it before.</summary>
    sealed class Draft
    {
        readonly Settings _s;
        public Dictionary<string, string> Bindings = []; public double EdgeSize; public int SwipeDistance, CornerDelay;
        /// <summary>The line of text of each gesture, by what is typed in it.</summary>
        public readonly Dictionary<(string Id, string Kind), (Page Page, EntryRow Entry, string Event)> Entries = [];
        public Action? Refresh, Status, Edited, Save;

        public Draft(Settings s) { _s = s; Take(s); }
        public void Take(Settings from) { Bindings = new(from.Bindings); EdgeSize = from.EdgeSize; SwipeDistance = from.SwipeDistance; CornerDelay = from.CornerDelay; }
        public void Undo() => Take(_s);
        public bool Changed => EdgeSize != _s.EdgeSize || SwipeDistance != _s.SwipeDistance || CornerDelay != _s.CornerDelay
            || Bindings.Count != _s.Bindings.Count || Bindings.Any(b => _s.Bindings.GetValueOrDefault(b.Key) != b.Value);
        public bool Give() { _s.Bindings = new(Bindings); _s.EdgeSize = EdgeSize; _s.SwipeDistance = SwipeDistance; _s.CornerDelay = CornerDelay; return _s.Save(); }
        /// <summary>Only what differs from the default is kept.</summary>
        public void Put(string id, string value) { if (value == Default(id)) Bindings.Remove(id); else Bindings[id] = value; }
        static string Default(string id) => Catalog.Groups.SelectMany(g => g.Rows).FirstOrDefault(r => r.Id == id)?.Def ?? "";
    }

    readonly Draft _draft; readonly DockPanel _bar = new(); readonly TextBlock _says; readonly StackPanel _buttons;
    readonly DispatcherTimer _soon = new() { Interval = TimeSpan.FromSeconds(3) };

    public SettingsWindow(Settings s, Touchpad pad) : this(s, pad, new Draft(s)) { }
    SettingsWindow(Settings s, Touchpad pad, Draft draft) : base("Laptop Gestures", Pages(s, pad, draft), 760, 720)
    {
        Icon = BitmapFrame.Create(new Uri("pack://application:,,,/app.ico"));
        _draft = draft; draft.Edited = Bar; draft.Save = () => Save();
        _says = new TextBlock { FontSize = Look.Size, TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center };
        var save = new Button { Content = "Save changes", Margin = new Thickness(6, 0, 0, 0) }.Styled("button.suggested"); save.Click += (_, _) => Save();
        var discard = new Button { Content = "Discard" }.Styled("button"); discard.Click += (_, _) => Discard();
        _buttons = new StackPanel { Orientation = Orientation.Horizontal, Children = { discard, save } }; DockPanel.SetDock(_buttons, Dock.Right);
        _bar.MinHeight = 34; _bar.Children.Add(_buttons); _bar.Children.Add(_says);
        _soon.Tick += (_, _) => Bar();

        void Refresh() => draft.Refresh?.Invoke();
        s.Changed += Refresh; pad.Changed += Refresh; Activated += (_, _) => draft.Status?.Invoke();        // Windows' own settings may have changed meanwhile
        Closing += (_, e) => { System.Windows.Input.Keyboard.ClearFocus(); if (draft.Changed) { e.Cancel = true; Leave(Close); } };
        Closed += (_, _) => { s.Changed -= Refresh; pad.Changed -= Refresh; _soon.Stop(); };
    }

    /// <summary>The bar with "Save changes", while there is something to save; or a message in its place for a moment.</summary>
    void Bar() => Bar(null);
    void Bar(string? message)
    {
        _soon.Stop(); if (message != null) _soon.Start();
        bool changed = _draft.Changed; _says.Text = message ?? "You have unsaved changes"; _buttons.Visibility = changed ? Visibility.Visible : Visibility.Collapsed;
        Foot = changed || message != null ? _bar : null;
    }

    /// <summary>Gives the changes to the gestures. False when something still has to be typed or the file can't be written.</summary>
    bool Save()
    {
        System.Windows.Input.Keyboard.ClearFocus();          // a number that is still being typed counts too
        foreach (var (id, value) in _draft.Bindings.ToList())
        {
            if (Hints.Keys.FirstOrDefault(value.StartsWith) is not { } kind) continue;
            var text = value[kind.Length..].Trim();
            if (text.Length == 0 && _draft.Entries.TryGetValue((id, kind), out var at))
            {
                Show(at.Page, at.Entry); Dispatcher.BeginInvoke(DispatcherPriority.Input, at.Entry.Activate);
                Bar($"Not saved: “{at.Event}” still needs its {Needs[kind]}"); return false;
            }
            _draft.Put(id, kind + text);
        }
        bool written = _draft.Give();
        Bar(written ? "Changes saved" : "The changes work now, but couldn't be written to the disk"); return written;
    }

    void Discard() { _draft.Undo(); _draft.Refresh?.Invoke(); Bar(); }

    public bool Unsaved => _draft.Changed;
    /// <summary>Runs <paramref name="then"/> once nothing is unsaved, or you don't want it saved.</summary>
    public void Leave(Action then)
    {
        if (!_draft.Changed) { then(); return; }
        // not from inside Closing, where the window can't be closed again
        Dispatcher.BeginInvoke(() => Ask("Save changes?", "Changes you don't save are lost.", ("Cancel", "", () => { }), ("Discard", "destructive", () => { Discard(); then(); }), ("Save", "accent", () => { if (Save()) then(); })));
    }

    static List<Page> Pages(Settings s, Touchpad pad, Draft draft) => [General(s, pad, draft), .. Catalog.Groups.Select((g, i) => PageOf(g, Icons[i], draft))];

    static Page General(Settings s, Touchpad pad, Draft draft)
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
        Status(); draft.Refresh += Status; draft.Status = Status;

        SpinRow Spin(string title, string subtitle, Func<double> get, Action<double> set, double min, double max, double step)
        {
            var row = new SpinRow(title, subtitle, get(), min, max, step, 0, v => { set(v); draft.Edited?.Invoke(); });
            draft.Refresh += () => { if (row.Value != get()) row.Value = get(); }; return row;
        }
        var feel = new Card("Feel", "",
            Spin("Edge width", "Millimetres for holds; swipes must start in the outer half", () => draft.EdgeSize, v => draft.EdgeSize = v, 3, 15, 1),
            Spin("Swipe distance", "How far three- and four-finger swipes must go", () => draft.SwipeDistance, v => draft.SwipeDistance = (int)v, 15, 150, 5),
            Spin("Screen corner delay", "Milliseconds the pointer must stay in a screen corner", () => draft.CornerDelay, v => draft.CornerDelay = (int)v, 0, 2000, 50),
            new SwitchRow("Start with Windows", "Gestures work only while Laptop Gestures runs", AppHost.StartsWithWindows, on => AppHost.StartsWithWindows = on));
        return new Page("General", "emblem-system", status, feel, new Card("", "", new PillButton("Reset everything", "destructive", () => { draft.Take(new Settings()); draft.Refresh?.Invoke(); draft.Edited?.Invoke(); })));
    }

    static Page PageOf(Gestures.Group g, string icon, Draft draft)
    {
        var page = new Page(g.Title, icon); var placed = g.Sides.SelectMany(x => x.Ids).ToHashSet();
        var yours = g.Rows.Where(r => r.How != How.Native).ToList(); var theirs = g.Rows.Where(r => r.How == How.Native).ToList();
        var sections = g.Sides.Select(x => (x.Title, Rows: yours.Where(r => x.Ids.Contains(r.Id)).ToList())).Append((g.Rest ?? g.Title, yours.Where(r => !placed.Contains(r.Id)).ToList()));
        if (g.About.Length > 0) page.Add(new Card("", g.About));
        foreach (var (title, rows) in sections)
        {
            if (rows.Count == 0) continue;
            var card = new Card(title); page.Add(card);
            foreach (var r in rows) foreach (var line in RowsOf(r, page, draft)) card.Add(line);
        }
        if (theirs.Count > 0) page.Add(new Card("Already part of Windows", "These work without this app, so there is nothing to choose.", [.. theirs.Select(r => new ActionRow(r.Event, r.Def))]));
        return page;
    }

    static IEnumerable<Adw.Row> RowsOf(Row r, Page page, Draft draft)
    {
        (string Id, string Name)[] actions = r.Id == "G16" ? [("off", "Off"), ("move-window", "Move the window")] : Catalog.Actions;
        var note = string.Join(". ", new[] { r.Note, r.Hint.Length > 0 ? $"Suggested: {Names[r.Hint]}" : "" }.Where(x => x.Length > 0));
        var entries = new Dictionary<string, EntryRow>(); ComboRow combo = null!;

        void Change(string value) { draft.Put(r.Id, value); Show(); draft.Edited?.Invoke(); }
        void Show()
        {
            var value = draft.Bindings.GetValueOrDefault(r.Id) ?? r.Def; var kind = Hints.Keys.FirstOrDefault(value.StartsWith);
            combo.At = Math.Max(0, Array.FindIndex(actions, a => a.Id == (kind ?? value)));
            foreach (var (k, entry) in entries) { entry.Visibility = k == kind ? Visibility.Visible : Visibility.Collapsed; if (k == kind) entry.Value = value[k.Length..]; }
        }
        combo = new ComboRow(r.Event, note, [.. actions.Select(a => a.Name)], 0, i =>
        {
            var id = actions[i].Id; bool typed = Hints.ContainsKey(id);
            Change(typed && r.Def.StartsWith(id) ? r.Def : id);
            if (typed) combo.Dispatcher.BeginInvoke(DispatcherPriority.Input, entries[id].Activate);
        });
        foreach (var (k, hint) in Hints)
        {
            entries[k] = new EntryRow(hint, "", text => Change(k + text), () => draft.Save?.Invoke()) { Visibility = Visibility.Collapsed };
            draft.Entries[(r.Id, k)] = (page, entries[k], r.Event);
        }
        Show(); draft.Refresh += Show;
        return [combo, .. entries.Values];
    }
}
