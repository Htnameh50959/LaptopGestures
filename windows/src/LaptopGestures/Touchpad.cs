using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Interop;
using System.Windows.Threading;
using Gestures;
using Point = Gestures.Point;

namespace LaptopGestures;

/// <summary>Reads where the fingers are on a precision touchpad (raw input, so it works whatever app is in front).
/// It only listens: the touchpad keeps working as usual, and positions are never stored.</summary>
public sealed class Touchpad : IDisposable
{
    readonly HwndSource _window;
    readonly DispatcherTimer _tick;
    readonly Dictionary<nint, Pad?> _pads = [];
    double _edge;

    public event Action<Seen>? Seen;
    public event Action<Multi, double>? Multi;
    /// <summary>A touchpad came or went.</summary>
    public event Action? Changed;
    public bool Allowed { get; private set; }
    public bool Found => _pads.Values.Any(p => p != null);

    public static double Now => Stopwatch.GetTimestamp() / (double)Stopwatch.Frequency;

    public Touchpad(double edge)
    {
        _edge = edge;
        _window = new HwndSource(new HwndSourceParameters("Laptop Gestures touchpad") { ParentWindow = -3, Width = 0, Height = 0, WindowStyle = 0 });      // a window nobody sees
        _window.AddHook(Hook);
        var want = new RAWINPUTDEVICE { Page = 0x0D, Usage = 0x05, Flags = 0x100 | 0x2000, Target = _window.Handle };       // also in the background; tell when one comes or goes
        Allowed = RegisterRawInputDevices([want], 1, Marshal.SizeOf<RAWINPUTDEVICE>());
        if (!Allowed) AppHost.Log($"touchpad: raw input refused ({Marshal.GetLastWin32Error()})");
        _tick = new DispatcherTimer(TimeSpan.FromMilliseconds(40), DispatcherPriority.Input, (_, _) => Tick(), _window.Dispatcher); _tick.Stop();
        Look();
    }

    public double Edge { set { _edge = value; _pads.Clear(); Look(); } }

    /// <summary>Finds the touchpads that are here now.</summary>
    void Look()
    {
        int size = Marshal.SizeOf<RAWINPUTDEVICELIST>(); uint n = 0;
        GetRawInputDeviceList(null, ref n, size);
        var list = new RAWINPUTDEVICELIST[n + 4]; n = (uint)list.Length;
        int got = GetRawInputDeviceList(list, ref n, size);
        for (int i = 0; i < got; i++) if (list[i].Type == 2) PadOf(list[i].Device);
        foreach (var gone in _pads.Keys.Where(k => !list.Take(Math.Max(0, got)).Any(d => d.Device == k)).ToList()) _pads.Remove(gone);
        Changed?.Invoke();
    }

