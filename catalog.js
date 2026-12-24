// The one table everything is built from: settings window, engine and README.
//
// how:  'touchpad'  finger positions, read by helper/touchpad.py
//       'gesture'   GNOME's own touchpad gesture events
//       'pointer'   the pointer's position on the screen
//       'native'    GNOME or the app in front already does this; nothing to assign
// def:  the action when you haven't chosen one ('off' = does nothing)
// hint: the action from the original list, for rows that start off
//
// sides: how the settings window divides a page; rows left out go under `rest`

const row = (id, event, how, def, note = '', hint = '') => ({id, event, how, def, note, hint});

export const GROUPS = [
    {title: 'Slides', about: 'Slide one finger along an edge of the touchpad, or tap the bottom edge.', sides: [
        ['Left', ['S03', 'S04']],
        ['Right', ['S01', 'S02']],
        ['Top', ['S05', 'S06']],
        ['Bottom', ['S07', 'S08', 'S09', 'S10', 'S11']],
    ], rows: [
        row('S01', 'Right edge, slide up', 'touchpad', 'volume-up', 'Keeps going as you slide'),
        row('S02', 'Right edge, slide down', 'touchpad', 'volume-down', 'Keeps going as you slide'),
        row('S03', 'Left edge, slide up', 'touchpad', 'brightness-up', 'Keeps going as you slide'),
        row('S04', 'Left edge, slide down', 'touchpad', 'brightness-down', 'Keeps going as you slide'),
        row('S05', 'Top edge, slide right', 'touchpad', 'keyboard-light-up', 'Keeps going as you slide'),
        row('S06', 'Top edge, slide left', 'touchpad', 'keyboard-light-down', 'Keeps going as you slide'),
        row('S07', 'Bottom edge, swipe right', 'touchpad', 'media-next', 'One track per swipe, or a few seconds in a single video'),
        row('S08', 'Bottom edge, swipe left', 'touchpad', 'media-previous', 'One track per swipe, or a few seconds in a single video'),
        row('S09', 'Bottom edge, tap left third', 'touchpad', 'media-previous', 'Also clicks what the pointer is on; a video still ends up right'),
        row('S10', 'Bottom edge, tap middle third', 'touchpad', 'media-play', 'Also clicks what the pointer is on; a video still ends up right'),
        row('S11', 'Bottom edge, tap right third', 'touchpad', 'media-next', 'Also clicks what the pointer is on; a video still ends up right'),
    ]},
    {title: 'Edges', about: 'Edges of the touchpad itself, not of the screen.', rest: 'Any edge', sides: [
        ['Left', ['E01', 'E02', 'E09']],
        ['Right', ['E03', 'E04', 'E10']],
        ['Top', ['E05', 'E06', 'E11']],
        ['Bottom', ['E07', 'E08', 'E12']],
    ], rows: [
        row('E01', 'Swipe from left edge', 'touchpad', 'back'),
        row('E02', 'Swipe to left edge', 'touchpad', 'off', 'Off at first: quick pointer moves look the same', 'forward'),
        row('E03', 'Swipe from right edge', 'touchpad', 'forward'),
        row('E04', 'Swipe to right edge', 'touchpad', 'off', 'Off at first: quick pointer moves look the same', 'back'),
        row('E05', 'Swipe from top edge', 'touchpad', 'notifications'),
        row('E06', 'Swipe to top edge', 'touchpad', 'off', 'Off at first: quick pointer moves look the same', 'overview'),
        row('E07', 'Swipe from bottom edge', 'touchpad', 'app-grid'),
        row('E08', 'Swipe to bottom edge', 'touchpad', 'off', 'Off at first: quick pointer moves look the same', 'show-desktop'),
        row('E09', 'Hold at left edge', 'touchpad', 'panel', 'One finger: keep still for a second, then lift'),
        row('E10', 'Hold at right edge', 'touchpad', 'calendar', 'GNOME has no widgets; this opens the calendar, weather and clocks'),
        row('E11', 'Hold at top edge', 'touchpad', 'quick-settings', 'One finger: keep still for a second, then lift'),
        row('E12', 'Hold at bottom edge', 'touchpad', 'dock', 'One finger: keep still for a second, then lift'),
        row('E13', 'Double swipe from edge', 'touchpad', 'off', 'Same edge twice. When on, single edge swipes wait 0.35 s', 'workspace-next'),
        row('E14', 'Edge swipe and hold', 'touchpad', 'off', 'Off at first: pointing and then resting looks the same', 'panel'),
        row('E15', 'Edge-to-edge swipe', 'touchpad', 'switch-app', 'From one edge right across to the opposite one'),
    ]},
    {title: 'Corners', about: 'Tap a corner of the touchpad with one finger. A quick tap also clicks what the pointer is on; rest for a third of a second and it does not.', rest: 'Any corner', sides: [
        ['Top left', ['T01', 'T05']],
        ['Top right', ['T02', 'T06']],
        ['Bottom left', ['T03', 'T07']],
        ['Bottom right', ['T04', 'T08']],
    ], rows: [
        row('T01', 'Top-left', 'touchpad', 'overview'),
        row('T02', 'Top-right', 'touchpad', 'quick-note'),
        row('T03', 'Bottom-left', 'touchpad', 'screensaver'),
        row('T04', 'Bottom-right', 'touchpad', 'show-desktop'),
        row('T05', 'Top-left + Ctrl', 'touchpad', 'app-windows', 'Hold Ctrl and tap'),
        row('T06', 'Top-right + Ctrl', 'touchpad', 'notifications', 'Hold Ctrl and tap'),
        row('T07', 'Bottom-left + Ctrl', 'touchpad', 'lock', 'Hold Ctrl and tap'),
        row('T08', 'Bottom-right + Ctrl', 'touchpad', 'display-sleep', 'Hold Ctrl and tap'),
        row('T09', 'Any corner + Shift', 'touchpad', 'app:org.gnome.Nautilus.desktop', 'Hold Shift and tap'),
        row('T10', 'Any corner + Alt', 'touchpad', 'key:Print', 'Hold Alt and tap'),
    ]},
    {title: 'Multi-touch', about: '', rest: 'Other', sides: [
        ['Left', ['G14', 'G21']],
        ['Right', ['G15', 'G22']],
        ['Top', ['G12', 'G19']],
        ['Bottom', ['G13', 'G20']],
    ], rows: [
        row('G01', 'One-finger tap', 'native', 'Select'),
        row('G02', 'One-finger double tap', 'native', 'Double-click'),
        row('G03', 'One-finger drag', 'native', 'Drag: tap, then touch again and move'),
        row('G04', 'Two-finger tap', 'native', 'Right-click'),
        row('G05', 'Two-finger swipe up', 'native', 'Scroll'),
        row('G06', 'Two-finger swipe down', 'native', 'Scroll'),
        row('G07', 'Two-finger swipe left', 'native', 'Scroll'),
        row('G08', 'Two-finger swipe right', 'native', 'Scroll'),
        row('G09', 'Two-finger pinch in', 'native', 'Zoom out, in apps that support it'),
        row('G10', 'Two-finger spread', 'native', 'Zoom in, in apps that support it'),
        row('G11', 'Two-finger rotate', 'native', 'Rotate, in apps that support it'),
        row('G12', 'Three-finger swipe up', 'gesture', 'overview', 'Again in the overview: all apps'),
        row('G13', 'Three-finger swipe down', 'gesture', 'app-windows', 'In the overview: close it'),
        row('G14', 'Three-finger swipe left', 'gesture', 'workspace-prev', 'Follows your fingers'),
        row('G15', 'Three-finger swipe right', 'gesture', 'workspace-next', 'Follows your fingers'),
        row('G16', 'Three-finger drag', 'gesture', 'move-window', 'Rest three fingers for a moment, then move'),
        row('G17', 'Four-finger pinch in', 'gesture', 'app-grid'),
        row('G18', 'Four-finger spread', 'gesture', 'show-desktop'),
        row('G19', 'Four-finger swipe up', 'gesture', 'overview'),
        row('G20', 'Four-finger swipe down', 'gesture', 'app-windows'),
        row('G21', 'Four-finger swipe left', 'gesture', 'workspace-prev', 'Keep going to pass several'),
        row('G22', 'Four-finger swipe right', 'gesture', 'workspace-next', 'Keep going to pass several'),
    ]},
    {title: 'Clicks', about: 'This touchpad has no pressure sensor, so a long press of the button stands in for a force click.', rows: [
        row('P01', 'Single click', 'native', 'Select'),
        row('P02', 'Double click', 'native', 'Open'),
        row('P03', 'Long press of the button (for force click)', 'touchpad', 'lookup', 'Looks up the selected word: double-click it and keep the second click down'),
        row('P04', 'Longer press, 1.5 s (for deep press)', 'touchpad', 'preview', 'Files app only, and needs the gnome-sushi package'),
        row('P05', 'Click and hold', 'native', 'Drag'),
        row('P06', 'Two-finger click', 'native', 'Context menu'),
        row('P07', 'Three-finger tap', 'touchpad', 'off', 'Off at first: apps also see a middle click, which can paste', 'lookup'),
        row('P08', 'Click and drag', 'native', 'Move object'),
        row('P09', 'Tap and hold', 'touchpad', 'off', 'Off at first: a resting finger looks the same', 'right-click'),
        row('P10', 'Secondary click', 'native', 'Context menu'),
    ]},
    {title: 'Pointer', about: '', rows: [
        row('M01', 'Pointer enters screen edge', 'pointer', 'off', 'Noticed, but has no action of its own'),
        row('M02', 'Pointer leaves screen edge', 'pointer', 'off', 'Noticed, but has no action of its own'),
        row('M03', 'Pointer enters screen corner', 'pointer', 'off', 'Noticed, but has no action of its own'),
        row('M04', 'Pointer movement', 'native', 'Moves the pointer'),
        row('M05', 'Fast pointer movement', 'native', 'Pointer acceleration'),
        row('M06', 'Slow pointer movement', 'native', 'Pointer acceleration'),
        row('M07', 'Pointer idle for 5 minutes', 'pointer', 'off', 'Off at first: GNOME already blanks the screen', 'screensaver'),
        row('M08', 'Pointer hover', 'native', 'Tooltips, shown by apps'),
        row('M09', 'Pointer shake', 'pointer', 'locate-pointer'),
        row('M10', 'Pointer dwell', 'pointer', 'off', 'Off at first: it fires whenever the pointer rests', 'locate-pointer'),
    ]},
    {title: 'Advanced', about: '', rows: [
        row('A01', 'Continuous swipe', 'native', 'Part of the workspace swipes'),
        row('A02', 'Swipe with acceleration', 'native', 'Part of the three-finger workspace swipe'),
        row('A03', 'Swipe with deceleration', 'native', "GNOME's animation settles smoothly"),
        row('A04', 'Gesture reversal', 'native', 'Turning back past the start does the opposite'),
        row('A05', 'Gesture cancellation', 'native', 'Going back to the start does nothing'),
        row('A06', 'Gesture timeout', 'native', 'A swipe that takes over 2 s does nothing'),
        row('A07', 'Simultaneous gestures', 'native', 'The one with most fingers wins, the rest are dropped'),
        row('A08', 'Edge + pinch', 'touchpad', 'zoom', 'Keep one finger at the left, right or top edge and move another away or closer'),
        row('A09', 'Edge + hold', 'touchpad', 'quick-settings', 'Two fingers at the left, right or top edge: keep still for a second, then lift'),
        row('A10', 'Three-finger hold', 'gesture', 'task-manager', 'Keep still for 0.7 s, then lift'),
        row('A11', 'Four-finger tap', 'touchpad', 'key:Print'),
        row('A12', 'Five-finger pinch', 'touchpad', 'minimize-all'),
    ]},
];

