using System.Runtime.InteropServices;

namespace LaptopGestures;

/// <summary>Presses keys and the right mouse button.</summary>
static class Keyboard
{
    public const ushort Ctrl = 0xA2, Shift = 0xA0, Alt = 0xA4, Win = 0x5B, None = 0xE8;
    [StructLayout(LayoutKind.Sequential)] struct KEY { public ushort Vk, Scan; public uint Flags, Time; public nint Extra; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSE { public int X, Y; public uint Data, Flags, Time; public nint Extra; }
    [StructLayout(LayoutKind.Explicit)] struct ANY { [FieldOffset(0)] public MOUSE M; [FieldOffset(0)] public KEY K; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint Type; public ANY U; }
    [DllImport("user32", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] all, int size);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern short VkKeyScan(char c);
    [DllImport("user32")] static extern uint MapVirtualKey(uint code, uint how);

    static bool Extended(ushort vk) => vk is >= 0x21 and <= 0x2E or 0x5B or 0x5C or 0x6F or 0xA3 or 0xA5 or (>= 0xA6 and <= 0xB7);
    static INPUT Make(ushort vk, bool down) => new() { Type = 1, U = new() { K = new() { Vk = vk, Scan = (ushort)MapVirtualKey(vk, 0), Flags = (down ? 0u : 2u) | (Extended(vk) ? 1u : 0u) } } };
    static void Send(List<INPUT> all) { if (SendInput((uint)all.Count, [.. all], Marshal.SizeOf<INPUT>()) != all.Count) AppHost.Log($"keys refused ({Marshal.GetLastWin32Error()}): the window in front may be running as administrator"); }

    public static void Nothing() => Send([Make(None, true), Make(None, false)]);

    /// <summary>Presses keys in order and lets go in reverse. Ctrl, Shift, Alt or Windows still held from the gesture
    /// (Ctrl and a tap in a corner, say) are let go first, or they'd turn this into another shortcut.</summary>
    public static void Press(params ushort[] keys)
    {
        var all = new List<INPUT>();
        foreach (ushort held in new ushort[] { 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C })
        {
            if (Native.GetAsyncKeyState(held) >= 0) continue;
            if (held is 0xA4 or 0xA5 or 0x5B or 0x5C) { all.Add(Make(None, true)); all.Add(Make(None, false)); }        // or letting go of Alt opens a menu, and of Windows the Start menu
            all.Add(Make(held, false));
        }
        foreach (var k in keys) all.Add(Make(k, true));
        foreach (var k in keys.Reverse()) all.Add(Make(k, false));
        Send(all);
    }

    public static void RightClick() => Send([new() { U = new() { M = new() { Flags = 8 } } }, new() { U = new() { M = new() { Flags = 16 } } }]);

    static readonly Dictionary<string, ushort> Names = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Print"] = 0x2C, ["Left"] = 0x25, ["Up"] = 0x26, ["Right"] = 0x27, ["Down"] = 0x28, ["Tab"] = 9, ["Return"] = 13, ["Enter"] = 13, ["Escape"] = 27, ["Esc"] = 27, ["space"] = 32,
        ["BackSpace"] = 8, ["Delete"] = 0x2E, ["Insert"] = 0x2D, ["Home"] = 0x24, ["End"] = 0x23, ["Page_Up"] = 0x21, ["Page_Down"] = 0x22, ["Pause"] = 0x13, ["Menu"] = 0x5D,
        ["plus"] = 0xBB, ["minus"] = 0xBD, ["comma"] = 0xBC, ["period"] = 0xBE, ["Super_L"] = 0x5B,
        ["AudioRaiseVolume"] = 0xAF, ["AudioLowerVolume"] = 0xAE, ["AudioMute"] = 0xAD, ["AudioPlay"] = 0xB3, ["AudioNext"] = 0xB0, ["AudioPrev"] = 0xB1,
    };

    /// <summary>"&lt;Ctrl&gt;&lt;Alt&gt;Left" to keys, written as on Linux; null when it makes no sense.</summary>
    public static ushort[]? Parse(string text)
    {
        var keys = new List<ushort>(); var rest = text.Trim();
        while (rest.StartsWith('<') && rest.IndexOf('>') is > 0 and var end)
        {
            ushort? mod = rest[1..end].ToLowerInvariant() switch { "ctrl" or "control" or "primary" => Ctrl, "shift" => Shift, "alt" => Alt, "super" or "win" or "windows" => Win, _ => null };
            if (mod is not { } m) return null;
            keys.Add(m); rest = rest[(end + 1)..].Trim();
        }
        if (Names.TryGetValue(rest, out var vk)) keys.Add(vk);
        else if (rest.Length is 2 or 3 && rest[0] is 'F' or 'f' && int.TryParse(rest[1..], out int f) && f is >= 1 and <= 24) keys.Add((ushort)(0x6F + f));
        else if (rest.Length == 1 && VkKeyScan(rest[0]) is var k and not -1) { if ((k & 0x100) != 0 && !keys.Contains(Shift)) keys.Add(Shift); keys.Add((ushort)(k & 0xFF)); }
        else return null;
        return [.. keys];
    }
}
