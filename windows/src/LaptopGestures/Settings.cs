using System.IO;
using System.Text.Json;

namespace LaptopGestures;

/// <summary>The same settings as on Linux, in %LOCALAPPDATA%\LaptopGestures\settings.json.</summary>
public sealed class Settings
{
    /// <summary>Actions you changed: event ID to action. Everything else uses its default.</summary>
    public Dictionary<string, string> Bindings { get; set; } = [];
    public double EdgeSize { get; set; } = 7;
    public int SwipeDistance { get; set; } = 40;
    public int CornerDelay { get; set; } = 250;
    /// <summary>What Windows' own touchpad settings were before you handed its gestures over (-1: not set).</summary>
    public Dictionary<string, int>? WindowsHad { get; set; }

    public event Action? Changed;
    static string FilePath => Path.Combine(AppHost.DataDir, "settings.json");

    public static Settings Load()
    {
        Settings s;
        try { s = JsonSerializer.Deserialize<Settings>(File.ReadAllText(FilePath)) ?? new(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
        {
            if (e is JsonException) { AppHost.Log($"settings: {e.Message}; starting over, the old file is kept"); AppHost.Try("keep the old settings", () => File.Copy(FilePath, FilePath + ".bad", true)); }
            s = new();
        }
        s.Bindings ??= [];
        s.EdgeSize = Math.Clamp(s.EdgeSize, 3, 15); s.SwipeDistance = Math.Clamp(s.SwipeDistance, 15, 150); s.CornerDelay = Math.Clamp(s.CornerDelay, 0, 2000);
        return s;
    }

    /// <summary>False when the file couldn't be written; the gestures have the changes anyway.</summary>
    public bool Save()
    {
        bool written = AppHost.Try("save the settings", () => { File.WriteAllText(FilePath + ".new", JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true })); File.Move(FilePath + ".new", FilePath, true); });
        Changed?.Invoke();
        return written;
    }
}
