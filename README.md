# Laptop Gestures

An app and GNOME Shell extension that gives the touchpad's edges and corners, multi-touch
gestures, long presses and pointer movements an action each. Slide along the touchpad's edges for
volume, brightness, keyboard light and media. You can change every one of them.

It does the most in **GNOME 46 to 50** on Wayland. Other Linux desktops have fewer actions; see
[Other desktops](#other-desktops).

**On Windows 10 or 11** there is an app with the same gestures and settings: see [windows/README.md](windows/README.md).

## Setup

| | Linux | Windows | Phone |
|---|---|---|---|
| Needs | GNOME 46 to 50; [other desktops](#other-desktops) have fewer actions | Windows 10 (2004) or 11, 64-bit, and a precision touchpad | no app of its own: [PhoneLink](https://github.com/Htnameh50959/PhoneLink)'s touchpad has these gestures |
| Download | [.deb package](https://github.com/Htnameh50959/LaptopGestures/releases/download/linux-v1.2.0/laptop-gestures_1.2.0_all.deb) | [LaptopGestures-Setup.exe](https://github.com/Htnameh50959/LaptopGestures/releases/download/windows-v1.1.0/LaptopGestures-Setup.exe) | |

### Linux (Ubuntu 24.04, Mint 22, Debian 13 and newer)

1. Download **[laptop-gestures_1.2.0_all.deb](https://github.com/Htnameh50959/LaptopGestures/releases/download/linux-v1.2.0/laptop-gestures_1.2.0_all.deb)**.
2. Open a terminal in the folder it's in and run:

   ```sh
   sudo apt install ./laptop-gestures_1.2.0_all.deb
   ```
3. Log out and back in.
4. Open **Laptop Gestures** from the app menu and choose what each gesture does.

The package also lets the person at the computer read the touchpad, which edges, corners and long presses need.

* **Update:** click **Update** in the app, or install the newer .deb.
* **Remove:** `sudo apt remove laptop-gestures`

### Windows

1. Download **[LaptopGestures-Setup.exe](https://github.com/Htnameh50959/LaptopGestures/releases/download/windows-v1.1.0/LaptopGestures-Setup.exe)** and open it.
2. If Windows shows "Windows protected your PC", click **More info → Run anyway**. The program has no paid signature.
3. Open **Laptop Gestures** from the Start menu. On **General**, click **Use these** next to *Three- and four-finger gestures*. You may have to sign out and back in once.

* **Update:** open a newer LaptopGestures-Setup.exe.
* **Remove:** Windows **Settings → Apps**.

[What is different on Windows](windows/README.md)

## Other ways to install on Linux

**One file for Windows and Linux:** [Install-LaptopGestures.cmd](https://github.com/Htnameh50959/LaptopGestures/releases/download/linux-v1.2.0/Install-LaptopGestures.cmd) finds the newest version for the computer it runs on, checks it and installs it. In Windows double-click it. In Linux (Ubuntu, Mint, Debian, GleamOS) run `bash Install-LaptopGestures.cmd` in its folder.

```bash
./install.sh
```

For gestures at the touchpad's edges and corners, four-finger taps, the five-finger pinch and long presses,
also run this once:

```bash
sudo ./setup-touchpad.sh
```

GNOME doesn't tell extensions where on the touchpad your fingers are, so a small helper reads the
touchpad directly. This command lets the person logged in at the computer read the touchpad, and
only the touchpad. It means other apps you run could read your finger positions too. The helper
stores nothing and passes on only the names of gestures.

Then log out and back in.

**Custom Touchpad Gestures** (`touchpad-gestures@alpha.com`) takes every three- and four-finger
gesture for itself. While it's on, this extension leaves those alone. To hand them over:

```bash
gnome-extensions disable touchpad-gestures@alpha.com
```

### As a .deb package (Ubuntu 24.04, Mint 22, Debian 13 and newer)

**[⬇ Download laptop-gestures_1.2.0_all.deb](https://github.com/Htnameh50959/LaptopGestures/releases/download/linux-v1.2.0/laptop-gestures_1.2.0_all.deb)**, then `sudo apt install ./laptop-gestures_1.2.0_all.deb` in the folder it's in. Or build it yourself:

```sh
packaging/build-deb.sh          # makes dist/laptop-gestures_1.2.0_all.deb
sudo apt install ./dist/laptop-gestures_1.2.0_all.deb
```

Then log out and back in. The package includes the touchpad access of `setup-touchpad.sh`, and adds the **Laptop Gestures** app to the app menu: on/off, every setting, updates and uninstall. The app asks GitHub for a newer version once a day, when you open it, and installs it when you click Update.

Installed from this folder before? Remove that copy first, or it would be used instead of the package's: `rm -r ~/.local/share/gnome-shell/extensions/laptop-gestures@hemanth`. (`./uninstall.sh` would also erase your settings.)

## Settings

Open **Laptop Gestures** in the app menu, or in GNOME:

```bash
gnome-extensions prefs laptop-gestures@hemanth
```

Each gesture can do any of the built-in actions, press a shortcut, open an app or run a command.

What you change counts once you click **Save changes** at the bottom of the window; **Discard** takes it back.

## Other desktops

There, a small program runs in the background from login (`laptop-gestures --background`) and the app
shows which gestures and actions the desktop has.

| Desktop | Tried | What it can't do |
|---|---|---|
| Cutefish (GleamOS) | GleamOS 1.2.7 | Back and forward, shortcuts of your own, notifications, quick settings, dock, quick-access panel, zoom |
| Cinnamon (X11) | 6.4 | Quick settings, dock, quick-access panel, showing only this app's windows |
| KDE Plasma (Wayland) | 6.3 | Three- and four-finger swipes and pinches: Plasma keeps those. Moving windows, shortcuts of your own |
| Xfce (X11) | 4.20 | Overview, calendar, notifications, zoom |
| Sway | 1.10 | Overview, windows, zoom. Shortcuts need `wtype` |
| Others on X11, Hyprland, Cinnamon on Wayland | not yet | |

"Tried" means in a virtual machine with a made-up touchpad, not yet by hand on a laptop.

- Pointer gestures (screen corners, shaking) are for GNOME only.
- In GleamOS, swiping between desks needs a second desk: open the overview and press + at the top.
- While Cinnamon's own gestures, Touchégg or gestures in Sway's or Hyprland's settings are on, three- and
  four-finger swipes are left to them.
- Nothing happens while the screen is locked.
- On X11 it uses `xdotool` and libwnck (`gir1.2-wnck-3.0`); the package brings them.
- Sway and Hyprland may not start programs at login by themselves: add `exec laptop-gestures --background` to their settings.

## From the phone

PhoneLink's **Remote control → Touchpad** on the phone has these gestures too. The phone sends only which gesture it
saw; what it does comes from the settings here.

## Every gesture

<!-- table -->
### Slides

Slide one finger along an edge of the touchpad, or tap the bottom edge.

| ID | Event | What it does | Notes |
|---|---|---|---|
| S01 | Right edge, slide up | Volume up | Keeps going as you slide |
| S02 | Right edge, slide down | Volume down | Keeps going as you slide |
| S03 | Left edge, slide up | Screen brighter | Keeps going as you slide |
| S04 | Left edge, slide down | Screen dimmer | Keeps going as you slide |
| S05 | Top edge, slide right | Keyboard light up | Keeps going as you slide |
| S06 | Top edge, slide left | Keyboard light down | Keeps going as you slide |
| S07 | Bottom edge, swipe right | Next track, or forward a few seconds | One track per swipe, or a few seconds in a single video |
| S08 | Bottom edge, swipe left | Previous track, or back a few seconds | One track per swipe, or a few seconds in a single video |
| S09 | Bottom edge, tap left third | Previous track, or back a few seconds | Also clicks what the pointer is on; a video still ends up right |
| S10 | Bottom edge, tap middle third | Play or pause | Also clicks what the pointer is on; a video still ends up right |
| S11 | Bottom edge, tap right third | Next track, or forward a few seconds | Also clicks what the pointer is on; a video still ends up right |

### Edges

Edges of the touchpad itself, not of the screen.

| ID | Event | What it does | Notes |
|---|---|---|---|
| E01 | Swipe from left edge | Go back |  |
| E02 | Swipe to left edge | **Off** (suggested: Go forward) | Off at first: quick pointer moves look the same |
| E03 | Swipe from right edge | Go forward |  |
| E04 | Swipe to right edge | **Off** (suggested: Go back) | Off at first: quick pointer moves look the same |
| E05 | Swipe from top edge | Notifications |  |
| E06 | Swipe to top edge | **Off** (suggested: Overview) | Off at first: quick pointer moves look the same |
| E07 | Swipe from bottom edge | All apps |  |
| E08 | Swipe to bottom edge | **Off** (suggested: Show desktop) | Off at first: quick pointer moves look the same |
| E09 | Hold at left edge | Quick-access panel | One finger: keep still for a second, then lift |
| E10 | Hold at right edge | Calendar, weather and clocks | GNOME has no widgets; this opens the calendar, weather and clocks |
| E11 | Hold at top edge | Quick settings | One finger: keep still for a second, then lift |
| E12 | Hold at bottom edge | Dock | One finger: keep still for a second, then lift |
| E13 | Double swipe from edge | **Off** (suggested: Next workspace) | Same edge twice. When on, single edge swipes wait 0.35 s |
| E14 | Edge swipe and hold | **Off** (suggested: Quick-access panel) | Off at first: pointing and then resting looks the same |
| E15 | Edge-to-edge swipe | Previous app | From one edge right across to the opposite one |

### Corners

Tap a corner of the touchpad with one finger. A quick tap also clicks what the pointer is on; rest for a third of a second and it does not.

| ID | Event | What it does | Notes |
|---|---|---|---|
| T01 | Top-left | Overview |  |
| T02 | Top-right | Quick note |  |
| T03 | Bottom-left | Blank with lock-screen clock |  |
| T04 | Bottom-right | Show desktop |  |
| T05 | Top-left + Ctrl | This app's windows | Hold Ctrl and tap |
| T06 | Top-right + Ctrl | Notifications | Hold Ctrl and tap |
| T07 | Bottom-left + Ctrl | Lock screen | Hold Ctrl and tap |
| T08 | Bottom-right + Ctrl | Turn the display off | Hold Ctrl and tap |
| T09 | Any corner + Shift | Open Files | Hold Shift and tap |
| T10 | Any corner + Alt | Screenshot | Hold Alt and tap |

### Multi-touch

| ID | Event | What it does | Notes |
|---|---|---|---|
| G01 | One-finger tap | Select | Built into GNOME or the app |
| G02 | One-finger double tap | Double-click | Built into GNOME or the app |
| G03 | One-finger drag | Drag: tap, then touch again and move | Built into GNOME or the app |
| G04 | Two-finger tap | Right-click | Built into GNOME or the app |
| G05 | Two-finger swipe up | Scroll | Built into GNOME or the app |
| G06 | Two-finger swipe down | Scroll | Built into GNOME or the app |
| G07 | Two-finger swipe left | Scroll | Built into GNOME or the app |
| G08 | Two-finger swipe right | Scroll | Built into GNOME or the app |
| G09 | Two-finger pinch in | Zoom out, in apps that support it | Built into GNOME or the app |
| G10 | Two-finger spread | Zoom in, in apps that support it | Built into GNOME or the app |
| G11 | Two-finger rotate | Rotate, in apps that support it | Built into GNOME or the app |
| G12 | Three-finger swipe up | Overview | Again in the overview: all apps |
| G13 | Three-finger swipe down | This app's windows | In the overview: close it |
| G14 | Three-finger swipe left | Previous workspace | Follows your fingers |
| G15 | Three-finger swipe right | Next workspace | Follows your fingers |
| G16 | Three-finger drag | Move the window | Rest three fingers for a moment, then move |
| G17 | Four-finger pinch in | All apps |  |
| G18 | Four-finger spread | Show desktop |  |
| G19 | Four-finger swipe up | Overview |  |
| G20 | Four-finger swipe down | This app's windows |  |
| G21 | Four-finger swipe left | Previous workspace | Keep going to pass several |
| G22 | Four-finger swipe right | Next workspace | Keep going to pass several |

### Clicks

This touchpad has no pressure sensor, so a long press of the button stands in for a force click.

| ID | Event | What it does | Notes |
|---|---|---|---|
| P01 | Single click | Select | Built into GNOME or the app |
| P02 | Double click | Open | Built into GNOME or the app |
| P03 | Long press of the button (for force click) | Look up selected word | Looks up the selected word: double-click it and keep the second click down |
| P04 | Longer press, 1.5 s (for deep press) | Preview selected file | Files app only, and needs the gnome-sushi package |
| P05 | Click and hold | Drag | Built into GNOME or the app |
| P06 | Two-finger click | Context menu | Built into GNOME or the app |
| P07 | Three-finger tap | **Off** (suggested: Look up selected word) | Off at first: apps also see a middle click, which can paste |
| P08 | Click and drag | Move object | Built into GNOME or the app |
| P09 | Tap and hold | **Off** (suggested: Right-click) | Off at first: a resting finger looks the same |
| P10 | Secondary click | Context menu | Built into GNOME or the app |

### Pointer

| ID | Event | What it does | Notes |
|---|---|---|---|
| M01 | Pointer enters screen edge | **Off** | Noticed, but has no action of its own |
| M02 | Pointer leaves screen edge | **Off** | Noticed, but has no action of its own |
| M03 | Pointer enters screen corner | **Off** | Noticed, but has no action of its own |
| M04 | Pointer movement | Moves the pointer | Built into GNOME or the app |
| M05 | Fast pointer movement | Pointer acceleration | Built into GNOME or the app |
| M06 | Slow pointer movement | Pointer acceleration | Built into GNOME or the app |
| M07 | Pointer idle for 5 minutes | **Off** (suggested: Blank with lock-screen clock) | Off at first: GNOME already blanks the screen |
| M08 | Pointer hover | Tooltips, shown by apps | Built into GNOME or the app |
| M09 | Pointer shake | Show where the pointer is |  |
| M10 | Pointer dwell | **Off** (suggested: Show where the pointer is) | Off at first: it fires whenever the pointer rests |

### Advanced

| ID | Event | What it does | Notes |
|---|---|---|---|
| A01 | Continuous swipe | Part of the workspace swipes | Built into GNOME or the app |
| A02 | Swipe with acceleration | Part of the three-finger workspace swipe | Built into GNOME or the app |
| A03 | Swipe with deceleration | GNOME's animation settles smoothly | Built into GNOME or the app |
| A04 | Gesture reversal | Turning back past the start does the opposite | Built into GNOME or the app |
| A05 | Gesture cancellation | Going back to the start does nothing | Built into GNOME or the app |
| A06 | Gesture timeout | A swipe that takes over 2 s does nothing | Built into GNOME or the app |
| A07 | Simultaneous gestures | The one with most fingers wins, the rest are dropped | Built into GNOME or the app |
| A08 | Edge + pinch | Zoom the screen | Keep one finger at the left, right or top edge and move another away or closer |
| A09 | Edge + hold | Quick settings | Two fingers at the left, right or top edge: keep still for a second, then lift |
| A10 | Three-finger hold | System monitor | Keep still for 0.7 s, then lift |
| A11 | Four-finger tap | Screenshot |  |
| A12 | Five-finger pinch | Minimize all windows |  |
<!-- /table -->

## What stands in for something else

| In the list | Here | Why |
|---|---|---|
| Force click, deep press | Long press of the button | The touchpad can't feel pressure |
| App Exposé | The overview with only this app's windows | GNOME has no such view |
| Sidebar, quick-access panel | A panel with your favourite apps and a few buttons | GNOME has none |
| Widgets | Calendar, weather and clocks | GNOME has none |
| Screen saver | The lock-screen clock | GNOME has no screen savers |
| Quick Note | `Quick Note.txt` in Documents | No notes app is needed |
| Dictionary | A card with a Wiktionary button | The word is sent only if you click it |

## Tests

```bash
python3 -m unittest discover tests     # touchpad helper, with made-up finger traces
gjs -m tests/test_logic.js             # swipes, shake, corners, the table
tests/shell-test.sh                    # all of it, in a hidden GNOME session
gjs -m tests/readme-table.js           # writes the tables above from catalog.js
```

## Remove

```bash
sudo ./setup-touchpad.sh --remove
./uninstall.sh
```
