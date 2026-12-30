# Laptop Gestures for Windows

The same touchpad gestures, actions and settings as the GNOME extension, as a Windows app. It needs 64-bit Windows 10
(version 2004 or newer) or Windows 11, and a **precision touchpad**: *Settings > Bluetooth & devices > Touchpad* says so.

## Install

1. Download **LaptopGestures-Setup.exe** from the [releases](https://github.com/Htnameh50959/LaptopGestures/releases) and open it.
2. If a blue "Windows protected your PC" box appears, click **More info > Run anyway**. The program has no paid signature.
3. Open **Laptop Gestures** from the Start menu. On the **General** page, click **Use these** next to *Three- and four-finger
   gestures*. Windows uses those gestures itself until then. You may have to sign out and back in once.

What you change counts once you click **Save changes** at the bottom of the window.

Closing the window leaves the gestures working; the icon next to the clock opens it again or quits. To remove the app, use
*Settings > Apps*. That also gives Windows its own gestures back.

## What is different from Linux

- **Keyboard light:** Windows gives apps no way to change it, so those two gestures start as Off.
- **Workspaces** change once the swipe is recognised; they don't follow your fingers.
- **Preview** opens Explorer's own preview pane.
- **Phone gestures** come from PhoneLink for Windows, which has its own list.
- Shortcuts don't reach programs that run as administrator, unless this app does too.

The app reads finger positions only while it runs, stores none of them, and never uses the network.

## Build

`./build.sh`, on Linux or in Git Bash. It needs the .NET 10 SDK and NSIS 3. `tests/Gestures.Tests` replays finger traces
recorded from the Linux recogniser; `tests/installer_test.ps1` installs the app and tries its actions (use a test machine).

The icons are from adwaita-icon-theme (LGPL 3 or CC BY-SA 3.0).
