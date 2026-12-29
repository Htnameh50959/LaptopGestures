namespace Gestures;

public enum How { Touchpad, Gesture, Pointer, Native }

/// <param name="Def">The action when you haven't chosen one; for native rows, what it does.</param>
/// <param name="Hint">The action from the original list, for rows that start off.</param>
public sealed record Row(string Id, string Event, How How, string Def, string Note = "", string Hint = "");
public sealed record Group(string Title, string About, Row[] Rows, (string Title, string[] Ids)[] Sides, string? Rest = null);

/// <summary>The one table everything is built from. It follows catalog.js; what differs on Windows is in the notes.</summary>
public static class Catalog
{
    public static readonly Group[] Groups =
    [
        new("Slides", "Slide one finger along an edge of the touchpad, or tap the bottom edge.",
        [
            new("S01", "Right edge, slide up", How.Touchpad, "volume-up", "Keeps going as you slide"),
            new("S02", "Right edge, slide down", How.Touchpad, "volume-down", "Keeps going as you slide"),
            new("S03", "Left edge, slide up", How.Touchpad, "brightness-up", "Keeps going as you slide"),
            new("S04", "Left edge, slide down", How.Touchpad, "brightness-down", "Keeps going as you slide"),
            new("S05", "Top edge, slide right", How.Touchpad, "off", "Windows gives apps no way to change the keyboard light"),
            new("S06", "Top edge, slide left", How.Touchpad, "off", "Windows gives apps no way to change the keyboard light"),
            new("S07", "Bottom edge, swipe right", How.Touchpad, "media-next", "One track per swipe, or a few seconds in a single video"),
            new("S08", "Bottom edge, swipe left", How.Touchpad, "media-previous", "One track per swipe, or a few seconds in a single video"),
            new("S09", "Bottom edge, tap left third", How.Touchpad, "media-previous", "Also clicks what the pointer is on; a video still ends up right"),
            new("S10", "Bottom edge, tap middle third", How.Touchpad, "media-play", "Also clicks what the pointer is on; a video still ends up right"),
            new("S11", "Bottom edge, tap right third", How.Touchpad, "media-next", "Also clicks what the pointer is on; a video still ends up right"),
        ],
        [("Left", ["S03", "S04"]), ("Right", ["S01", "S02"]), ("Top", ["S05", "S06"]), ("Bottom", ["S07", "S08", "S09", "S10", "S11"])]),
        new("Edges", "Edges of the touchpad itself, not of the screen.",
        [
            new("E01", "Swipe from left edge", How.Touchpad, "back"),
            new("E02", "Swipe to left edge", How.Touchpad, "off", "Off at first: quick pointer moves look the same", "forward"),
            new("E03", "Swipe from right edge", How.Touchpad, "forward"),
            new("E04", "Swipe to right edge", How.Touchpad, "off", "Off at first: quick pointer moves look the same", "back"),
            new("E05", "Swipe from top edge", How.Touchpad, "notifications"),
            new("E06", "Swipe to top edge", How.Touchpad, "off", "Off at first: quick pointer moves look the same", "overview"),
            new("E07", "Swipe from bottom edge", How.Touchpad, "app-grid"),
            new("E08", "Swipe to bottom edge", How.Touchpad, "off", "Off at first: quick pointer moves look the same", "show-desktop"),
            new("E09", "Hold at left edge", How.Touchpad, "panel", "One finger: keep still for a second, then lift"),
            new("E10", "Hold at right edge", How.Touchpad, "calendar", "One finger: keep still for a second, then lift"),
            new("E11", "Hold at top edge", How.Touchpad, "quick-settings", "One finger: keep still for a second, then lift"),
            new("E12", "Hold at bottom edge", How.Touchpad, "dock", "One finger: keep still for a second, then lift"),
            new("E13", "Double swipe from edge", How.Touchpad, "off", "Same edge twice. When on, single edge swipes wait 0.35 s", "workspace-next"),
            new("E14", "Edge swipe and hold", How.Touchpad, "off", "Off at first: pointing and then resting looks the same", "panel"),
            new("E15", "Edge-to-edge swipe", How.Touchpad, "switch-app", "From one edge right across to the opposite one"),
        ],
        [("Left", ["E01", "E02", "E09"]), ("Right", ["E03", "E04", "E10"]), ("Top", ["E05", "E06", "E11"]), ("Bottom", ["E07", "E08", "E12"])], "Any edge"),
        new("Corners", "Tap a corner of the touchpad with one finger. A quick tap also clicks what the pointer is on; rest for a third of a second and it does not.",
        [
            new("T01", "Top-left", How.Touchpad, "overview"),
            new("T02", "Top-right", How.Touchpad, "quick-note"),
            new("T03", "Bottom-left", How.Touchpad, "screensaver"),
            new("T04", "Bottom-right", How.Touchpad, "show-desktop"),
            new("T05", "Top-left + Ctrl", How.Touchpad, "app-windows", "Hold Ctrl and tap"),
            new("T06", "Top-right + Ctrl", How.Touchpad, "notifications", "Hold Ctrl and tap"),
            new("T07", "Bottom-left + Ctrl", How.Touchpad, "lock", "Hold Ctrl and tap"),
            new("T08", "Bottom-right + Ctrl", How.Touchpad, "display-sleep", "Hold Ctrl and tap"),
            new("T09", "Any corner + Shift", How.Touchpad, "app:explorer.exe", "Hold Shift and tap"),
            new("T10", "Any corner + Alt", How.Touchpad, "key:<Super><Shift>s", "Hold Alt and tap"),
        ],
        [("Top left", ["T01", "T05"]), ("Top right", ["T02", "T06"]), ("Bottom left", ["T03", "T07"]), ("Bottom right", ["T04", "T08"])], "Any corner"),
        new("Multi-touch", "",
        [
            new("G01", "One-finger tap", How.Native, "Select"),
            new("G02", "One-finger double tap", How.Native, "Double-click"),
            new("G03", "One-finger drag", How.Native, "Drag: tap, then touch again and move"),
            new("G04", "Two-finger tap", How.Native, "Right-click"),
            new("G05", "Two-finger swipe up", How.Native, "Scroll"),
            new("G06", "Two-finger swipe down", How.Native, "Scroll"),
            new("G07", "Two-finger swipe left", How.Native, "Scroll"),
            new("G08", "Two-finger swipe right", How.Native, "Scroll"),
            new("G09", "Two-finger pinch in", How.Native, "Zoom out, in apps that support it"),
            new("G10", "Two-finger spread", How.Native, "Zoom in, in apps that support it"),
            new("G11", "Two-finger rotate", How.Native, "Rotate, in apps that support it"),
            new("G12", "Three-finger swipe up", How.Gesture, "overview", "Again in Task View: all apps"),
            new("G13", "Three-finger swipe down", How.Gesture, "app-windows", "In Task View: close it"),
            new("G14", "Three-finger swipe left", How.Gesture, "workspace-prev"),
            new("G15", "Three-finger swipe right", How.Gesture, "workspace-next"),
            new("G16", "Three-finger drag", How.Gesture, "move-window", "Rest three fingers for a moment, then move"),
            new("G17", "Four-finger pinch in", How.Gesture, "app-grid"),
            new("G18", "Four-finger spread", How.Gesture, "show-desktop"),
            new("G19", "Four-finger swipe up", How.Gesture, "overview"),
            new("G20", "Four-finger swipe down", How.Gesture, "app-windows"),
            new("G21", "Four-finger swipe left", How.Gesture, "workspace-prev", "Keep going to pass several"),
            new("G22", "Four-finger swipe right", How.Gesture, "workspace-next", "Keep going to pass several"),
        ],
        [("Left", ["G14", "G21"]), ("Right", ["G15", "G22"]), ("Top", ["G12", "G19"]), ("Bottom", ["G13", "G20"])], "Other"),
        new("Clicks", "This touchpad has no pressure sensor, so a long press of the button stands in for a force click.",
        [
            new("P01", "Single click", How.Native, "Select"),
            new("P02", "Double click", How.Native, "Open"),
            new("P03", "Long press of the button (for force click)", How.Touchpad, "lookup", "Looks up the selected word: double-click it and keep the second click down"),
            new("P04", "Longer press, 1.5 s (for deep press)", How.Touchpad, "preview", "File Explorer only: shows or hides the preview pane"),
            new("P05", "Click and hold", How.Native, "Drag"),
            new("P06", "Two-finger click", How.Native, "Context menu"),
            new("P07", "Three-finger tap", How.Touchpad, "off", "Off at first: apps also see a middle click, which can paste", "lookup"),
            new("P08", "Click and drag", How.Native, "Move object"),
            new("P09", "Tap and hold", How.Touchpad, "off", "Off at first: a resting finger looks the same", "right-click"),
            new("P10", "Secondary click", How.Native, "Context menu"),
        ],
        []),
        new("Pointer", "",
        [
            new("M01", "Pointer enters screen edge", How.Pointer, "off", "Noticed, but has no action of its own"),
            new("M02", "Pointer leaves screen edge", How.Pointer, "off", "Noticed, but has no action of its own"),
            new("M03", "Pointer enters screen corner", How.Pointer, "off", "Noticed, but has no action of its own"),
            new("M04", "Pointer movement", How.Native, "Moves the pointer"),
            new("M05", "Fast pointer movement", How.Native, "Pointer acceleration"),
            new("M06", "Slow pointer movement", How.Native, "Pointer acceleration"),
            new("M07", "Pointer idle for 5 minutes", How.Pointer, "off", "Off at first: Windows already blanks the screen", "screensaver"),
            new("M08", "Pointer hover", How.Native, "Tooltips, shown by apps"),
            new("M09", "Pointer shake", How.Pointer, "locate-pointer"),
            new("M10", "Pointer dwell", How.Pointer, "off", "Off at first: it fires whenever the pointer rests", "locate-pointer"),
        ],
        []),
        new("Advanced", "",
        [
            new("A01", "Continuous swipe", How.Native, "Part of the desktop swipes"),
            new("A02", "Swipe with acceleration", How.Native, "Part of the pointer and scrolling"),
            new("A03", "Swipe with deceleration", How.Native, "Scrolling settles smoothly"),
            new("A04", "Gesture reversal", How.Native, "Turning back past the start does the opposite"),
            new("A05", "Gesture cancellation", How.Native, "Going back to the start does nothing"),
            new("A06", "Gesture timeout", How.Native, "A swipe that takes over 2 s does nothing"),
            new("A07", "Simultaneous gestures", How.Native, "The one with most fingers wins, the rest are dropped"),
            new("A08", "Edge + pinch", How.Touchpad, "zoom", "Keep one finger at the left, right or top edge and move another away or closer"),
            new("A09", "Edge + hold", How.Touchpad, "quick-settings", "Two fingers at the left, right or top edge: keep still for a second, then lift"),
            new("A10", "Three-finger hold", How.Gesture, "task-manager", "Keep still for 0.7 s, then lift"),
            new("A11", "Four-finger tap", How.Touchpad, "key:<Super><Shift>s"),
            new("A12", "Five-finger pinch", How.Touchpad, "minimize-all"),
        ],
        []),
    ];