    Pad? PadOf(nint device)
    {
        if (_pads.TryGetValue(device, out var p)) return p;
        try { p = Pad.Open(device, _edge); } catch (Exception e) when (e is InvalidOperationException or OutOfMemoryException) { AppHost.Log($"touchpad: {e.Message}"); }
        if (p != null) AppHost.Log($"touchpad: {p.Width:0.#} × {p.Height:0.#} mm{(p.Guessed ? " (guessed: it doesn't say)" : "")}, up to {p.Fingers} fingers in a report");
        return _pads[device] = p;
    }

    nint Hook(nint hwnd, int msg, nint wParam, nint lParam, ref bool handled)
    {
        if (msg == 0x00FE) { if (wParam == 2) _pads.Remove(lParam); Look(); }
        else if (msg == 0x00FF) Read(lParam);
        return 0;
    }

    unsafe void Read(nint input)
    {
        int head = sizeof(RAWINPUTHEADER); uint size = 0;
        if (GetRawInputData(input, 0x10000003, null, ref size, head) != 0 || size < head + 8) return;
        var data = new byte[size];
        fixed (byte* p = data)
        {
            if (GetRawInputData(input, 0x10000003, p, ref size, head) != size) return;
            var h = (RAWINPUTHEADER*)p;
            if (h->Type != 2 || PadOf(h->Device) is not { } pad) return;
            int each = *(int*)(p + head), count = *(int*)(p + head + 4);
            if (each <= 0 || count <= 0 || head + 8 + (long)each * count > size) return;
            for (int i = 0; i < count; i++) if (pad.Parse(p + head + 8 + i * each, each) is { } frame) Handle(pad, frame);
        }
        if (_pads.Values.Any(p => p is { Busy: true })) { if (!_tick.IsEnabled) _tick.Start(); }
    }

    void Handle(Pad pad, (Dictionary<int, Point> Points, bool? Button) f)
    {
        double now = Now;
        pad.Busy = f.Points.Count > 0; pad.Last = now;
        foreach (var m in pad.Many.Frame(now, f.Points)) Multi?.Invoke(m, now * 1000);
        foreach (var s in pad.One.Frame(now, f.Points, f.Button)) Seen?.Invoke(s);
    }

    void Tick()
    {
        double now = Now; bool busy = false;
        foreach (var pad in _pads.Values.OfType<Pad>().ToList())
        {
            foreach (var m in pad.Many.Tick(now)) Multi?.Invoke(m, now * 1000);
            if (!pad.Busy) { busy |= now - pad.Last < 0.3; continue; }
            foreach (var s in pad.One.Tick(now)) Seen?.Invoke(s);
            busy = true;
        }
        if (!busy) _tick.Stop();
    }

    public void Dispose() { _tick.Stop(); _window.Dispose(); }

    // ------------------------------------------------------------ one touchpad

    sealed class Pad
    {
        public double Width, Height; public bool Guessed, Busy; public double Last; public int Fingers;
        public Recogniser One = null!; public readonly MultiFinger Many = new(); readonly Frames _frames = new();
        byte[] _about = []; (ushort Link, int Low, double Scale)[] _x = [], _y = []; bool _saysFinger;

        /// <summary>Null when the device isn't a precision touchpad.</summary>
        public static unsafe Pad? Open(nint device, double edge)
        {
            uint n = 32; var info = stackalloc uint[8]; info[0] = 32;
            if (GetRawInputDeviceInfo(device, 0x2000000B, info, ref n) <= 0 || info[1] != 2) return null;
            if ((info[5] & 0xFFFF) != 0x0D || info[5] >> 16 != 0x05) return null;       // digitizer, touchpad
            uint size = 0; GetRawInputDeviceInfo(device, 0x20000005, null, ref size);
            var pad = new Pad { _about = new byte[size] };
            fixed (byte* about = pad._about)
            {
                if (size == 0 || GetRawInputDeviceInfo(device, 0x20000005, about, ref size) <= 0 || HidP_GetCaps(about, out var caps) != Ok) throw new InvalidOperationException("it doesn't describe itself");
                ushort count = caps.NumberInputValueCaps; var values = new HIDP_VALUE_CAPS[Math.Max(1, (int)count)];
                if (HidP_GetValueCaps(0, values, ref count, about) != Ok) throw new InvalidOperationException("its axes can't be read");
                var fingers = values.Take(count).Where(v => v.UsagePage == 0x0D && v.Usage == 0x51).Select(v => v.LinkCollection).Distinct().OrderBy(l => l).ToList();
                HIDP_VALUE_CAPS Axis(ushort link, ushort usage) => values.Take(count).First(v => v.UsagePage == 1 && v.Usage == usage && v.LinkCollection == link);
                if (fingers.Count == 0) throw new InvalidOperationException("it reports no fingers");
                double Size(HIDP_VALUE_CAPS v) => Gestures.Frames.Millimetres(v.PhysicalMin, v.PhysicalMax, v.Units, (int)v.UnitsExp);
                HIDP_VALUE_CAPS x = Axis(fingers[0], 0x30), y = Axis(fingers[0], 0x31);
                pad.Width = Size(x); pad.Height = Size(y);
                if (pad.Width is < 30 or > 400 || pad.Height is < 20 or > 300) { pad.Guessed = true; pad.Width = 105; pad.Height = 65; }
                (ushort, int, double) Scale(ushort link, ushort usage, double mm) { var v = Axis(link, usage); return (link, v.LogicalMin, mm / Math.Max(1, v.LogicalMax - (double)v.LogicalMin)); }
                pad._x = [.. fingers.Select(l => Scale(l, 0x30, pad.Width))]; pad._y = [.. fingers.Select(l => Scale(l, 0x31, pad.Height))];
                pad.Fingers = fingers.Count;
                ushort buttons = caps.NumberInputButtonCaps; var b = new HIDP_BUTTON_CAPS[Math.Max(1, (int)buttons)];
                if (HidP_GetButtonCaps(0, b, ref buttons, about) == Ok) pad._saysFinger = b.Take(buttons).Any(c => c.UsagePage == 0x0D && c.Usage <= 0x47 && (c.IsRange != 0 ? c.UsageMax : c.Usage) >= 0x47);
            }
            pad.One = new Recogniser(pad.Width, pad.Height, edge);
            return pad;
        }

        public unsafe (Dictionary<int, Point>, bool?)? Parse(byte* report, int length)
        {
            fixed (byte* about = _about)
            {
                if (HidP_GetUsageValue(0, 0x0D, 0, 0x54, out uint count, about, report, length) != Ok) return null;     // another kind of report
                var contacts = new List<Contact>(_x.Length); var on = stackalloc ushort[16];
                for (int i = 0; i < _x.Length; i++)
                {
                    ushort link = _x[i].Link;
                    if (HidP_GetUsageValue(0, 0x0D, link, 0x51, out uint id, about, report, length) != Ok || HidP_GetUsageValue(0, 1, link, 0x30, out uint x, about, report, length) != Ok || HidP_GetUsageValue(0, 1, link, 0x31, out uint y, about, report, length) != Ok) continue;
                    uint n = 16; bool tip = false, finger = !_saysFinger;
                    if (HidP_GetUsages(0, 0x0D, link, on, ref n, about, report, length) == Ok) for (uint k = 0; k < n; k++) { tip |= on[k] == 0x42; finger |= on[k] == 0x47; }
                    contacts.Add(new((int)id, tip, finger, ((int)x - _x[i].Low) * _x[i].Scale, ((int)y - _y[i].Low) * _y[i].Scale));
                }
                uint b = 16; bool button = false;
                if (HidP_GetUsages(0, 9, 0, on, ref b, about, report, length) == Ok) for (uint k = 0; k < b; k++) button |= on[k] is >= 1 and <= 3;
                return _frames.Add((int)count, contacts, button);
            }
        }
    }

    const int Ok = 0x00110000;
    [StructLayout(LayoutKind.Sequential)] struct RAWINPUTDEVICE { public ushort Page, Usage; public uint Flags; public nint Target; }
    [StructLayout(LayoutKind.Sequential)] struct RAWINPUTDEVICELIST { public nint Device; public uint Type; }
    [StructLayout(LayoutKind.Sequential)] struct RAWINPUTHEADER { public uint Type, Size; public nint Device, WParam; }
    [StructLayout(LayoutKind.Sequential)] unsafe struct HIDP_CAPS
    {
        public ushort Usage, UsagePage, InputReportByteLength, OutputReportByteLength, FeatureReportByteLength; public fixed ushort Reserved[17];
        public ushort NumberLinkCollectionNodes, NumberInputButtonCaps, NumberInputValueCaps, NumberInputDataIndices, NumberOutputButtonCaps, NumberOutputValueCaps, NumberOutputDataIndices, NumberFeatureButtonCaps, NumberFeatureValueCaps, NumberFeatureDataIndices;
    }
    [StructLayout(LayoutKind.Sequential)] unsafe struct HIDP_VALUE_CAPS
    {
        public ushort UsagePage; public byte ReportID, IsAlias; public ushort BitField, LinkCollection, LinkUsage, LinkUsagePage; public byte IsRange, IsStringRange, IsDesignatorRange, IsAbsolute, HasNull, Reserved;
        public ushort BitSize, ReportCount; public fixed ushort Reserved2[5]; public uint UnitsExp, Units; public int LogicalMin, LogicalMax, PhysicalMin, PhysicalMax;
        public ushort Usage, UsageMax, StringMin, StringMax, DesignatorMin, DesignatorMax, DataIndexMin, DataIndexMax;
    }
    [StructLayout(LayoutKind.Sequential)] unsafe struct HIDP_BUTTON_CAPS
    {
        public ushort UsagePage; public byte ReportID, IsAlias; public ushort BitField, LinkCollection, LinkUsage, LinkUsagePage; public byte IsRange, IsStringRange, IsDesignatorRange, IsAbsolute; public ushort ReportCount, Reserved2; public fixed uint Reserved[9];
        public ushort Usage, UsageMax, StringMin, StringMax, DesignatorMin, DesignatorMax, DataIndexMin, DataIndexMax;
    }
    /// <summary>The sizes the Windows headers give these; checked by --check, as a wrong one would misread every touchpad.</summary>
    public static bool LayoutsRight => Marshal.SizeOf<HIDP_CAPS>() == 64 && Marshal.SizeOf<HIDP_VALUE_CAPS>() == 72 && Marshal.SizeOf<HIDP_BUTTON_CAPS>() == 72 && Marshal.SizeOf<RAWINPUTHEADER>() == 24;

    [DllImport("user32", SetLastError = true)] static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] what, uint count, int size);
    [DllImport("user32", SetLastError = true)] static extern int GetRawInputDeviceList([Out] RAWINPUTDEVICELIST[]? list, ref uint count, int size);
    [DllImport("user32", SetLastError = true)] static extern unsafe int GetRawInputData(nint input, uint what, void* data, ref uint size, int header);
    [DllImport("user32", EntryPoint = "GetRawInputDeviceInfoW", SetLastError = true)] static extern unsafe int GetRawInputDeviceInfo(nint device, uint what, void* data, ref uint size);
    [DllImport("hid")] static extern unsafe int HidP_GetCaps(byte* about, out HIDP_CAPS caps);
    [DllImport("hid")] static extern unsafe int HidP_GetValueCaps(int kind, [Out] HIDP_VALUE_CAPS[] caps, ref ushort count, byte* about);
    [DllImport("hid")] static extern unsafe int HidP_GetButtonCaps(int kind, [Out] HIDP_BUTTON_CAPS[] caps, ref ushort count, byte* about);
    [DllImport("hid")] static extern unsafe int HidP_GetUsageValue(int kind, ushort page, ushort link, ushort usage, out uint value, byte* about, byte* report, int length);
    [DllImport("hid")] static extern unsafe int HidP_GetUsages(int kind, ushort page, ushort link, ushort* usages, ref uint count, byte* about, byte* report, int length);
}
