using Microsoft.Win32;

namespace LaptopGestures;

/// <summary>Windows has three- and four-finger gestures of its own and nothing can stop it from seeing the fingers,
/// so both would act at once. While its gestures are on, ours leave those fingers alone. Its settings are changed only
/// when you press the button for it, and put back when you ask or uninstall.</summary>
public static class WindowsGestures
{
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\PrecisionTouchPad";
    static readonly string[] Names = ["ThreeFingerSlideEnabled", "FourFingerSlideEnabled", "ThreeFingerTapEnabled", "FourFingerTapEnabled"];

    static bool On(string name) { using var k = Registry.CurrentUser.OpenSubKey(Key); return k?.GetValue(name) is not 0; }       // not set means Windows' default, which is on
    public static bool Swipes(int fingers) => fingers switch { 3 => On(Names[0]), 4 => On(Names[1]), _ => false };
    public static bool Taps(int fingers) => fingers switch { 3 => On(Names[2]), 4 => On(Names[3]), _ => false };
    public static bool Any => Names.Any(On);

    public static void TakeOver(Settings s)
    {
        using var k = Registry.CurrentUser.CreateSubKey(Key);
        s.WindowsHad ??= Names.ToDictionary(n => n, n => k.GetValue(n) is int v ? v : -1);
        s.Save();                       // first, so there is always a way back
        foreach (var n in Names) k.SetValue(n, 0, RegistryValueKind.DWord);
        Tell(); s.Save();
    }

    public static void GiveBack(Settings s)
    {
        if (s.WindowsHad is not { } had) return;
        using (var k = Registry.CurrentUser.CreateSubKey(Key))
            foreach (var n in Names)
            {
                if (k.GetValue(n) is not 0) continue;       // changed in Windows' settings since: keep that
                if (had.TryGetValue(n, out int v) && v >= 0) k.SetValue(n, v, RegistryValueKind.DWord); else k.DeleteValue(n, false);
            }
        s.WindowsHad = null; Tell(); s.Save();
    }

    static void Tell() => Native.SendMessageTimeout(0xFFFF, 0x001A, 0, "PrecisionTouchPad", 2, 500, out _);
}