export const ACTIONS = [
    ['off', 'Off'],
    ['volume-up', 'Volume up'],
    ['volume-down', 'Volume down'],
    ['brightness-up', 'Screen brighter'],
    ['brightness-down', 'Screen dimmer'],
    ['keyboard-light-up', 'Keyboard light up'],
    ['keyboard-light-down', 'Keyboard light down'],
    ['media-previous', 'Previous track, or back a few seconds'],
    ['media-play', 'Play or pause'],
    ['media-next', 'Next track, or forward a few seconds'],
    ['back', 'Go back'],
    ['forward', 'Go forward'],
    ['overview', 'Overview'],
    ['app-windows', "This app's windows"],
    ['app-grid', 'All apps'],
    ['show-desktop', 'Show desktop'],
    ['minimize-all', 'Minimize all windows'],
    ['notifications', 'Notifications'],
    ['calendar', 'Calendar, weather and clocks'],
    ['quick-settings', 'Quick settings'],
    ['panel', 'Quick-access panel'],
    ['dock', 'Dock'],
    ['switch-app', 'Previous app'],
    ['workspace-prev', 'Previous workspace'],
    ['workspace-next', 'Next workspace'],
    ['quick-note', 'Quick note'],
    ['task-manager', 'System monitor'],
    ['lookup', 'Look up selected word'],
    ['preview', 'Preview selected file'],
    ['right-click', 'Right-click'],
    ['locate-pointer', 'Show where the pointer is'],
    ['zoom', 'Zoom the screen'],
    ['screensaver', 'Blank with lock-screen clock'],
    ['lock', 'Lock screen'],
    ['display-sleep', 'Turn the display off'],
    ['key:', 'Press a shortcut…'],
    ['app:', 'Open an app…'],
    ['cmd:', 'Run a command…'],
];

export const ROWS = GROUPS.flatMap(g => g.rows);
const BY_ID = new Map(ROWS.map(r => [r.id, r]));

/** The action for an event: what the user chose, or the default. */
export function actionFor(id, bindings = {}) {
    const r = BY_ID.get(id);
    if (!r || r.how === 'native')
        return 'off';
    if (id === 'G16')
        return bindings[id] === 'off' ? 'off' : r.def;
    return bindings[id] ?? r.def;
}