    public static readonly (string Id, string Name)[] Actions =
    [
        ("off", "Off"),
        ("volume-up", "Volume up"),
        ("volume-down", "Volume down"),
        ("brightness-up", "Screen brighter"),
        ("brightness-down", "Screen dimmer"),
        ("media-previous", "Previous track, or back a few seconds"),
        ("media-play", "Play or pause"),
        ("media-next", "Next track, or forward a few seconds"),
        ("back", "Go back"),
        ("forward", "Go forward"),
        ("overview", "Task View"),
        ("app-windows", "This app's windows"),
        ("app-grid", "Start menu"),
        ("show-desktop", "Show desktop"),
        ("minimize-all", "Minimize all windows"),
        ("notifications", "Notifications"),
        ("calendar", "Calendar"),
        ("quick-settings", "Quick settings"),
        ("panel", "Quick-access panel"),
        ("dock", "Taskbar"),
        ("switch-app", "Previous app"),
        ("workspace-prev", "Previous desktop"),
        ("workspace-next", "Next desktop"),
        ("quick-note", "Quick note"),
        ("task-manager", "Task Manager"),
        ("lookup", "Look up selected word"),
        ("preview", "Preview pane"),
        ("right-click", "Right-click"),
        ("locate-pointer", "Show where the pointer is"),
        ("zoom", "Zoom the screen"),
        ("screensaver", "Blank with lock-screen clock"),
        ("lock", "Lock screen"),
        ("display-sleep", "Turn the display off"),
        ("key:", "Press a shortcut…"),
        ("app:", "Open an app…"),
        ("cmd:", "Run a command…"),
    ];

    public static readonly Row[] Rows = [.. Groups.SelectMany(g => g.Rows)];
    static readonly Dictionary<string, Row> ById = Rows.ToDictionary(r => r.Id);

    /// <summary>The action for an event: what the user chose, or the default.</summary>
    public static string ActionFor(string id, IReadOnlyDictionary<string, string>? bindings = null)
    {
        if (!ById.TryGetValue(id, out var r) || r.How == How.Native) return "off";
        var chosen = bindings?.GetValueOrDefault(id);
        return id == "G16" ? chosen == "off" ? "off" : r.Def : chosen ?? r.Def;
    }
}

