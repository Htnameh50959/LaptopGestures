using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace LaptopGestures;

static class Native
{
    public struct RECT { public int L, T, R, B; public readonly int W => R - L; public readonly int H => B - T; }
    public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; }

    [DllImport("user32")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32")] public static extern short GetAsyncKeyState(int vk);
    [DllImport("user32")] public static extern nint GetForegroundWindow();
    [DllImport("user32")] public static extern bool SetForegroundWindow(nint h);
    [DllImport("user32")] public static extern nint GetShellWindow();
    [DllImport("user32")] public static extern bool GetWindowRect(nint h, out RECT r);
    [DllImport("user32")] public static extern bool IsZoomed(nint h);
    [DllImport("user32")] public static extern bool IsIconic(nint h);
    [DllImport("user32")] public static extern bool IsWindow(nint h);
    [DllImport("user32")] public static extern bool ShowWindow(nint h, int how);
    [DllImport("user32")] public static extern bool SetWindowPos(nint h, nint after, int x, int y, int w, int ht, uint flags);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(nint h, StringBuilder s, int max);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(nint h, StringBuilder s, int max);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(nint h, out uint pid);
    [DllImport("user32")] static extern bool IsWindowVisible(nint h);
    [DllImport("user32")] static extern nint GetWindow(nint h, uint how);
    [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] public static extern nint GetWindowLong(nint h, int what);
    [DllImport("user32", EntryPoint = "SetWindowLongPtrW")] public static extern nint SetWindowLong(nint h, int what, nint value);
    delegate bool Each(nint h, nint l);
    [DllImport("user32")] static extern bool EnumWindows(Each f, nint l);
    [DllImport("user32")] public static extern nint MonitorFromPoint(POINT p, uint how);
    [DllImport("user32")] public static extern nint MonitorFromWindow(nint h, uint how);
    [DllImport("user32", EntryPoint = "GetMonitorInfoW")] static extern bool GetMonitorInfo(nint m, ref MONITORINFO i);
    [DllImport("shcore")] static extern int GetDpiForMonitor(nint m, int kind, out uint x, out uint y);
    [DllImport("user32")] public static extern bool PostMessage(nint h, uint msg, nint w, nint l);
    [DllImport("user32", CharSet = CharSet.Unicode)] public static extern nint SendMessageTimeout(nint h, uint msg, nint w, string l, uint flags, uint ms, out nint result);
    [DllImport("user32")] public static extern bool LockWorkStation();
    struct LASTINPUTINFO { public int Size; public uint Time; }
    [DllImport("user32")] static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(nint h, int what, out int value, int size);
    [DllImport("dwmapi")] public static extern int DwmRegisterThumbnail(nint dest, nint src, out nint thumb);
    [DllImport("dwmapi")] public static extern int DwmUnregisterThumbnail(nint thumb);
    [DllImport("dwmapi")] public static extern int DwmQueryThumbnailSourceSize(nint thumb, out POINT size);
    [StructLayout(LayoutKind.Sequential)] public struct THUMB { public uint Flags; public RECT Dest, Source; public byte Opacity; public int Visible, ClientOnly; }
    [DllImport("dwmapi")] public static extern int DwmUpdateThumbnailProperties(nint thumb, ref THUMB p);

    public static string Class(nint h) { var s = new StringBuilder(128); GetClassName(h, s, 128); return s.ToString(); }
    public static string Title(nint h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
    public static uint IdleMs { get { var i = new LASTINPUTINFO { Size = 8 }; return GetLastInputInfo(ref i) ? unchecked((uint)Environment.TickCount - i.Time) : 0; } }
    public static (RECT Monitor, RECT Work, double Scale) MonitorAt(nint m)
    {
        var i = new MONITORINFO { Size = Marshal.SizeOf<MONITORINFO>() }; GetMonitorInfo(m, ref i);
        return (i.Monitor, i.Work, GetDpiForMonitor(m, 0, out uint d, out _) == 0 ? d / 96.0 : 1);
    }
    public static (RECT Monitor, RECT Work, double Scale) MonitorHere() { GetCursorPos(out var p); return MonitorAt(MonitorFromPoint(p, 2)); }

    public static string Program(nint h)
    {
        GetWindowThreadProcessId(h, out uint pid);
        try { using var p = Process.GetProcessById((int)pid); return p.ProcessName; } catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return ""; }
    }

    /// <summary>Which app a window belongs to. Store apps share one process, so those go by their title.</summary>
    public static string App(nint h) => Program(h) is "ApplicationFrameHost" ? "app: " + Title(h) : Program(h);

    /// <summary>The open windows as Alt+Tab would show them, the front one first.</summary>
    public static List<nint> Windows()
    {
        var all = new List<nint>();
        EnumWindows((h, _) =>
        {
            if (IsWindowVisible(h) && GetWindow(h, 4) == 0 && (GetWindowLong(h, -20) & 0x80) == 0 && Title(h).Length > 0 && h != GetShellWindow()
                && (DwmGetWindowAttribute(h, 14, out int cloaked, 4) != 0 || cloaked == 0)) all.Add(h);
            return true;
        }, 0);
        return all;
    }

    /// <summary>Windows only lets the app that had the last key press change the front window, so press one that does nothing.</summary>
    public static void Activate(nint h)
    {
        if (IsIconic(h)) ShowWindow(h, 9);
        Keyboard.Nothing(); SetForegroundWindow(h);
    }
}
